// STARBY RUNNER — an endless high-score game. Starby runs along the bottom of the screen (on the
// taskbar), facing right, and asteroids fly in from the right side. CLICK (anywhere) to jump over them.
//
//   setup   he glides down to his running spot (bottom left of the usable screen)
//   ready   "runner time! click to jump!", then "3...", "2...", "1...", "GO!" (./games.js)
//   play    asteroids come in from the right edge, faster and closer together the longer you last:
//             rollers   roll along the ground: jump over them
//             low       fly in at his height: jump over them too
//             high      fly over his head: DON'T jump into them (from SCORE_HIGH on)
//             pairs     two rollers close together: one long jump (or a double jump), from SCORE_PAIRS on
//           Click to jump; click again in the air for ONE double jump. His speed grows the whole run
//           with no cap, so no run lasts forever. Your score = asteroids that got past him (score card
//           top middle, ./scoreCard.js; your best is kept in Settings → Stats).
//   end     an asteroid hits him → 'hit': impact, a dizzy face, and 1 starbit per SCORE_PER_STARBIT
//           (up to MAX_REWARD); cheers if it's a new high score. Right-click → 'quit' (no reward).
//
// INPUT: while the game runs, click-through is pinned OFF (ctx.setPinned(true, 'runner'), see
// ../clickThrough.js) so a click ANYWHERE on screen reaches this window and makes him jump. That also
// means you can't click other apps until the run ends (the pin is always dropped in stop()). His own
// pointer events are off (no grabbing him mid-run) and pet.hiding / pet.noDialogue keep starbit drops,
// the mood label and the right-click dialogue away.
//
// SIZES are in star-sizes (pet.size), so the game plays the same at any Starby size; the asteroids'
// speed is set by how long they take to cross the screen (CROSS_START), so it plays the same on any
// monitor too.
//
// ART (the team's, nothing drawn by code): Starby's own 'right' frame (pet.faceOverride = 'right', his
// running-right face) and the asteroid is assets/accessories/buddies-3.png (the rock buddy, same as
// ./asteroids.js; its empty canvas is trimmed at load). Effects: dust (his steps / landing) and impact
// (the hit), ../effects.js. Missing rock art: a console warning, and it never starts.
//
// Started from the right-click dialogue (Games → Action games), his invites, or
// starby.startEvent('runner') in DevTools. After a game he needs the shared rest (./games.js).
import { rand, clamp, approach, cancelJump } from '../behaviors/motion.js';
import { lineBag } from '../behaviors/chatter.js';
import { requestMood } from '../behaviors/mood.js';
import { burstStarbits } from '../behaviors/starbits.js';
import { createEffects } from '../effects.js';
import { readyToPlay, markPlayed, createReady } from './games.js';
import { createScoreCard } from './scoreCard.js';
import { sfx } from '../../shared/sfx.js';

// ---- Tuning (distances in star-sizes S, times in seconds) ----
const ROCK_ART = '../../../assets/accessories/buddies-3.png'; // relative to src/renderer/pet/index.html
const RUN_AT = 0.15; // his spot: this share of the screen width from the left (at least 2 S)
const SETUP_SPEED = 900; // px/s gliding to his spot
const GRAVITY = 38; // S/s²
const JUMP_V = 12.5; // S/s up: a jump peaks ~2 S high and lasts ~0.66 s
const DOUBLE_V = 10.5; // S/s up for the one double jump in the air
// SPEED is set by TIME, not distance: how long an asteroid takes to fly from the right edge to him.
// That's the time you get to react, so it's the same on a small laptop and a huge monitor (a wider
// screen just means the rocks fly faster in px/s). It shrinks the whole run with NO floor:
// CROSS_START s at first, half that after CROSS_RAMP s, a third after 2 × CROSS_RAMP... so sooner or
// later they come too fast for anyone and no run lasts forever.
const CROSS_START = 2.6; // seconds from the right edge to him, at the start
const CROSS_RAMP = 60; // seconds
const GAP = [1.15, 1.9]; // seconds between asteroids at the start...
const GAP_SHRINK = 150; // ...shrinking toward GAP_FLOOR × GAP over this many seconds
const GAP_FLOOR = 0.5;
const GAP_MIN = 0.62; // never closer than this (except the two rocks of a pair)
const PAIR_GAP = 0.28; // seconds between the two rollers of a pair
const SCORE_LOW = 4; // from this score: low flyers
const SCORE_HIGH = 9; // ...high flyers (don't jump!)
const SCORE_PAIRS = 15; // ...pairs of rollers
const ROLLER_SIZE = [0.55, 1.0]; // S across
const FLYER_SIZE = [0.5, 0.7];
const LOW_AT = 0.75; // S: center height of a low flyer above the ground
const HIGH_AT = [1.55, 1.85]; // S: center height of a high flyer (over his head while he runs)
const ROCK_HIT = 0.4; // collision radius, × the rock's size (the drawn rock is a bit lumpy)
const BODY_W = 0.3; // his hitbox: half-width and half-height in S (a bit smaller than he looks: fair)
const BODY_H = 0.36;
const STEP_EVERY = 0.3; // seconds between little dust puffs at his feet while he runs
const RUN_BOB = 0.06; // S: the little hop of his running steps
const HIT_FOR = 2.2; // seconds from the hit to the end
const SCORE_PER_STARBIT = 4; // asteroids per starbit at the end...
const MAX_REWARD = 8; // ...up to this many (same as pong / volleyball)

const LINES = {
  start: lineBag(['runner time! click to jump!', "asteroids incoming! click and i'll jump!", "let's run! click anywhere to jump!"]),
  hit: lineBag(['oof! space rock!', 'ow! got me...', '@_@ bonk...']),
  hitLong: lineBag(['phew! what a run!', 'wow, i ran so far!', "that was a long run! you're good"]),
  newBest: (n) => [`new high score! ${n}!!`, `${n}! that's your best ever!`, `whoa, new record: ${n}!`][Math.floor(Math.random() * 3)],
  quit: lineBag(['aw, stopping already?', 'ok! good run!']),
  dizzy: lineBag(['too dizzy to run...', '@_@ game over...']),
};

// ---- Art ----
const art = { state: 'idle', rock: null, aspect: 1 };

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });
}

// The rock sits on a big canvas with lots of empty space: cut out just the drawn part (found on a
// small copy, so it's quick) and shrink it to `maxSide` px on its longest side. (Same as asteroids.js.)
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
  const sw = (x1 - x0 + 1) / k;
  const sh = (y1 - y0 + 1) / k;
  const s = Math.min(1, maxSide / Math.max(sw, sh));
  const bmp = await createImageBitmap(img, x0 / k, y0 / k, sw, sh, {
    resizeWidth: Math.max(1, Math.round(sw * s)), resizeHeight: Math.max(1, Math.round(sh * s)), resizeQuality: 'high',
  });
  return { bmp, aspect: sw / sh };
}

function loadArt() {
  if (art.state !== 'idle') return;
  art.state = 'loading';
  trimmed(ROCK_ART, 256)
    .then((rock) => { art.rock = rock.bmp; art.aspect = rock.aspect; art.state = 'ready'; })
    .catch((err) => { art.state = 'missing'; console.warn(`[runner] missing art (${err.message}): see runner.js`); });
}

// ---- State (reset every start) ----
let endGame = null;
let phase = 'setup'; // 'setup' | 'ready' | 'play' | 'hit'
let runT = 0; // seconds into the run (drives the speed and the gaps)
let height = 0; // S: how high he is off the ground
let vUp = 0; // S/s
let doubleLeft = true; // the double jump is still available
let rocks = []; // { kind, x (px, center), h (S above ground, center), size (S), angle, wobble, passed }
let nextRockIn = 0;
let score = 0;
let stepIn = 0;
let hitAt = 0;
let jumpQueued = false;
let quitQueued = false;
let canvas = null;
let fx = null;
let listening = false;
const card = createScoreCard('runner');
const ready = createReady();

const areaOf = (ctx) => (ctx.area ? ctx.area() : { left: 0, top: 0, right: ctx.stageWidth(), bottom: ctx.groundY() + ctx.pet.size });
const runX = (ctx, a) => a.left + Math.max(2 * ctx.pet.size, (a.right - a.left) * RUN_AT); // his center x
const crossTime = () => CROSS_START / (1 + runT / CROSS_RAMP);
const speedPx = (ctx, a) => (a.right + ctx.pet.size - runX(ctx, a)) / crossTime(); // px/s the rocks fly at now

// ---- Input: a click anywhere jumps (click-through is pinned off while the game runs) ----
function onMouseDown(e) {
  if (!endGame) return;
  if (e.button === 2) { quitQueued = true; return; }
  if (e.button === 0) jumpQueued = true;
}
function onContextMenu(e) { if (endGame) e.preventDefault(); }

function listen(on) {
  if (on === listening) return;
  listening = on;
  const m = on ? 'addEventListener' : 'removeEventListener';
  window[m]('mousedown', onMouseDown, true);
  window[m]('contextmenu', onContextMenu, true);
}

function jump(ctx) {
  if (height <= 0.001) {
    vUp = JUMP_V;
    doubleLeft = true;
  } else if (doubleLeft) {
    vUp = DOUBLE_V;
    doubleLeft = false;
  } else {
    return;
  }
  ctx.pet.squash = 1.2; // stretch up on take-off
  ctx.log('runner-jump', {});
}

// ---- Asteroids ----
function spawn(ctx, a) {
  const S = ctx.pet.size;
  const roll = Math.random();
  const x = a.right + S; // just off the right edge
  const add = (kind, h, size, dx = 0) => rocks.push({ kind, x: x + dx, h, size, angle: rand(0, Math.PI * 2), wobble: rand(0, 6), passed: false });
  const roller = (dx = 0) => { const size = rand(...ROLLER_SIZE); add('roller', size / 2, size, dx); };
  if (score >= SCORE_PAIRS && roll < 0.18) {
    roller();
    roller(PAIR_GAP * speedPx(ctx, a));
  } else if (score >= SCORE_HIGH && roll < 0.38) {
    add('high', rand(...HIGH_AT), rand(...FLYER_SIZE));
  } else if (score >= SCORE_LOW && roll < 0.6) {
    add('low', LOW_AT, rand(...FLYER_SIZE));
  } else {
    roller();
  }
  const shrink = 1 - (1 - GAP_FLOOR) * Math.min(1, runT / GAP_SHRINK);
  nextRockIn = Math.max(GAP_MIN, rand(...GAP) * shrink);
}

// Does this rock touch him? (his hitbox vs the rock's circle, both in S, relative to his center)
function touches(ctx, rock, cx) {
  const S = ctx.pet.size;
  const dx = (rock.x - cx) / S;
  const dy = rock.h - (height + 0.5); // his center is half a star above his feet
  const r = rock.size * ROCK_HIT;
  const nx = clamp(dx, -BODY_W, BODY_W);
  const ny = clamp(dy, -BODY_H, BODY_H);
  return (dx - nx) ** 2 + (dy - ny) ** 2 < r * r;
}

// ---- Drawing ----
function ensureCanvas(ctx) {
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'runner';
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
  return dpr;
}

function draw(ctx, a) {
  const dpr = ensureCanvas(ctx);
  const g = canvas.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  if (!art.rock) return;
  const S = ctx.pet.size;
  for (const r of rocks) {
    const px = r.size * S;
    const w = art.aspect >= 1 ? px : px * art.aspect;
    const h = art.aspect >= 1 ? px / art.aspect : px;
    g.setTransform(dpr, 0, 0, dpr, r.x * dpr, (a.bottom - r.h * S) * dpr);
    g.rotate(r.angle);
    g.drawImage(art.rock, -w / 2, -h / 2, w, h);
  }
}

function finish(result) {
  const end = endGame;
  endGame = null;
  end?.(result);
}

function gameOver(ctx, how) {
  const line = card.isNewBest() ? LINES.newBest(score) : how === 'quit' ? LINES.quit() : score >= 25 ? LINES.hitLong() : LINES.hit();
  ctx.say(line, 2600);
  const reward = how === 'quit' ? 0 : Math.min(MAX_REWARD, Math.floor(score / SCORE_PER_STARBIT));
  if (reward > 0) burstStarbits(ctx, reward);
  ctx.log('runner-over', { score, reward, how });
  finish(how);
}

export default {
  name: 'runner',
  category: 'games',
  priority: 10,

  init() {
    loadArt(); // load early, so it's ready the first time you pick it
  },

  canStart(ctx, reason) {
    const { pet } = ctx;
    loadArt();
    if (art.state !== 'ready') {
      if (reason === 'devtools') console.warn(`[runner] art not ready (${art.state})`);
      return false;
    }
    if (pet.mode === 'drag' || pet.mode === 'toss' || pet.mode === 'sling') return false;
    return readyToPlay(ctx, reason); // right after a game: "i'm tired"
  },

  watchFrame(ctx, dt) {
    fx?.update(dt); // effects finish playing even after the game ends
  },

  start(ctx, end) {
    const { pet } = ctx;
    endGame = end;
    phase = 'setup';
    runT = 0;
    height = 0;
    vUp = 0;
    doubleLeft = true;
    rocks = [];
    nextRockIn = 0;
    score = 0;
    stepIn = 0;
    jumpQueued = false;
    quitQueued = false;
    if (!fx) {
      fx = createEffects({ stage: ctx.stage, petEl: ctx.petEl });
      fx.preload(['dust', 'impact']);
    }
    card.start(ctx);
    pet.mode = 'runner'; // behaviors stand down
    pet.hiding = true; // no starbit drops / mood label mid-run
    pet.noDialogue = true; // right-click quits instead
    pet.faceOverride = 'right'; // his running-right frame, the whole game
    ctx.petEl.style.pointerEvents = 'none'; // can't be grabbed mid-run
    cancelJump();
    requestMood(ctx, 'playful', 'runner');
  },

  onTick(ctx) {
    const { pet } = ctx;
    if (pet.mode !== 'runner') { finish(`interrupted:${pet.mode}`); return; }
    if (phase !== 'hit' && pet.mood !== 'playful' && pet.mood !== 'happy') {
      if (pet.mood === 'dizzy') ctx.say(LINES.dizzy(), 2000);
      finish(`mood:${pet.mood}`);
      return;
    }
    if (quitQueued && phase !== 'hit') { quitQueued = false; gameOver(ctx, 'quit'); return; }

    const a = areaOf(ctx);
    if (phase === 'setup') {
      const tx = runX(ctx, a) - pet.size / 2;
      const ty = a.bottom - pet.size;
      if (Math.hypot(pet.x - tx, pet.y - ty) < 3) {
        phase = 'ready';
        ready.start();
        ctx.setPinned?.(true, 'runner'); // clicks anywhere reach us from here on
        listen(true);
        ctx.say(LINES.start(), ready.pause * 1000);
        ctx.log('runner-ready', {});
      }
      return;
    }
    if (phase === 'ready') {
      if (ready.tick(ctx)) {
        phase = 'play';
        jumpQueued = false; // clicks during the countdown don't count
        ctx.log('runner-go', {});
      }
      return;
    }
    if (phase === 'hit' && ctx.clock.seconds - hitAt >= HIT_FOR) gameOver(ctx, 'hit');
  },

  update(ctx, dt) {
    const { pet } = ctx;
    if (pet.mode !== 'runner') return;
    const a = areaOf(ctx);
    const S = pet.size;
    const cx = runX(ctx, a);
    pet.squash = approach(pet.squash, 1, dt, 10);
    pet.bob = 0;
    pet.rotation = 0;

    if (phase === 'setup') {
      const tx = cx - S / 2;
      const ty = a.bottom - S;
      const dx = tx - pet.x;
      const dy = ty - pet.y;
      const d = Math.hypot(dx, dy);
      const s = Math.min(d, SETUP_SPEED * dt);
      if (d > 0.5) { pet.x += (dx / d) * s; pet.y += (dy / d) * s; }
      draw(ctx, a);
      return;
    }

    if (phase === 'play') {
      runT += dt;
      if (jumpQueued) { jumpQueued = false; jump(ctx); }
      const v = speedPx(ctx, a);
      // Small steps so a fast rock can't skip past him in one frame.
      const steps = Math.max(1, Math.ceil((v * dt) / (0.4 * S)));
      const h = dt / steps;
      for (let i = 0; i < steps && phase === 'play'; i++) {
        // Him: gravity
        if (height > 0 || vUp > 0) {
          vUp -= GRAVITY * h;
          height += vUp * h;
          if (height <= 0) {
            height = 0;
            vUp = 0;
            pet.squash = 0.8; // land
            fx?.play('dust', { x: cx - S * 0.1, y: a.bottom - S * 0.15, size: S * 0.8, life: 0.4, every: 0.1, drift: { x: -S * 0.3, y: 0 }, grow: 0.2 });
          }
        }
        // The rocks
        for (const r of rocks) {
          r.x -= v * h;
          if (r.kind === 'roller') r.angle -= (v * h) / ((r.size * S) / 2); // rolls along the ground
          else r.angle -= h * 2.5; // flyers tumble slowly
          if (!r.passed && touches(ctx, r, cx)) {
            phase = 'hit';
            hitAt = ctx.clock.seconds;
            pet.faceOverride = 'dizzy';
            pet.squash = 0.7;
            vUp = 4; // knocked up a little
            sfx.play('game-hit');
            const hx = cx + S * 0.35;
            const hy = a.bottom - (height + 0.5) * S;
            fx?.play('impact', { x: hx, y: hy, size: S * 1.3, life: 0.35, every: 0.06, front: true });
            ctx.log('runner-hit', { score, kind: r.kind });
            break;
          }
          if (!r.passed && r.x + r.size * S * ROCK_HIT < cx - BODY_W * S) {
            r.passed = true;
            score++;
            card.set(score);
          }
        }
      }
      rocks = rocks.filter((r) => r.x > a.left - 2 * S);
      nextRockIn -= dt;
      if (phase === 'play' && nextRockIn <= 0) spawn(ctx, a);
      // Running steps: a little hop and a puff of dust now and then.
      if (phase === 'play' && height === 0) {
        stepIn -= dt;
        if (stepIn <= 0) {
          stepIn = STEP_EVERY;
          fx?.play('dust', { x: cx - S * 0.35, y: a.bottom - S * 0.12, size: S * 0.5, life: 0.35, every: 0.1, drift: { x: -S * 0.5, y: -S * 0.05 }, grow: 0.15 });
        }
      }
    } else if (phase === 'hit') {
      // Knocked back and down after the hit; the rocks stop where they are.
      vUp -= GRAVITY * dt;
      height = Math.max(0, height + vUp * dt);
      if (height === 0) vUp = 0;
    }

    const runHop = phase === 'play' && height === 0 ? Math.abs(Math.sin(runT * Math.PI / STEP_EVERY)) * RUN_BOB : 0;
    pet.x = cx - S / 2;
    pet.y = a.bottom - S - (height + runHop) * S;
    draw(ctx, a);
  },

  stop(ctx) {
    const { pet } = ctx;
    endGame = null;
    listen(false);
    ctx.setPinned?.(false, 'runner'); // ALWAYS give the clicks back to the desktop
    const played = phase === 'play' || phase === 'hit'; // got past "GO!"
    rocks = [];
    if (canvas) { canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height); canvas.remove(); }
    ctx.petEl.style.pointerEvents = '';
    pet.hiding = false;
    pet.noDialogue = false;
    pet.faceOverride = null;
    if (pet.mode === 'runner') pet.mode = 'idle';
    pet.y = Math.min(pet.y, areaOf(ctx).bottom - pet.size);
    if (played) markPlayed(ctx); // shared rest between games (./games.js)
    card.end(ctx, played); // saves the score → high score; the card slides away a moment later
    if (pet.mood === 'happy' || pet.mood === 'playful') requestMood(ctx, 'playful', 'runner over');
  },
};
