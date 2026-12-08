// Pet renderer entry: builds the shared `ctx`, starts every behavior, runs the frame loop.
// SHARED FILE — to add a behavior, create a file in ./behaviors and register it in
// ./behaviors/index.js; to add an event (a scripted sequence like tag), add it to
// ./events/index.js. You shouldn't need to edit this file for either.
import { loadingMoon } from './loadingMoon.js'; // first, so the loading moon shows as early as possible
import { drawSprite } from '../shared/sprite.js';
import { createBubble } from './bubble.js';
import { initClickThrough, setPinned } from './clickThrough.js';
import { BEHAVIORS } from './behaviors/index.js';
import { createClock } from './core/clock.js';
import { createScheduler } from './core/scheduler.js';
import { createEventLog } from './core/eventLog.js';
import { createEventRunner } from './events/index.js';
import { clampToScreen } from './behaviors/motion.js';
import { createFrames, DEFAULT_SET } from './frames.js';
import { createAccessoryArt, drawWorn, anchorAt, OVERHANG, ACCESSORIES, accessoryFiles } from './accessories.js';
import { createFloaters } from './floaters.js';
import { fillName } from './userName.js';

const api = window.sprite;
const petEl = document.getElementById('pet');
const canvas = document.getElementById('sprite');
const stage = document.getElementById('stage');
const bubbleEl = document.getElementById('bubble');
// zoom: the bubble sits above (or below) how big he LOOKS while pet.zoom is up (events/secret.js).
// area: the usable screen (taskbar excluded), so the bubble never tucks under the taskbar.
const bubble = createBubble(bubbleEl, { zoom: () => pet.zoom || 1, area: () => workArea() });

// How big Starby is on screen, in css px. Everything else (hit box, ground, drag physics,
// starbits, prompts, labels) is sized from pet.size. It's a user setting ("Starby size" in the
// Settings window, settingsStore.starbySize) applied live by applySize() below.
const SIZE_DEFAULT = 100;
const SIZE_MIN = 50; // keep in sync with the settings slider and settingsStore RANGES
const SIZE_MAX = 150;
const ART = 2048; // the art's canvas size (frames and accessories)

// The canvas holds his frame (SIZE×SIZE, exactly over the #pet box) plus room around it for
// worn accessories that stick out (a raised lollipop, a hat). It's drawn at a higher internal
// resolution (PX canvas px per css px) so the art stays crisp at 125%/150%/200% scaling.
// pointer-events: none, so the extra room never blocks clicks: only the #pet box is clickable.
const PX = Math.max(2, window.devicePixelRatio || 1);
let SIZE = SIZE_DEFAULT;
let CSS_PER_ART = SIZE / ART;
let PAD = { top: 0, side: 0, bottom: 0 };
let RES = 0; // his frame, in canvas px
// ZOOM (pet.zoom > 1, events/secret.js): the canvas is CSS-scaled around his middle, so its
// backing store gets ZOOM_RES times more pixels (in steps, not every frame) to stay sharp.
// The clickable #pet box and his position don't change; only how big he's drawn.
let ZOOM_RES = 1;
const QX = () => PX * ZOOM_RES; // canvas px per css px right now

// Size the canvas and the clickable box for SIZE. Called at startup and whenever the setting
// changes (applySize), or the zoom resolution steps.
function layoutForSize() {
  CSS_PER_ART = SIZE / ART;
  PAD = { top: OVERHANG.top * CSS_PER_ART, side: OVERHANG.side * CSS_PER_ART, bottom: OVERHANG.bottom * CSS_PER_ART };
  RES = Math.round(SIZE * QX());
  canvas.width = Math.round((SIZE + 2 * PAD.side) * QX());
  canvas.height = Math.round((SIZE + PAD.top + PAD.bottom) * QX());
  Object.assign(canvas.style, {
    position: 'absolute',
    left: `${-PAD.side}px`,
    top: `${-PAD.top}px`,
    width: `${SIZE + 2 * PAD.side}px`,
    height: `${SIZE + PAD.top + PAD.bottom}px`,
    pointerEvents: 'none',
    zIndex: '1',
    // Squash/stretch pivots at his feet: bottom-center of the #pet box (overrides pet.css).
    transformOrigin: `${PAD.side + SIZE / 2}px ${PAD.top + SIZE}px`,
  });
  // The clickable box (#pet, the `.hit` element) follows SIZE too, overriding the 64px in pet.css.
  petEl.style.width = `${SIZE}px`;
  petEl.style.height = `${SIZE}px`;
}
layoutForSize();
bubbleEl.style.zIndex = '2'; // speech bubble stays in front of hats

// Starby's hand-drawn PNG frames (see ./frames.js) and accessories (./accessories.js).
// Shrunk ONCE to the LARGEST size he can be, and drawn scaled to the current size, so changing
// the size setting never re-decodes the 2048px art.
const ART_RES = Math.round(SIZE_MAX * PX);
const frames = createFrames(ART_RES);
const accessoryArt = createAccessoryArt(ART_RES);

// CLOSE-UP ART (events/secret.js): while he's zoomed up to the screen, the normal ART_RES frames
// would be blurry, so a few faces (and his worn accessories) are loaded again at the zoomed size.
// Made on request, dropped when the zoom is over (they're big).
let closeup = null; // { frames, art }
function prepareCloseup(faces, zoom) {
  const px = Math.min(1600, Math.ceil(SIZE * zoom * PX));
  const close = { frames: createFrames(px), art: createAccessoryArt(px) };
  closeup = close;
  close.frames.loadFaces(pet.look.colorSet, faces);
  for (const value of pet.look.accessories) {
    if (ACCESSORIES[value]?.kind === 'worn') accessoryFiles(ACCESSORIES[value]).forEach((f) => close.art.load(f));
  }
}
const releaseCloseup = () => { closeup = null; };
// Accessory art for drawWorn: the close-up copy when it's loaded, else the normal one.
const closeArt = { get: (file) => closeup?.art.get(file) || accessoryArt.get(file), load: (file) => accessoryArt.load(file) };

/**
 * Shared pet state. Behaviors read and write this; pet.js renders it every frame.
 * mode: 'idle' | 'walk' | 'follow' | 'flee' | 'drag' | 'toss' | 'tag'  (add more as needed)
 *   'tag' is set by the tag event (./events/tag.js) while it runs.
 */
const pet = {
  x: 200,
  y: 0,
  size: SIZE,
  mode: 'idle',
  facing: 1, // 1 = right, -1 = left (direction logic only; the art isn't mirrored, see render)
  bob: 0, // vertical offset in px (idle bobbing, hops)
  squash: 1, // 1 = normal; <1 squashed, >1 stretched
  rotation: 0, // radians, clockwise, around the star's center (drag/toss spin)
  freeze: null, // { x, y, bob, squash, rotation } while he asks a question: held perfectly still (applyFreeze)
  zoom: 1, // drawn this many times bigger around his middle (events/secret.js leans in close); 1 = normal
  warp: null, // { angle (rad), stretch (1 = none) }: stretched toward a direction (slingshot)
  lookX: 0, // -1..1 eye direction (only the old drawn star used it; the PNGs have painted eyes)
  blink: false, // (old drawn star only; blinks/closed eyes are in the PNG frames now)
  face: 'happy', // which PNG frames to show; set every frame by behaviors/mood.js
  frameFile: 'idle-1', // which PNG file is on screen right now (accessories follow its pose)
  lookUp: false, // set by events (e.g. a star shower) to make him look up
  hushed: false, // true during video calls / fullscreen apps (events/hush.js): ctx.say shows nothing
  // colorSet = folder in assets/sprite/ for the equipped color ('sunny' for 'color-sunny',
  // or the item's `set`, e.g. 'nebula' for color-pink).
  // accessories = what he's wearing, as accessory values (e.g. ['tophat', 'lollipop']): at most
  // one per shop category (see shopCatalog.js / stateSchema.js).
  look: { color: '#ffd84a', colorSet: DEFAULT_SET, accessories: [] },
};

// Usable screen area: the whole display minus the taskbar, wherever the taskbar is (bottom,
// top, left or right), in this window's coordinates: { left, top, right, bottom }.
// WINDOWS QUIRK: the pet window covers the whole display, taskbar included, so its own size
// says nothing about the taskbar. Chromium reports the work area as screen.availLeft/availTop/
// availWidth/availHeight in screen coordinates; the window sits at the display's top-left, so
// subtracting window.screenX/Y converts. Read live, so moving the taskbar while running is
// picked up on the next call.
function workArea() {
  const s = window.screen;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const within = (v, max) => Math.max(0, Math.min(max, v));
  const left = within(Number.isFinite(s.availLeft) ? s.availLeft - window.screenX : 0, W);
  const top = within(Number.isFinite(s.availTop) ? s.availTop - window.screenY : 0, H);
  const right = Math.min(W, left + (s.availWidth || W));
  const bottom = Math.min(H, top + (s.availHeight || H));
  return { left, top, right, bottom };
}
// Kept for existing code: "ground" = lowest y for the star's top-left (just above a bottom
// taskbar), and the usable area's right edge. New code should prefer ctx.area() / petBounds().
const groundY = () => workArea().bottom - SIZE;
const stageWidth = () => workArea().right;

// Session clock, timed events and event log (see ./core/). Session only: reset every launch.
const clock = createClock();
const scheduler = createScheduler(clock);
const { log, events } = createEventLog(clock);

const ctx = {
  api,
  pet,
  petEl,
  stage,
  cursor: { x: -9999, y: -9999 }, // last known cursor position (forwarded mousemove)
  catalog: [],
  groundY,
  stageWidth,
  area: workArea, // usable screen area { left, top, right, bottom } (taskbar on any side)
  say: (text, ms) => {
    text = fillName(text); // "{name}" → what he calls you (./userName.js)
    // Hushed (a video call or a fullscreen app, see events/hush.js): no speech bubbles at all.
    if (pet.hushed) {
      log('say-muted', { text });
      return;
    }
    // Just spawned (events/intro.js sets quietUntil): he says nothing until he's settled in.
    if (clock.seconds < (pet.quietUntil || 0)) {
      log('say-muted', { text, reason: 'just spawned' });
      return;
    }
    bubble.say(text, ms);
    log('say', { text });
  },
  isSpeaking: () => bubble.isShowing(),
  setPinned,
  // Ticks & timed events
  clock, // clock.tick, clock.seconds (since app opened)
  after: scheduler.after, // after(seconds, fn, label) → id
  every: scheduler.every, // every(seconds, fn, label) → id
  cancel: scheduler.cancel, // cancel(id)
  // Event log
  log, // log(type, data)
  events, // events.last(type), .since(seconds), .count(type, withinSeconds), .all(), .onEntry(fn)
  // Scripted events (./events/) — not to be confused with the event *log* above
  startEvent: (name, reason) => eventRunner.start(name, reason), // → true if it started
  stopEvent: (result) => eventRunner.stop(result),
  activeEvent: () => eventRunner.active(), // → name or null
  // Shop try-on: show this accessory value instead of the equipped one (null = back to normal).
  previewAccessory: (value) => setPreviewAccessory(value),
  // Shop try-on for colors/skins: show this color item id instead of the equipped one (null = back).
  previewColor: (id) => setPreviewColor(id),
  // Zooming him up close (pet.zoom, events/secret.js): load sharp copies of these faces for that
  // zoom first, and drop them after.
  prepareCloseup: (faces, zoom) => prepareCloseup(faces, zoom),
  releaseCloseup: () => releaseCloseup(),
};

const eventRunner = createEventRunner(ctx);

// Open DevTools on the pet window and inspect these, e.g. starby.events.all(), starby.startEvent('tag')
window.starby = {
  clock, scheduler, events, pet,
  area: workArea, // usable screen area right now (taskbar excluded)
  startEvent: (name = 'tag') => eventRunner.start(name, 'devtools'),
  stopEvent: () => eventRunner.stop('devtools'),
};

// ---- Look (equipped shop items → what we draw) ----
let prevState = null;

// Log starbits, purchases and equips by comparing each new state with the previous one.
// Done here so starbits.js / the shop don't each need their own logging.
function logStateChanges(prev, next) {
  if (!prev) return;
  if (next.starbits !== prev.starbits) {
    log('starbits', { delta: next.starbits - prev.starbits, total: next.starbits });
  }
  for (const id of next.owned) if (!prev.owned.includes(id)) log('buy', { item: id });
  if (next.equipped.color !== prev.equipped.color) log('equip', { slot: 'color', item: next.equipped.color });
  const was = prev.equipped.accessories || {};
  const now = next.equipped.accessories || {};
  for (const cat of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (now[cat] !== was[cat]) log('equip', { slot: cat, item: now[cat] || null });
  }
}

// Shop try-on (events/shop.js → ctx.previewAccessory): an accessory value shown while you browse
// the shop, replacing whatever he wears in that item's category (others stay on), or null for
// "what he's really wearing". Never saved.
let previewAccessory = null;
let lastState = null;

function setPreviewAccessory(value) {
  previewAccessory = value || null;
  if (lastState) applyLook(lastState);
}

// Same for colors/skins: a color item id (e.g. 'color-pink') shown instead of the equipped
// color while you browse the shop. Never saved; only Equip changes state.equipped.color.
let previewColorId = null;

function setPreviewColor(id) {
  previewColorId = id || null;
  if (lastState) applyLook(lastState);
}

function applyState(state) {
  logStateChanges(prevState, state);
  prevState = structuredClone(state);
  lastState = state;
  applyLook(state);
}

function applyLook(state) {
  const byId = (id) => ctx.catalog.find((item) => item.id === id);
  const tryColor = previewColorId && byId(previewColorId)?.slot === 'color' ? previewColorId : null;
  const colorId = tryColor || state.equipped.color || `color-${DEFAULT_SET}`;
  // Worn accessories: one per category. A try-on replaces the one in its own category.
  let worn = Object.values(state.equipped.accessories || {}).map(byId).filter(Boolean);
  const trying = previewAccessory
    && ctx.catalog.find((item) => item.slot === 'accessory' && item.value === previewAccessory);
  if (trying) worn = [...worn.filter((item) => item.category !== trying.category), trying];
  // Catalog order = drawing order (shoes and tie under, then hats...), whatever order they were put on.
  worn.sort((a, b) => ctx.catalog.indexOf(a) - ctx.catalog.indexOf(b));
  pet.look = {
    color: byId(colorId)?.value ?? pet.look.color,
    // Each shop color is a PNG set: assets/sprite/<set>/. An item can name its folder with
    // `set` (e.g. color-pink → 'nebula'); otherwise it's the id minus "color-".
    colorSet: byId(colorId)?.set ?? colorId.replace(/^color-/, ''),
    accessories: worn.map((item) => item.value).filter((v) => v !== 'none'),
  };
  // Load that color's frames in the background (missing files fall back to sunny meanwhile).
  frames.loadAll(pet.look.colorSet);
  floaters.setActive(pet.look.accessories);
}

// ---- Where things are on screen ----
const center = () => ({ x: pet.x + SIZE / 2, y: pet.y + pet.bob + SIZE / 2 });

// A body point (accessories.js anchor, e.g. 'lhand') on screen, for the frame shown right now,
// through the same transform the canvas gets in render() (squash about his feet, then the spin
// about his middle), so e.g. the balloon string stays tied to his hand while he swings.
function anchorOnScreen(name) {
  const a = anchorAt(pet.frameFile || 'idle-1', name);
  if (!a) return null;
  const px = a.x * CSS_PER_ART; // in the #pet box, css px
  const py = a.y * CSS_PER_ART;
  const qx = (px - SIZE / 2) / Math.sqrt(pet.squash); // scale(1/√squash, squash) about the feet
  const qy = (py - SIZE) * pet.squash + SIZE / 2; // ...then translateY(+half)
  const c = Math.cos(pet.rotation);
  const s = Math.sin(pet.rotation);
  return {
    x: pet.x + SIZE / 2 + qx * c - qy * s,
    y: pet.y + pet.bob + SIZE + qx * s + qy * c - SIZE / 2, // rotate, then translateY(-half)
  };
}

// Balloon, UFO and star tail (./floaters.js): behind him, following with a lag.
const floaters = createFloaters({
  stage, petEl, art: accessoryArt, size: () => SIZE, anchor: anchorOnScreen, center,
  area: workArea, speaking: () => bubble.isShowing(), // buddies: Paul stays on screen; all keep clear of text
});

// ---- Size setting (Settings → "Starby size") ----
function applySize(px) {
  const next = Math.round(Math.min(SIZE_MAX, Math.max(SIZE_MIN, Number(px) || SIZE_DEFAULT)));
  if (next === SIZE) return;
  const old = SIZE;
  SIZE = next;
  pet.size = next;
  layoutForSize();
  fallback = null; // the old drawn star (only used if the PNGs are missing) is sized per SIZE
  // Grow/shrink around his feet: same middle, same ground line.
  pet.x += (old - next) / 2;
  pet.y += old - next;
  if (pet.mode === 'idle') {
    const kept = clampToScreen(ctx, pet.x, pet.y);
    pet.x = kept.x;
    pet.y = kept.y;
  }
  // Balloon/UFO/trail canvases are made for one size: rebuild them.
  floaters.setActive([]);
  floaters.setActive(pet.look.accessories);
  log('size', { from: old, to: next });
}

// ---- Render ----
const g = canvas.getContext('2d');
g.imageSmoothingQuality = 'high';
let shownFace = null; // face currently on screen...
let faceSince = 0; // ...since this time (ms), so its frames alternate from the start
let fallback = null; // the old drawn star, only if the PNGs can't load

// QUESTION FREEZE: dialogue/dialogue.js sets pet.freeze = { x, y, bob, squash, rotation } while he
// asks you something (the right-click dialogue, "wanna play?", "wanna hear a secret?"...). Applied
// AFTER every behavior and event has run this frame, so nothing (a waiting bounce, idle bob, an
// event's motion) can nudge him while the answer boxes are centered on him. A hop / squash / tilt he
// was in the middle of settles quickly (FREEZE_SETTLE). Picking him up drops the freeze.
const FREEZE_SETTLE = 30; // 1/s
function applyFreeze(dt) {
  const fz = pet.freeze;
  if (!fz) return;
  if (pet.mode === 'drag' || pet.mode === 'toss') { pet.freeze = null; return; }
  const k = 1 - Math.exp(-FREEZE_SETTLE * dt);
  fz.bob -= fz.bob * k;
  fz.squash += (1 - fz.squash) * k;
  fz.rotation -= fz.rotation * k;
  pet.x = fz.x;
  pet.y = fz.y;
  pet.bob = fz.bob;
  pet.squash = fz.squash;
  pet.rotation = fz.rotation;
  pet.warp = null;
}

// ROOM TO TALK: his speech bubble sits centered over him with its tail pointing at him (the tail is
// part of the bubble art, in its middle). Near a screen edge the bubble would have to slide sideways
// and the tail would point past him, so instead HE steps away from the edge while he talks (quickly,
// like the dialogue's slide), and the bubble stays right on him. pet.speechRoom = { lo, hi }: the
// range of pet.x that leaves room (null while he isn't talking); events that steer him toward a fixed
// spot can keep their target inside it (motion.js speechSafeX).
// Not while something else IS his position: being dragged / flying / slingshot, inside a black hole,
// hidden, zoomed up close (secret.js places that bubble itself), frozen for a question (the dialogue
// slides him itself), or games where his position is the game (pong: he's the ball; the maze's walls;
// the hoop shot's flight; under an asteroid). There the bubble slides as before.
const NO_ROOM_MODES = new Set(['drag', 'toss', 'sling', 'swallowed', 'pong', 'maze', 'hoop', 'shuffle', 'secret', 'runner']);
const ROOM_RATE = 14; // 1/s: how snappily he steps away from the edge...
const ROOM_MIN_SPEED = 600; // ...but at least this fast (px/s), so walking toward the edge can't win
function makeSpeechRoom(dt) {
  pet.speechRoom = null;
  const r = bubble.reach();
  if (!r || pet.freeze || pet.hiding || (pet.zoom || 1) > 1.01 || NO_ROOM_MODES.has(pet.mode)) return;
  const a = workArea();
  const lo = a.left + bubble.EDGE - r.from; // pet.x at least this...
  const hi = a.right - bubble.EDGE - r.to; // ...and at most this
  if (lo > hi) return; // a bubble wider than the screen: nothing to gain
  pet.speechRoom = { lo, hi };
  if (pet.targetX != null && (pet.mode === 'walk' || pet.mode === 'idle')) pet.targetX = Math.max(lo, Math.min(hi, pet.targetX));
  const d = Math.max(lo, Math.min(hi, pet.x)) - pet.x;
  if (Math.abs(d) < 0.25) return;
  const step = Math.max(Math.abs(d) * Math.min(1, dt * ROOM_RATE), ROOM_MIN_SPEED * dt);
  pet.x += Math.sign(d) * Math.min(Math.abs(d), step);
}

let floatersHidden = false; // balloon / ufo / trail are put away while he's zoomed in

function render(now, dt) {
  const { x, y, bob, squash, look, rotation } = pet;
  const zoom = Math.max(1, pet.zoom || 1);
  // Zoomed: more canvas pixels (steps of 0.5×, at most 8×) so the CSS scale stays sharp.
  const zoomRes = zoom > 1.01 ? Math.min(8, Math.ceil(zoom * 2) / 2) : 1;
  if (zoomRes !== ZOOM_RES) {
    ZOOM_RES = zoomRes;
    layoutForSize();
  }
  // Floaters follow his normal-size body, so they'd hang in the wrong place: hidden meanwhile.
  if ((zoom > 1.01) !== floatersHidden) {
    floatersHidden = zoom > 1.01;
    floaters.setActive(floatersHidden ? [] : look.accessories);
  }
  petEl.style.transform = `translate(${x}px, ${y + bob}px)`;
  // The canvas's transform-origin is his feet (set above). Rotation goes around his middle
  // instead: shift up half a size, rotate, shift back. Only the canvas rotates, so the speech
  // bubble stays upright. Worn accessories are in the canvas, so they spin/squash with him.
  // No mirroring by pet.facing: the PNGs face the viewer, and walking left/right has its own
  // frames (frames.js 'left' / 'right'). Mirroring would flip the wink and tongue to the wrong side.
  const half = SIZE / 2;
  // pet.warp (optional, e.g. behaviors/slingshot.js): stretch him along a direction without
  // turning the art: rotate to that direction, stretch along it, rotate back. Around his middle.
  const w = pet.warp;
  const warp = w && w.stretch !== 1
    ? `rotate(${w.angle}rad) scale(${w.stretch}, ${1 / Math.sqrt(w.stretch)}) rotate(${-w.angle}rad) `
    : '';
  // pet.zoom scales him around his middle too (the same shift-up / shift-back as the spin).
  canvas.style.transform =
    `translateY(${-half}px) ${zoom > 1 ? `scale(${zoom}) ` : ''}${warp}rotate(${rotation}rad) translateY(${half}px) ` +
    `scale(${1 / Math.sqrt(squash)}, ${squash})`;

  // Which frame: pet.face (mood.js), alternating from when that face appeared.
  const face = pet.face || 'happy';
  if (face !== shownFace) {
    shownFace = face;
    faceSince = now;
  }
  const picked = frames.pick(face, look.colorSet, (now - faceSince) / 1000);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  const ox = PAD.side * QX(); // where his frame box starts in the canvas
  const oy = PAD.top * QX();
  if (picked) {
    pet.frameFile = picked.file;
    // Zoomed in: the sharp close-up copy of this exact file, once it's loaded (see prepareCloseup).
    const close = zoom > 1.01 && closeup ? closeup.frames.byFile(look.colorSet, picked.file) : null;
    // Frames come out of frames.js already lined up, with his feet on the bottom edge.
    // Worn accessories are placed in art units; 'back' ones (wings) go under his frame.
    const u = RES / ART;
    const wornArt = closeup ? closeArt : accessoryArt;
    if (look.accessories.length) {
      g.setTransform(u, 0, 0, u, ox, oy);
      drawWorn(g, wornArt, look.accessories, picked.file, now / 1000, 'back');
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    g.drawImage(close || picked.img, ox, oy, RES, RES);
    if (look.accessories.length) {
      g.setTransform(u, 0, 0, u, ox, oy);
      drawWorn(g, wornArt, look.accessories, picked.file, now / 1000);
    }
  } else {
    // No PNG loaded (art missing or failed to load): fall back to the old drawn star so he's
    // never invisible. Should only ever happen if assets/sprite/ is missing.
    if (!fallback) {
      fallback = document.createElement('canvas');
      fallback.width = RES;
      fallback.height = RES;
    }
    drawSprite(fallback, { ...look });
    g.drawImage(fallback, ox, oy, RES, RES);
  }
  floaters.update(dt, now / 1000);
  if (pet.hushed && bubble.isShowing()) bubble.hide(); // a line that started just before the hush
}

// ---- Boot ----
async function boot() {
  // Loading moon (./loadingMoon.js): boot fills it to 30%, the intro's title art the rest.
  ctx.catalog = await api.getCatalog();
  applyState(await api.getState());
  api.onStateChanged(applyState);
  loadingMoon.reach(0.1);

  // Load his standing frames before he first appears (no flash of an empty or old star);
  // the rest of the faces keep loading in the background.
  await frames.loadEssentials(pet.look.colorSet);
  loadingMoon.reach(0.2);
  await frames.loadEssentials(DEFAULT_SET);
  loadingMoon.reach(0.3);
  frames.loadAll(DEFAULT_SET).then(() => accessoryArt.loadAll()); // accessories appear once loaded

  // His size is a setting: apply it now and whenever the Settings slider moves.
  if (api.getSettings) applySize((await api.getSettings()).starbySize);
  api.onSettingsChanged?.((s) => applySize(s.starbySize));

  pet.x = workArea().left + 200;
  pet.y = groundY();
  initClickThrough();
  window.addEventListener('mousemove', (e) => {
    ctx.cursor.x = e.clientX;
    ctx.cursor.y = e.clientY;
  });

  // Every read-only system event (clipboard, idle, power, time of day) goes in the log.
  api.onSystemEvent((evt) => log('system', evt));

  // Commands from the main process, e.g. the right-click menu's "Play tag".
  api.onPetCommand?.((cmd) => {
    if (cmd && cmd.type === 'start-event') eventRunner.start(cmd.name, 'menu');
    // Right-click → Developer: call a debug helper on window.starby (see src/main/ipc.js).
    if (cmd && cmd.type === 'starby' && typeof window.starby[cmd.fn] === 'function') {
      const result = window.starby[cmd.fn](...(cmd.args || []));
      log('dev-command', { fn: cmd.fn, result: typeof result === 'object' ? 'object' : String(result) });
    }
  });

  log('app-start', { at: new Date(clock.startedAt).toISOString() });
  for (const b of BEHAVIORS) b.init?.(ctx);

  let last = performance.now();
  let lastMode = pet.mode;
  const onTick = (tick) => {
    scheduler.run(tick); // timed events first
    for (const b of BEHAVIORS) b.onTick?.(ctx, tick); // then behavior decisions
    eventRunner.onTick(tick); // then the active event, which gets the final say
  };

  const frame = (now) => {
    const realDt = (now - last) / 1000;
    last = now;
    // Ticks follow real time (see core/clock.js); motion uses a clamped dt so a stall
    // doesn't teleport the star.
    clock.advance(realDt, onTick);
    const dt = Math.min(0.05, realDt);
    for (const b of BEHAVIORS) b.update?.(ctx, dt);
    eventRunner.update(dt);
    makeSpeechRoom(dt); // talking near an edge: step away from it so the bubble points at him
    applyFreeze(dt); // last: while he's asking a question, nothing moves him
    // Taskbar moved (or the screen changed) while he was sitting still: step out from under it.
    if (pet.mode === 'idle') {
      const kept = clampToScreen(ctx, pet.x, pet.y);
      pet.x = kept.x;
      pet.y = kept.y;
    }

    if (pet.mode !== lastMode) {
      // Skip routine idle↔walk switches (walks are logged as 'walk' already) to keep the log useful.
      const routine = ['idle', 'walk'].includes(lastMode) && ['idle', 'walk'].includes(pet.mode);
      if (!routine) log('mode', { from: lastMode, to: pet.mode });
      lastMode = pet.mode;
    }

    render(now, dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot();
