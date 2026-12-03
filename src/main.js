import { gsap } from 'gsap';
import { albums } from './albums.js';
import './style.css';

/* ------------------------------------------------------------------
   Tunables
------------------------------------------------------------------- */
const CONFIG = {
  coverHeight: 0.46,      // sleeve size as a fraction of viewport height
  depthRatio: 0.028,      // sleeve thickness relative to its width (vinyl-thin)
  sideTurn: 62,           // how far side sleeves turn to show their spine (deg)
  turnRate: 1.6,          // how fast a sleeve turns as it leaves the centre (higher = no mid-scroll overlap)
  sideGap: 0.0,           // extra space between side sleeves, in sleeve widths
  sidePack: 0.72,         // < 1 packs side sleeves tighter (perspective makes them look narrower)
  centerGap: 0.08,        // extra space around the centre sleeve, in sleeve widths
  recordPeek: 0.34,       // how far the record slides out of the centre sleeve, in sleeve widths
  arcRatio: 5.5,          // arc radius in sleeve widths (smaller = stronger curve)
  perspectiveRatio: 4.2,  // perspective in sleeve widths
  wheelSpeed: 0.0035,     // items per wheel pixel
  dragSpeed: 0.4,         // sleeve widths of drag per item
  ease: 0.085,            // smoothing toward the target (0–1, higher = snappier)
  snapDelay: 160,         // ms of wheel inactivity before snapping to the nearest sleeve
  minItems: 30,           // the list is repeated until it has at least this many
};

/* ------------------------------------------------------------------
   Data — repeat the list so the loop never shows a gap
------------------------------------------------------------------- */
const items = [];
while (items.length < CONFIG.minItems) items.push(...albums);
const N = items.length;

/* ------------------------------------------------------------------
   DOM
------------------------------------------------------------------- */
const stage = document.querySelector('.stage');
const ring = document.querySelector('.ring');
const glow = document.querySelector('.bg-glow');
const npTitle = document.querySelector('.np-title');
const npArtist = document.querySelector('.np-artist');
const npCount = document.querySelector('.np-count');

function placeholderMarkup(a) {
  return `<div class="placeholder" style="--c1:${a.color};--c2:${a.color2}"></div>`;
}

function coverMarkup(a) {
  if (!a.cover) return placeholderMarkup(a);
  return `<img src="${a.cover}" alt="${a.title} — ${a.artist}" draggable="false" />`;
}

function spineMarkup(a, side) {
  return `
    <div class="face spine ${side}">
      <span><b>${a.title}</b> <i>${a.artist}</i></span>
    </div>`;
}

function recordMarkup(a) {
  const label = a.cover
    ? `background-image:url(${a.cover})`
    : `background:linear-gradient(135deg, ${a.color}, ${a.color2})`;
  return `
    <div class="face record">
      <div class="record-label" style="${label}"></div>
    </div>`;
}

const els = items.map((a, i) => {
  const el = document.createElement('div');
  el.className = 'album';
  el.dataset.index = i;
  el.style.setProperty('--spine', a.color);
  el.style.setProperty('--spine-ink', a.ink);
  el.innerHTML = `
    ${recordMarkup(a)}
    <div class="face front">${coverMarkup(a)}</div>
    <div class="face back"></div>
    ${spineMarkup(a, 'left')}
    ${spineMarkup(a, 'right')}
    <div class="face top-edge"></div>
    <div class="face bottom-edge"></div>`;
  ring.appendChild(el);

  // missing image → swap in the colour placeholder (and plain label on the record)
  const img = el.querySelector('.front img');
  if (img) {
    img.addEventListener('error', () => {
      img.outerHTML = placeholderMarkup(a);
      el.querySelector('.record-label').style.background =
        `linear-gradient(135deg, ${a.color}, ${a.color2})`;
    }, { once: true });
  }

  return { el, record: el.querySelector('.record') };
});

/* ------------------------------------------------------------------
   Layout
------------------------------------------------------------------- */
const geo = { w: 0, h: 0, d: 0, arc: 0, persp: 0, side: 0, center: 0, peek: 0, vw: 0 };

function layout() {
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  geo.vw = vw;
  geo.h = Math.min(vh * CONFIG.coverHeight, vw * 0.28);
  geo.w = geo.h; // square sleeves
  geo.d = Math.max(geo.w * CONFIG.depthRatio, 6);
  geo.arc = geo.w * CONFIG.arcRatio;
  geo.persp = geo.w * CONFIG.perspectiveRatio;
  geo.peek = geo.w * CONFIG.recordPeek;

  // footprint of a turned sleeve (face + spine) so side sleeves never intersect
  const t = CONFIG.sideTurn / (180 / Math.PI);
  geo.side = (geo.w * Math.cos(t) + geo.d * Math.sin(t)) * CONFIG.sidePack + geo.w * CONFIG.sideGap;
  // distance from the centre sleeve to its first neighbour
  geo.center = geo.w / 2 + geo.side / 2 + geo.w * CONFIG.centerGap;

  ring.style.setProperty('--w', `${geo.w}px`);
  ring.style.setProperty('--h', `${geo.h}px`);
  ring.style.setProperty('--d', `${geo.d}px`);
  stage.style.setProperty('--perspective', `${geo.persp}px`);
  render(true);
}

/* ------------------------------------------------------------------
   State + render loop
------------------------------------------------------------------- */
const state = { current: 0, target: 0, active: -1 };
const wrap = (v, n) => ((v % n) + n) % n;
const smooth = (t) => t * t * (3 - 2 * t);

function render(force = false) {
  const { side, center, arc, persp, vw, w, peek } = geo;

  for (let i = 0; i < N; i++) {
    // signed distance from the centre, wrapped into [-N/2, N/2)
    const d = wrap(i - state.current + N / 2, N) - N / 2;
    const ad = Math.abs(d);
    const sign = Math.sign(d) || 1;
    const { el, record } = els[i];

    // 0 at the centre → 1 one step away
    const near = Math.min(ad, 1);

    // flat distance along the row (linear, so neighbours keep a constant gap)
    let s = near * center + Math.max(ad - 1, 0) * side;
    // sleeves to the right make room for the record sticking out of the centre one
    if (d > 0) s += near * peek;

    // bend the row onto a concave arc: side sleeves come toward you
    const a = s / arc;
    const x = sign * Math.sin(a) * arc;
    const z = (1 - Math.cos(a)) * arc;

    // turn outward (quickly) so the inner spine faces the viewer
    const turn = sign * CONFIG.sideTurn * smooth(Math.min(ad * CONFIG.turnRate, 1));

    // projected position → cull and fade at the screen edges
    const scale = persp / Math.max(persp - z, 1);
    const px = Math.abs(x) * scale;
    const edge = vw / 2 + w * scale * 0.5;
    const visible = z < persp * 0.82 && px < edge + w;

    if (!visible) {
      if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden';
      continue;
    }
    el.style.visibility = 'visible';

    const fade = gsap.utils.clamp(0, 1, (edge + w - px) / (w * 1.2));
    const shade = Math.min(ad * 0.07, 0.4);

    el.style.transform = `translate3d(${x}px, 0, ${z}px) rotateY(${turn}deg)`;
    el.style.setProperty('--fade', fade.toFixed(3));
    el.style.setProperty('--shade', shade.toFixed(3));

    // the record slides out of the sleeve as it reaches the centre, spinning a little
    const out = smooth(1 - near);
    record.style.transform = `translateX(${out * peek}px) rotate(${out * 140 - state.current * 40}deg)`;
  }

  const active = wrap(Math.round(state.current), N);
  if (active !== state.active || force) {
    state.active = active;
    updateHud(active);
  }
}

gsap.ticker.add(() => {
  const diff = state.target - state.current;
  if (Math.abs(diff) < 0.0005) {
    if (state.current !== state.target) {
      state.current = state.target;
      render();
    }
    return;
  }
  state.current += diff * CONFIG.ease;
  render();
});

/* ------------------------------------------------------------------
   HUD
------------------------------------------------------------------- */
function updateHud(i) {
  const a = items[i];
  const real = i % albums.length;
  gsap.killTweensOf([npTitle, npArtist]);
  gsap.to([npTitle, npArtist], {
    opacity: 0,
    y: 4,
    duration: 0.12,
    onComplete() {
      npTitle.textContent = a.title;
      npArtist.textContent = a.artist;
      gsap.to([npTitle, npArtist], { opacity: 1, y: 0, duration: 0.25, stagger: 0.04 });
    },
  });
  npCount.textContent = `${String(real + 1).padStart(2, '0')} / ${String(albums.length).padStart(2, '0')}`;
  glow.style.setProperty('--glow', `color-mix(in srgb, ${a.color} 90%, #ffffff)`);
}

/* ------------------------------------------------------------------
   Input — wheel / trackpad
------------------------------------------------------------------- */
let snapTimer;
function snapSoon() {
  clearTimeout(snapTimer);
  snapTimer = setTimeout(() => {
    state.target = Math.round(state.target);
  }, CONFIG.snapDelay);
}

window.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    // vertical or horizontal scroll both spin the carousel
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    const px = e.deltaMode === 1 ? delta * 33 : delta; // line mode → pixels
    state.target += gsap.utils.clamp(-120, 120, px) * CONFIG.wheelSpeed;
    snapSoon();
  },
  { passive: false }
);

/* ------------------------------------------------------------------
   Input — drag (mouse + touch)
------------------------------------------------------------------- */
const drag = { on: false, startX: 0, startTarget: 0, moved: 0, lastX: 0, lastT: 0, vel: 0 };
const dragUnit = () => geo.w * CONFIG.dragSpeed;

stage.addEventListener('pointerdown', (e) => {
  drag.on = true;
  drag.startX = drag.lastX = e.clientX;
  drag.startTarget = state.target;
  drag.moved = 0;
  drag.vel = 0;
  drag.lastT = performance.now();
  clearTimeout(snapTimer);
  stage.setPointerCapture(e.pointerId);
  stage.classList.add('dragging');
});

stage.addEventListener('pointermove', (e) => {
  if (!drag.on) return;
  const dx = e.clientX - drag.startX;
  drag.moved = Math.max(drag.moved, Math.abs(dx));
  state.target = drag.startTarget - dx / dragUnit();

  const now = performance.now();
  const dt = Math.max(now - drag.lastT, 1);
  drag.vel = (e.clientX - drag.lastX) / dt; // px per ms
  drag.lastX = e.clientX;
  drag.lastT = now;
});

function endDrag(e) {
  if (!drag.on) return;
  drag.on = false;
  stage.classList.remove('dragging');

  if (drag.moved < 6) {
    // a click: bring the pressed sleeve to the centre
    stage.style.pointerEvents = 'none';
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.album');
    stage.style.pointerEvents = '';
    if (hit) goTo(Number(hit.dataset.index));
    return;
  }
  // a little momentum, then snap
  const fling = (-drag.vel * 180) / dragUnit();
  state.target = Math.round(state.target + gsap.utils.clamp(-5, 5, fling));
}
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

/* ------------------------------------------------------------------
   Input — keyboard
------------------------------------------------------------------- */
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') state.target = Math.round(state.target) + 1;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') state.target = Math.round(state.target) - 1;
});

/* jump to an item along the shortest way round the loop */
function goTo(i) {
  const cur = Math.round(state.target);
  const d = wrap(i - cur + N / 2, N) - N / 2;
  state.target = cur + d;
}

/* ------------------------------------------------------------------
   Boot
------------------------------------------------------------------- */
window.addEventListener('resize', layout);
layout();

// intro: spin in from a few sleeves away
state.current = -6;
gsap.from(ring, { opacity: 0, duration: 0.8, ease: 'power2.out' });