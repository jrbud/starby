// ASTEROIDS — a RARE sky event (./happenings.js, low weight): "ASTEROIDS INCOMING!!" Starby
// stops in the middle of the screen and YOUR MOUSE BECOMES HIS SHIELD: a hand-drawn line that circles
// him, always on the side your cursor is on. Asteroids fly in from the edges of the screen straight at
// him; swing the shield round to block them.
//
//   duck     ASKS FIRST, like the alien attack: he runs down to the taskbar and ducks half behind it,
//            "oh no... asteroids incoming!" (DUCK_FOR seconds)
//   ask      he pops up, the line stays as his question, with [I'll protect you!] [Take cover!] around
//            him (showMenu, the same menu as the right-click dialogue). No answer within ASK_FOR seconds,
//            or clicking away = Take cover.
//   cover    "Take cover!": he ducks all the way behind the taskbar, and asteroids rain down from the top
//            of the screen for SHOWER_FOR seconds, each one crashing into the bottom (impact + dust). Once
//            the last one has hit (+ EMERGE_DELAY), he pops back up: "phew... that could've been bad". No reward.
//            He hides in the middle of the screen, left to right.
//   gather   "I'll protect you!": the game. He glides to the middle of the usable screen, nervous.
//   warn     WARN_FOR seconds: the shield appears, "move your mouse to block them!"
//   defend   ROUNDS of asteroids, each harder than the last (faster, closer together, wilder angles;
//            the last one also sends CLUSTERS of rocks from about the same direction), with a short
//            BREAK and a line from him before each round ("here comes round 2!"). Inside a round it
//            ramps up too. The whole thing is planned up front by ARRIVAL time, so there's always
//            enough time to swing the shield between two rocks (a bigger turn gets a bigger gap).
//              blocked  the rock BOUNCES off the shield: straight back if it hit the middle, glancing off
//                       to the side near an end, spinning faster, and flies off screen. Impact + dust where
//                       it hit, and the shield gets knocked back a little.
//              missed   it hits him: impact, a squish and a dizzy face for a moment. LIVES hits = lost
//   won      he survived: cheers, and starbits burst out of him: REWARD[1] with no hits, down to REWARD[0]
//            with LIVES - 1 hits (a rare event, so a lot).
//   lost     the LIVES-th hit knocks him dizzy: "ow... space is rude". No reward. The rocks left
//            crumble away.
//
// ART (the team's, nothing drawn by code): the asteroid is assets/accessories/buddies-3.png (the rock
// buddy accessory; its empty canvas is trimmed at load), the shield is assets/menuIcons/line.png (the
// hand-drawn stroke the settings sliders and the star quiz use). Effects: impact1/2 + dust1/2
// (../effects.js). Missing art: a console warning, and it never starts (so it can't run invisible).
//
// Owns the star via pet.mode = 'asteroids' (behaviors stand down). His pointer events are off (so a
// click can't grab him mid-wave) and pet.hiding / pet.noDialogue keep starbit drops, the mood label
// and the right-click dialogue away. Priority 14 like the other sky events.
// DevTools: starby.happening('asteroids'), or starby.asteroids(10) for a short run (every round is
// squeezed so the whole thing takes about 10 seconds).
import { rand, clamp, approach } from '../behaviors/motion.js';
import { lineBag } from '../behaviors/chatter.js';
import { requestMood } from '../behaviors/mood.js';
import { burstStarbits } from '../behaviors/starbits.js';
import { createEffects } from '../effects.js';
import { showMenu, closeMenu } from '../dialogue/dialogue.js';
import { applyDuckClip, clearDuckClip } from '../hideBehindTaskbar.js'; // ducking behind the taskbar (shared with the other hiding event)
import { sfx } from '../../shared/sfx.js';

// ---- Tuning ----
const ROCK_ART = '../../../assets/accessories/buddies-3.png'; // relative to src/renderer/pet/index.html
const SHIELD_ART = '../../../assets/menuIcons/line.png';

// Asking first (like the alien attack's start, alienAttack.js)
const DUCK_FOR = 2.6; // seconds: he ducks half behind the taskbar and says "oh no... asteroids incoming!"
const PEEK_SHOW = 0.55; // share of him showing while he ducks
const RISE_FOR = 0.35; // seconds popping up before the question
const ASK_FOR = 15; // seconds to answer (then he takes cover)
// "Take cover!": the shower he hides from
const SHOWER_START = 0.8; // seconds after ducking down before the first rock appears
const SHOWER_FOR = 5; // seconds of rocks falling
const SHOWER_GAP = [0.12, 0.35]; // seconds between falling rocks
const SHOWER_SPEED = [650, 1050]; // px/s, falling
const SHOWER_SIDEWAYS = 120; // px/s at most, a little slant
const EMERGE_DELAY = 2; // seconds after the LAST rock hits the ground before he comes back out
const EMERGE_FOR = 1.8; // seconds from popping back up ("phew...") to the end

const WARN_FOR = 2.8; // seconds between "incoming!" and the first rocks arriving
const LIVES = 3; // hits he can take; the LIVES-th one ends it
const REWARD = [25, 50]; // starbits: LIVES - 1 hits → 25 ... no hits → 50
const WON_FOR = 2.2; // seconds of cheering before it ends
const LOST_FOR = 2.6;

// Sizes, in star-sizes
const SHIELD_R = 0.95; // shield distance from his center
const SHIELD_LEN = 1.2; // shield length
const SHIELD_THICK = 0.13; // shield thickness (the light line; the line art is stretched to this)
// The shield's look: a LIGHT line outlined in the dark line art. On top, a copy of the art tinted
// SHIELD_LIGHT (the hand-drawn shape kept, as a mask over the colour, like the settings sliders).
// Behind it, the dark original stamped in a ring around it (SHIELD_OUTLINE × the thickness out), so
// the outline is the inner line's exact shape grown evenly on every side, not a stretched copy.
const SHIELD_LIGHT = '#ffe8a3'; // the app's yellow
const SHIELD_OUTLINE = 0.45;
const OUTLINE_STAMPS = 24; // directions in the ring (more = rounder corners)
let shieldLayer = null; // offscreen canvas the outlined shield is built in each frame
const ROCK_SIZE = [0.45, 0.6]; // asteroid size (longest side)
const STARBY_HIT = 0.3; // his hitbox radius

// The rounds, easiest first. Each ramps from its first value to its second over the round.
//   for       seconds of rocks
//   speed     px/s
//   gap       seconds between arrivals...
//   turn      ...plus up to this much more when the next one comes from the other side
//   cluster   chance a rock comes with 1–2 more from about the same direction, close behind
const ROUNDS = [
  // (tuned in a simulation with a human-ish player: round 1 is a warm-up nobody should miss, round 2
  // catches the odd slow swing, round 3 is where it gets hard)
  // The rounds add up to 49.5s of rocks; with the intro, breaks and ending the event lasts 60s.
  { for: 14, speed: [240, 300], gap: [1.2, 0.95], turn: [0.55, 0.5], cluster: 0 },
  { for: 15, speed: [340, 450], gap: [0.8, 0.55], turn: [0.4, 0.34], cluster: 0.15 },
  { for: 20.5, speed: [470, 620], gap: [0.52, 0.34], turn: [0.3, 0.24], cluster: 0.3 },
];
const FIRST_ARRIVAL = 1.2; // seconds into a round the first rock reaches the shield
const BREAK = 2.2; // seconds of calm between rounds (after the last rock of a round is gone)
const MIN_GAP = 0.28; // never closer than this (two rocks from the same side)
const CLUSTER_SPREAD = 0.22; // radians: how far apart a cluster's rocks come in (one good block can catch them)
const CLUSTER_GAP = 0.16; // seconds between a cluster's rocks
const HIT_FACE_FOR = 0.7; // seconds of dizzy face after a hit

// Bouncing off the shield
const BOUNCE_KEEP = 0.85; // share of its speed a rock keeps when it bounces
const BOUNCE_GLANCE = 1.0; // radians it's turned aside when it hits the very end of the shield (0 at the middle)
const BOUNCE_SPIN = 3; // × its spin after a bounce

const LINES = {
  // Asking first: said while he ducks, and stays as his question with the two answers.
  ask: lineBag(['oh no... asteroids incoming!']),
  phew: lineBag(["phew... that could've been bad"]), // after taking cover, when the rocks are gone
  incoming: 'ASTEROIDS INCOMING!!',
  how: lineBag(['move your mouse to block them!', 'your mouse is my shield! block them!', 'quick, block them with your mouse!']),
  ow: lineBag(['ow!', 'oof!', 'ouch!', 'hey!']),
  // Before round 2, 3, ... (index 0 = round 2)
  round: [
    lineBag(['don\'t get too comfy! more are on the way!', 'there\'s more??? oh no...', "uh oh... there's more!"]),
    lineBag(['big wave incoming!!', 'last round! the big ones!', "here they ALL come!!", 'take cover!!!']),
  ],
  won: lineBag(['phew!! we did it!', 'not a scratch! ok, maybe a scratch', 'you saved me! space rocks: 0, us: 1']),
  perfect: lineBag(['PERFECT! not a single one got through!', "flawless!! you're the best shield ever"]),
  lost: lineBag(['ow... space is rude', "ok... i'm seeing stars. the bad kind", 'ow ow ow... next time']),
};

// ---- Art ----
const art = { state: 'idle', rock: null, rockAspect: 1, shield: null };

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });
}

// The art sits on a big canvas with lots of empty space: cut out just the drawn part (found on a
// small copy, so it's quick) and shrink it to `maxSide` px on its longest side.
async function trimmed(src, maxSide) {
  const img = await loadImage(src);
  const k = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.max(1, Math.round(img.naturalWidth * k));
  const H = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, W, H);
  const { data } = g.getImageData(0, 0, W, H);
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4 + 3] > 20) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) throw new Error(`${src} is empty`);
  const sx = x0 / k;
  const sy = y0 / k;
  const sw = (x1 - x0 + 1) / k;
  const sh = (y1 - y0 + 1) / k;
  const s = Math.min(1, maxSide / Math.max(sw, sh));
  const bmp = await createImageBitmap(img, sx, sy, sw, sh, {
    resizeWidth: Math.max(1, Math.round(sw * s)), resizeHeight: Math.max(1, Math.round(sh * s)), resizeQuality: 'high',
  });
  return { bmp, aspect: sw / sh };
}

// The line art in one flat colour (keeps its hand-drawn shape: the art's pixels as a mask).
function tinted(img, color) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

function loadArt() {
  if (art.state !== 'idle') return;
  art.state = 'loading';
  Promise.all([trimmed(ROCK_ART, 256), trimmed(SHIELD_ART, 512)])
    .then(([rock, shield]) => {
      art.rock = rock.bmp;
      art.rockAspect = rock.aspect;
      art.shield = shield.bmp;
      art.shieldLight = tinted(shield.bmp, SHIELD_LIGHT);
      art.state = 'ready';
    })
    .catch((err) => {
      art.state = 'missing';
      console.warn(`[asteroids] missing art (${err.message}): see asteroids.js`);
    });
}

// ---- State ----
let endIt = null;
let run = null; // everything about the current wave (see start)
let fx = null; // our own effects player (impact / dust)
let canvas = null; // rocks + shield are drawn here, behind him
let lengthOverride = null; // starby.asteroids(10): seconds the whole thing should take

const areaOf = (ctx) => (ctx.area ? ctx.area() : { left: 0, top: 0, right: ctx.stageWidth(), bottom: ctx.groundY() + ctx.pet.size });
const cursorOn = (c) => c.x > -1000 && c.y > -1000;
const lerp = (a, b, k) => a + (b - a) * k;
const deg = (r) => (r * 180) / Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)); // → -π..π

function finish(result) {
  const end = endIt;
  endIt = null;
  end?.(result);
}

function setPhase(phase) {
  run.phase = phase;
  run.phaseT = 0;
}

// Where he stands: the middle of the usable screen (his center).
function middle(a) {
  return { x: (a.left + a.right) / 2, y: (a.top + a.bottom) / 2 };
}

// How far from `c` the screen's edge is along angle `ang` (so rocks start just off screen).
function edgeDistance(a, c, ang) {
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  const tx = ux > 1e-6 ? (a.right - c.x) / ux : ux < -1e-6 ? (a.left - c.x) / ux : Infinity;
  const ty = uy > 1e-6 ? (a.bottom - c.y) / uy : uy < -1e-6 ? (a.top - c.y) / uy : Infinity;
  return Math.min(tx, ty);
}

// One round, planned by when each rock reaches the shield. Each next rock comes from the same side (a
// quick stream), the other side, or anywhere; the gap grows with how far the shield has to swing, so
// it's always possible. Sometimes (round.cluster) a rock brings 1–2 more from about the same direction.
function planRound(a, c, S, round, length) {
  const rocks = [];
  const R = SHIELD_R * S;
  const add = (ang, t, k) => {
    const size = rand(...ROCK_SIZE) * S;
    const dist = edgeDistance(a, c, ang) + size; // starts just off screen
    // Travel to the shield must fit before its arrival time (the first ones come in quicker).
    const speed = Math.max(lerp(...round.speed, k) * rand(0.9, 1.1), (dist - R) / Math.max(0.6, t));
    rocks.push({ ang, size, dist, speed, spawnAt: t - (dist - R) / speed, spin: rand(-3, 3), rot: rand(0, Math.PI * 2), state: 'waiting' });
  };
  let t = FIRST_ARRIVAL;
  let ang = rand(-Math.PI, Math.PI);
  while (t < length) {
    const k = clamp(t / length, 0, 1);
    add(ang, t, k);
    if (Math.random() < round.cluster) { // a cluster: 1–2 more right behind, from about the same way
      const extra = Math.random() < 0.5 ? 1 : 2;
      for (let i = 1; i <= extra; i++) add(wrap(ang + rand(-CLUSTER_SPREAD, CLUSTER_SPREAD)), t + i * CLUSTER_GAP, k);
      t += extra * CLUSTER_GAP;
    }
    const r = Math.random();
    const turn = r < 0.3 ? rand(-0.3, 0.3) // stream from about the same side
      : r < 0.6 ? Math.PI + rand(-0.6, 0.6) // the other side
        : rand(-Math.PI, Math.PI); // anywhere
    const swing = Math.abs(wrap(turn)) / Math.PI; // 0 = same spot, 1 = straight across
    t += Math.max(MIN_GAP, lerp(...round.gap, k) * rand(0.85, 1.15) + swing * lerp(...round.turn, k));
    ang = wrap(ang + turn);
  }
  return rocks;
}

// Seconds of rocks in round `i` (all squeezed for starby.asteroids(10)).
function roundLength(i) {
  const total = ROUNDS.reduce((s, r) => s + r.for, 0);
  return ROUNDS[i].for * (run.length ? run.length / total : 1);
}

function startRound(ctx, a, i) {
  run.round = i;
  // Rocks still bouncing away from the last round keep flying; the new round's are added.
  run.rocks = run.rocks.filter((r) => r.state === 'bounced').concat(planRound(a, run.center, ctx.pet.size, ROUNDS[i], roundLength(i)));
  setPhase('defend');
  ctx.log('asteroids-round', { round: i + 1 });
}

// ---- Ducking behind the taskbar: applyDuckClip / clearDuckClip (../hideBehindTaskbar.js, shared with the alien attack) ----
function moveHimToward(pet, tx, ty, speed, dt) {
  const dx = tx - pet.x;
  const dy = ty - pet.y;
  const d = Math.hypot(dx, dy);
  if (d <= speed * dt || d < 0.5) { pet.x = tx; pet.y = ty; return true; }
  pet.x += (dx / d) * speed * dt;
  pet.y += (dy / d) * speed * dt;
  return false;
}

// "Take cover!": rocks falling from the top of the screen, crashing into the bottom.
function planShower(a, S) {
  const rocks = [];
  let t = SHOWER_START;
  while (t < SHOWER_START + SHOWER_FOR) {
    const size = rand(...ROCK_SIZE) * S;
    rocks.push({
      size, spawnAt: t, state: 'waiting', shower: true,
      x: rand(a.left + size, a.right - size), y: a.top - size,
      vx: rand(-SHOWER_SIDEWAYS, SHOWER_SIDEWAYS), vy: rand(...SHOWER_SPEED),
      rot: rand(0, Math.PI * 2), spin: rand(-4, 4),
    });
    t += rand(...SHOWER_GAP);
  }
  return rocks;
}
function updateShower(dt, a) {
  for (const r of run.rocks) {
    if (r.state === 'waiting') {
      if (run.phaseT < r.spawnAt) continue;
      r.state = 'fly'; // (drawn like the game's rocks)
    }
    if (r.state !== 'fly') continue;
    r.x += r.vx * dt;
    r.y += r.vy * dt;
    r.rot += r.spin * dt;
    if (r.y + r.size * 0.35 >= a.bottom) { // hits the bottom of the screen
      r.state = 'gone';
      run.lastImpactAt = run.phaseT; // (he waits EMERGE_DELAY after the last one before coming out)
      crashFx(r.x, a.bottom, Math.PI / 2, r.size, true);
      sfx.play('explode', { volume: 0.25 });
    }
  }
}
const showerOver = () => run.rocks.every((r) => r.state === 'gone');

// ---- Effects ----
// Impact lines + a dust puff where a rock hits. `angle` points from the rock into what it hit
// (impact art is drawn for a wall on the RIGHT; dust is drawn sitting on a floor).
function crashFx(x, y, angle, size, strong) {
  if (!fx || fx.count() > 30) return;
  const S = size * (strong ? 1.5 : 1.2);
  fx.play('impact', { x: x - Math.cos(angle) * S * 0.45, y: y - Math.sin(angle) * S * 0.45, size: S, rotate: deg(angle), life: 0.32, every: 0.06, front: true });
  const D = size * 1.1;
  fx.play('dust', {
    x: x - Math.cos(angle) * D * 0.43, y: y - Math.sin(angle) * D * 0.43, size: D, rotate: deg(angle) - 90,
    life: 0.5, every: 0.1, drift: { x: -Math.cos(angle) * D * 0.2, y: -Math.sin(angle) * D * 0.2 }, grow: 0.2,
  });
}

// A rock that's left over when the wave ends just crumbles into dust.
function crumble(rock) {
  fx?.play('dust', { x: rock.x, y: rock.y, size: rock.size * 1.2, rotate: rand(0, 360), life: 0.5, every: 0.1, grow: 0.3 });
}

// ---- Drawing ----
function ensureCanvas(ctx) {
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'asteroids';
    Object.assign(canvas.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none' });
  }
  if (!canvas.parentNode) {
    if (ctx.petEl.parentNode === ctx.stage) ctx.stage.insertBefore(canvas, ctx.petEl);
    else ctx.stage.appendChild(canvas);
  }
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
  }
  canvas.style.display = '';
  return dpr;
}

function hideCanvas() {
  if (!canvas) return;
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  canvas.style.display = 'none';
}

function draw(ctx, a) {
  const dpr = ensureCanvas(ctx);
  const g = canvas.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.save();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.beginPath();
  g.rect(a.left, a.top, a.right - a.left, a.bottom - a.top); // the taskbar covers anything below
  g.clip();
  g.imageSmoothingQuality = 'high';

  for (const r of run.rocks) {
    if (r.state !== 'fly' && r.state !== 'passed' && r.state !== 'bounced') continue;
    const w = art.rockAspect >= 1 ? r.size : r.size * art.rockAspect;
    const h = art.rockAspect >= 1 ? r.size / art.rockAspect : r.size;
    const cs = Math.cos(r.rot) * dpr;
    const sn = Math.sin(r.rot) * dpr;
    g.setTransform(cs, sn, -sn, cs, r.x * dpr, r.y * dpr);
    g.drawImage(art.rock, -w / 2, -h / 2, w, h);
  }

  // The shield: tangent to the circle around him, on the cursor's side. A light line outlined in the
  // dark line art (see SHIELD_LIGHT). Built in an offscreen layer at full strength, then drawn faded
  // in one go, so overlapping outline stamps don't show darker while the shield fades.
  if (run.shieldK > 0.01) {
    const S = ctx.pet.size;
    const c = run.center;
    const R = SHIELD_R * S + run.kick;
    const len = SHIELD_LEN * S * run.shieldK;
    const thick = SHIELD_THICK * S;
    const x = c.x + Math.cos(run.shieldAng) * R;
    const y = c.y + Math.sin(run.shieldAng) * R;
    const along = run.shieldAng + Math.PI / 2;
    const cs = Math.cos(along) * dpr;
    const sn = Math.sin(along) * dpr;
    const o = thick * SHIELD_OUTLINE; // outline width past each edge
    const L = shieldLayer || (shieldLayer = document.createElement('canvas'));
    const lw = Math.ceil((len + 2 * o) * dpr) + 2;
    const lh = Math.ceil((thick + 2 * o) * dpr) + 2;
    if (L.width !== lw || L.height !== lh) { L.width = lw; L.height = lh; } // resizing also clears it
    const lg = L.getContext('2d');
    lg.setTransform(1, 0, 0, 1, 0, 0);
    lg.clearRect(0, 0, lw, lh);
    lg.setTransform(dpr, 0, 0, dpr, lw / 2, lh / 2); // origin at the layer's center, in CSS px
    for (let i = 0; i < OUTLINE_STAMPS; i++) {
      const a = (i / OUTLINE_STAMPS) * Math.PI * 2;
      lg.drawImage(art.shield, -len / 2 + Math.cos(a) * o, -thick / 2 + Math.sin(a) * o, len, thick);
    }
    lg.drawImage(art.shieldLight || art.shield, -len / 2, -thick / 2, len, thick);
    g.globalAlpha = run.shieldK;
    g.setTransform(cs, sn, -sn, cs, x * dpr, y * dpr);
    g.drawImage(L, -lw / 2 / dpr, -lh / 2 / dpr, lw / dpr, lh / dpr);
    g.globalAlpha = 1;
  }
  g.restore();
}

// ---- The wave ----
function updateShield(ctx, dt) {
  const { cursor } = ctx;
  const c = run.center;
  if (cursorOn(cursor)) {
    const dx = cursor.x - c.x;
    const dy = cursor.y - c.y;
    if (dx * dx + dy * dy > 16) run.shieldAng = Math.atan2(dy, dx); // (cursor right on him: keep the last angle)
  }
  run.kick = approach(run.kick, 0, dt, 14);
}

function updateRocks(ctx, dt, blocking, a) {
  const S = ctx.pet.size;
  const c = run.center;
  const R = SHIELD_R * S;
  const halfLen = (SHIELD_LEN * S) / 2;
  for (const r of run.rocks) {
    if (r.state === 'bounced') { // flying off after bouncing off the shield, until it's off screen
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.rot += r.spin * dt;
      const m = r.size;
      if (r.x < a.left - m || r.x > a.right + m || r.y < a.top - m || r.y > a.bottom + m) r.state = 'gone';
      continue;
    }
    if (blocking === false && r.state === 'waiting') continue; // (between rounds / after the end: no new ones)
    if (r.state === 'waiting') {
      if (run.phaseT < r.spawnAt) continue;
      r.state = 'fly';
      r.d = r.dist - (run.phaseT - r.spawnAt) * r.speed; // (catch up if this frame came late)
    }
    if (r.state !== 'fly' && r.state !== 'passed') continue;
    r.d -= r.speed * dt;
    r.rot += r.spin * dt;
    r.x = c.x + Math.cos(r.ang) * r.d;
    r.y = c.y + Math.sin(r.ang) * r.d;
    const into = r.ang + Math.PI; // the way it's flying (toward him)

    // Reaching the shield's circle: blocked if the shield is on that side, otherwise it gets through.
    if (r.state === 'fly' && r.d - r.size * 0.35 <= R) {
      const reach = Math.atan2(halfLen + r.size * 0.3, R);
      const off = wrap(r.ang - run.shieldAng); // how far from the shield's middle it hit (radians)
      if (blocking && Math.abs(off) <= reach) {
        bounce(r, off / reach, c, R);
        run.blocked += 1;
        run.kick = -S * 0.12; // knocked back toward him a little
        crashFx(c.x + Math.cos(r.ang) * R, c.y + Math.sin(r.ang) * R, into, r.size, false);
        sfx.play('explode', { volume: 0.3 });
        continue;
      }
      r.state = 'passed';
    }
    if (r.state === 'passed' && r.d - r.size * 0.3 <= STARBY_HIT * S) {
      r.state = 'hit';
      gotHit(ctx, r, into);
    }
  }
}

// Bounce a rock off the shield. `along` = where on the shield it hit: 0 = the middle (straight back
// out), ±1 = the very end (glances off to that side). Pushed out to the shield's face so it can't
// stick inside it.
function bounce(r, along, c, R) {
  const out = r.ang + clamp(along, -1, 1) * BOUNCE_GLANCE + rand(-0.12, 0.12);
  const speed = r.speed * BOUNCE_KEEP;
  r.state = 'bounced';
  r.d = R + r.size * 0.35;
  r.x = c.x + Math.cos(r.ang) * r.d;
  r.y = c.y + Math.sin(r.ang) * r.d;
  r.vx = Math.cos(out) * speed;
  r.vy = Math.sin(out) * speed;
  r.spin = Math.max(1, Math.abs(r.spin)) * BOUNCE_SPIN * (along >= 0 ? 1 : -1); // spun the way it glanced
}

function gotHit(ctx, rock, into) {
  const { pet } = ctx;
  run.hits += 1;
  const c = run.center;
  crashFx(c.x + Math.cos(rock.ang) * STARBY_HIT * pet.size, c.y + Math.sin(rock.ang) * STARBY_HIT * pet.size, into, rock.size, true);
  sfx.play('damage');
  pet.squash = 0.68;
  run.knock = { x: Math.cos(into) * pet.size * 0.18, y: Math.sin(into) * pet.size * 0.18 };
  run.hitFace = HIT_FACE_FOR;
  ctx.log('asteroids-hit', { hits: run.hits });
  if (run.hits >= LIVES) {
    lose(ctx);
    return;
  }
  ctx.say(LINES.ow(), 900);
}

// The wave's over: rocks still coming crumble away (ones bouncing off keep flying off screen).
function clearRocks() {
  for (const r of run.rocks) {
    if (r.state === 'bounced') continue;
    if (r.state === 'fly' || r.state === 'passed') crumble(r);
    r.state = 'gone';
  }
}

// Nothing left coming at him (bouncing-away rocks don't count).
const roundClear = () => run.rocks.every((r) => r.state !== 'waiting' && r.state !== 'fly' && r.state !== 'passed');

function win(ctx) {
  clearRocks();
  const n = Math.round(lerp(REWARD[1], REWARD[0], run.hits / (LIVES - 1)));
  ctx.pet.faceOverride = 'cheering';
  ctx.say(run.hits === 0 ? LINES.perfect() : LINES.won(), 3000);
  burstStarbits(ctx, n);
  requestMood(ctx, 'happy', 'blocked the asteroids');
  ctx.log('asteroids-end', { result: 'won', hits: run.hits, blocked: run.blocked, starbits: n });
  setPhase('won');
}

function lose(ctx) {
  clearRocks();
  ctx.pet.faceOverride = 'dizzy';
  ctx.say(LINES.lost(), 3000);
  ctx.log('asteroids-end', { result: 'lost', hits: run.hits, blocked: run.blocked });
  setPhase('lost');
}

// The game itself (after "I'll protect you!"), where he stands in the middle behind the shield.
const GAME_PHASES = new Set(['gather', 'warn', 'defend', 'break', 'won', 'lost']);

export default {
  name: 'asteroids',
  category: 'sky', // a sky event (happenings.js), with a low weight so it's rare
  priority: 14, // like the other sky events: beats a dance, below hush (15) / focus (16) / the shop (20)

  init(ctx) {
    loadArt();
    fx = createEffects({ stage: ctx.stage, petEl: ctx.petEl });
    fx.preload(['impact', 'dust']);
    if (typeof window !== 'undefined' && window.starby) {
      window.starby.asteroids = (seconds) => {
        lengthOverride = Number.isFinite(seconds) && seconds > 0 ? seconds : null;
        if (ctx.activeEvent()) ctx.stopEvent('dev'); // a dev trigger always works: end whatever's running
        return ctx.startEvent('asteroids', 'devtools');
      };
    }
  },

  canStart(ctx, reason) {
    const { pet, cursor } = ctx;
    if (art.state !== 'ready') {
      if (reason === 'devtools') console.warn(`[asteroids] art not ready (${art.state})`);
      return false;
    }
    if (pet.mode === 'drag' || pet.mode === 'toss' || pet.mode === 'sling') return false;
    return reason === 'devtools' || cursorOn(cursor); // you need a mouse on screen to be the shield
  },

  watchFrame(ctx, dt) {
    fx?.update(dt); // effects finish playing even after the event ends
  },

  start(ctx, end, reason) {
    const { pet } = ctx;
    endIt = end;
    const a = areaOf(ctx);
    run = {
      phase: 'duck', phaseT: 0, answer: null, said: new Set(), center: middle(a), rocks: [], hits: 0, blocked: 0, round: 0,
      length: lengthOverride, shieldAng: -Math.PI / 2, shieldK: 0, kick: 0,
      knock: { x: 0, y: 0 }, hitFace: 0,
    };
    lengthOverride = null;
    pet.mode = 'asteroids';
    pet.hiding = true; // no starbit drops / mood label while this is going on
    pet.noDialogue = true; // no right-click dialogue
    pet.faceOverride = 'dragged'; // nervous
    pet.rotation = 0;
    pet.bob = 0;
    ctx.petEl.style.pointerEvents = 'none'; // can't be grabbed mid-wave
    ctx.log('asteroids', { reason });
  },

  onTick(ctx) {
    if (!endIt || !run) return;
    if (ctx.pet.mode !== 'asteroids') finish(`interrupted:${ctx.pet.mode}`);
  },

  update(ctx, dt) {
    if (!endIt || !run) return;
    const { pet } = ctx;
    dt = Math.min(dt, 0.05);
    run.phaseT += dt;
    const a = areaOf(ctx);
    const S = pet.size;

    if (run.phase === 'duck') {
      // Down to the taskbar, half behind it: "oh no... asteroids incoming!"
      if (!run.said.has('ask')) { run.said.add('ask'); run.askLine = LINES.ask(); ctx.say(run.askLine, (DUCK_FOR + RISE_FOR) * 1000); }
      // He hides in the middle of the screen (left to right), half behind the taskbar.
      moveHimToward(pet, (a.left + a.right) / 2 - S / 2, a.bottom - S * PEEK_SHOW, 700, dt);
      applyDuckClip(ctx, a);
      if (run.phaseT >= DUCK_FOR) setPhase('rise');
    } else if (run.phase === 'rise') {
      moveHimToward(pet, pet.x, a.bottom - S - 6, 900, dt);
      applyDuckClip(ctx, a);
      if (run.phaseT >= RISE_FOR) {
        clearDuckClip(ctx);
        setPhase('ask');
        run.answer = null;
        showMenu(ctx, {
          line: run.askLine,
          options: [
            { label: "I'll protect you!", onPick: () => { run.answer = 'protect'; } },
            { label: 'Take cover!', onPick: () => { run.answer = 'cover'; } },
          ],
          onCancel: () => { run.answer = 'cover'; }, // clicked away: he takes cover
        });
      }
    } else if (run.phase === 'ask') {
      const answer = run.answer || (run.phaseT >= ASK_FOR ? 'cover' : null);
      if (answer) {
        closeMenu(ctx);
        ctx.log('asteroids-answer', { answer });
        if (answer === 'protect') {
          setPhase('gather'); // the game, as before
        } else {
          run.rocks = planShower(a, S);
          setPhase('cover');
        }
      }
    } else if (run.phase === 'cover') {
      // All the way down behind the taskbar while the rocks fall; back up once they've all hit.
      // Back out EMERGE_DELAY seconds after the last rock has hit the ground.
      const over = run.phaseT > SHOWER_START + SHOWER_FOR && showerOver()
        && run.phaseT >= (run.lastImpactAt ?? 0) + EMERGE_DELAY;
      if (!over) {
        moveHimToward(pet, pet.x, a.bottom + 4, 500, dt);
      } else {
        moveHimToward(pet, pet.x, a.bottom - S - 6, 600, dt);
        if (!run.said.has('phew')) {
          run.said.add('phew');
          run.emergedAt = run.phaseT;
          pet.faceOverride = null; // relieved: his normal face again (not the nervous one)
          ctx.say(LINES.phew(), 2800);
        }
      }
      applyDuckClip(ctx, a);
      updateShower(dt, a);
      if (run.emergedAt != null && run.phaseT >= run.emergedAt + EMERGE_FOR) {
        clearDuckClip(ctx);
        ctx.log('asteroids-end', { result: 'took cover' });
        finish('took cover');
        return;
      }
    } else if (run.phase === 'gather') {
      // Glide to the middle of the screen.
      const c = run.center;
      const dx = c.x - S / 2 - pet.x;
      const dy = c.y - S / 2 - pet.y;
      const d = Math.hypot(dx, dy);
      const step = 900 * dt;
      if (d <= step || d < 0.5) {
        setPhase('warn');
        ctx.say(LINES.how(), 2600);
      } else {
        pet.x += (dx / d) * step;
        pet.y += (dy / d) * step;
      }
    } else if (run.phase === 'warn') {
      run.shieldK = approach(run.shieldK, 1, dt, 6);
      if (run.phaseT >= WARN_FOR) startRound(ctx, a, 0);
    } else if (run.phase === 'defend') {
      run.shieldK = approach(run.shieldK, 1, dt, 6);
      updateRocks(ctx, dt, true, a);
      if (run.phase === 'defend' && run.phaseT >= roundLength(run.round) && roundClear()) {
        if (run.round + 1 < ROUNDS.length) { // a breather, then a harder round
          setPhase('break');
          ctx.say(LINES.round[Math.min(run.round, LINES.round.length - 1)](), 1800);
        } else {
          win(ctx);
        }
      }
    } else if (run.phase === 'break') {
      updateRocks(ctx, dt, false, a); // (bounced ones fly off)
      if (run.phaseT >= BREAK) startRound(ctx, a, run.round + 1);
    } else if (run.phase === 'won' || run.phase === 'lost') {
      updateRocks(ctx, dt, false, a); // (bounced ones fly off)
      run.shieldK = approach(run.shieldK, 0, dt, 5);
      if (run.phaseT >= (run.phase === 'won' ? WON_FOR : LOST_FOR)) {
        finish(run.phase);
        return;
      }
    }

    if (GAME_PHASES.has(run.phase) && run.phase !== 'gather') {
      updateShield(ctx, dt);
      // Stay in the middle (knocked back a bit by a hit, then settling).
      run.knock.x = approach(run.knock.x, 0, dt, 8);
      run.knock.y = approach(run.knock.y, 0, dt, 8);
      pet.x = run.center.x - S / 2 + run.knock.x;
      pet.y = run.center.y - S / 2 + run.knock.y;
    }
    if (run.hitFace > 0) {
      run.hitFace -= dt;
      if (run.phase === 'defend' || run.phase === 'break') pet.faceOverride = run.hitFace > 0 ? 'dizzy' : 'dragged';
    }
    pet.bob = 0;
    pet.rotation = 0;
    pet.squash = approach(pet.squash, 1, dt, 10);
    draw(ctx, a);
  },

  stop(ctx) {
    const { pet, petEl } = ctx;
    endIt = null;
    if (run?.phase === 'ask') closeMenu(ctx); // (interrupted while asking)
    clearDuckClip(ctx);
    hideCanvas();
    petEl.style.pointerEvents = '';
    pet.hiding = false;
    pet.noDialogue = false;
    pet.faceOverride = null;
    if (pet.mode === 'asteroids') {
      pet.mode = 'idle';
      pet.rotation = 0;
      pet.bob = 0;
      pet.squash = 1;
    }
    if (run && run.phase === 'lost') requestMood(ctx, 'dizzy', 'hit by asteroids');
    run = null;
  },
};
