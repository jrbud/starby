// PONG — a high-priority event. Starby is the ball. HORIZONTAL: the paddles stand at the left and
// right edges of the screen and he flies side to side between them.
//
//   setup   he glides to the middle of the usable screen; a paddle appears on each side:
//           LEFT = yours (follows your mouse up and down), RIGHT = the other paddle
//   ready   "pong? i'll be the ball!", then "3...", "2...", "1...", "GO!" (./games.js)
//   play    he's served toward you. He bounces off the top and bottom edges and off the
//           paddles: where he hits a paddle sets the bounce angle (classic pong), and every
//           hit speeds him up a little. He spins while flying and squashes on each hit.
//           ENDLESS: the other paddle never misses, so the rally goes on until YOU miss. Your
//           score is how many times you hit him back (score card top middle, ./scoreCard.js;
//           your best is kept in Settings → Stats).
//   end     he gets past your paddle → 'missed': he bursts out 1 starbit per HITS_PER_STARBIT of
//           your hits (up to MAX_REWARD), and cheers if it's a new high score.
//           grabbing him mid-game is a foul ('foul'); made dizzy etc. → ends quietly
//
// Started when Starby asks you to play and picks pong (./invite.js, Yes), from the "Play a game?"
// buttons (click him), the right-click menu ("Play pong"), or starby.startEvent('pong') in
// DevTools. After a game he needs the shared rest (./games.js).
//
// Owns the star via pet.mode = 'pong' (behaviors stand down for modes they don't know).
// Decisions (AI aim, scoring, ending) run on ticks; motion runs every frame.
//
// ART: each paddle is the team's light button (menuIcons/button-white-light.png) as a border-image,
// so its hand-drawn grey edge stays the same thickness at any paddle size (stood upright here). Only
// YOUR paddle gets a "YOU" label (Sour Gummy in yellow on the team's button-hover.png), just above
// it; it fades out YOU_LABEL_FOR seconds after "GO!" (the other paddle is obviously the other
// side's, so no label).
import { rand, clamp, approach, startJump, cancelJump, updateJump } from '../behaviors/motion.js';
import { chat, lineBag } from '../behaviors/chatter.js';
import { requestMood } from '../behaviors/mood.js';
import { burstStarbits } from '../behaviors/starbits.js';
import { readyToPlay, markPlayed, createReady } from './games.js';
import { createScoreCard } from './scoreCard.js';

// ---- Tuning ----
// SCREEN SIZE: the numbers below are tuned for a REF_FIELD px wide playing field (the gap between
// the two paddles on a 1920×1080 screen at 100% scaling). At the start of each game the field is
// measured and every distance-based number (paddle length, speeds, sway, aim error) is multiplied
// by fieldScale = field width / REF_FIELD. So on a huge monitor he flies faster and the paddles are
// longer, on a small one slower and shorter: he always takes the same TIME to cross, the paddles
// cover the same share of the field, and a rally feels the same on any screen.
// (Starby himself and the paddle thickness don't scale: he's the size the user picked.)
const REF_FIELD = 1772; // px
const SCALE_RANGE = [0.5, 2.5]; // fieldScale is kept within this, for very odd screens
const PADDLE_LEN = 180; // px: how tall a paddle is (on a 1080p screen; scales with fieldScale)
const PADDLE_THICK = 34; // px: how wide
const PADDLE_INSET = 40; // px from the usable area's left / right edge to each paddle
const PADDLE_FOLLOW = 25; // how snappily your paddle follows the mouse (higher = tighter)
const BALL_R = 26; // px: collision radius of the star (a bit smaller than his 64px box)
const HIT_GRACE = 0.6; // paddles count as BALL_R * this taller at each end (forgiving edges)
const SETUP_SPEED = 900; // px/s gliding to the middle
const SERVE_SPEED = 620; // px/s
const SERVE_ANGLE = [12, 30]; // degrees off horizontal
// Each paddle hit (yours and Starby's) adds a fixed SPEEDUP, so he gets faster slowly but steadily
// the whole rally (at fieldScale 1): ~940 px/s at 10 of your hits, ~1260 at 20, ~1900 at 40. There's
// NO cap on purpose, so no rally lasts forever: sooner or later he's too fast for anyone. (Paddle hits
// check whether he crossed the paddle's face this frame, so he can't skip through it at any speed.)
const SPEEDUP = 16; // px/s added per paddle hit
const MAX_BOUNCE = 55; // degrees off straight: hitting the very end of a paddle
const AI_SPEED = 900; // px/s top speed of the other paddle (at least; see AI_SPEED_PER_BALL)...
const AI_SPEED_PER_BALL = 1.3; // ...or this × his speed, so it keeps up as the rally gets faster
// The other paddle moves like a real object, not in straight lines: it's pulled toward its target
// by a springy force (it speeds up, overshoots a touch and settles), and it never sits still. It
// sways while it waits, loosely shadows him while he's heading to you, and only steadies its sway
// in the last AI_SETTLE seconds before he reaches it, so it still lines up for the hit.
const AI_SPRING = 45; // pull toward its target (higher = snappier)
const AI_DAMP = 11; // drag on its motion (lower = more overshoot / wobble)
const AI_SWAY = 70; // px it sways up and down while waiting
const AI_SHADOW = 0.55; // while he's heading to you, how far it leans toward him from the middle (0-1)
const AI_SETTLE = 0.35; // seconds before he arrives when the sway has fully steadied
const YOU_LABEL_FOR = 1.5; // seconds after "GO!" before the "YOU" label fades out
const YOU_LABEL_FADE = 0.6; // seconds the fade takes
const LABEL_ART = '../../../assets/menuIcons/button-hover.png'; // team art behind "YOU" (relative to src/renderer/pet/index.html)
const PADDLE_ART = '../../../assets/menuIcons/button-white-light.png'; // team art for the paddles (1500 × 623)
const PADDLE_ART_EDGE = 90; // px of the PNG's hand-drawn edge (border-image slice)...
const PADDLE_EDGE = 7; // ...drawn this thick on screen
const YELLOW = '#ffe8a3'; // the app's yellow (shop.css --yellow): the "YOU" text
// Endless: the other paddle never misses, so its aim error only varies WHERE on the paddle it hits
// him (the bounce angle). Kept well under half a paddle, so it still lands on the paddle.
const AI_ERROR_BASE = 12; // px of aiming error...
const AI_ERROR_PER_SPEED = 0.03; // ...plus this much per px/s of ball speed
const SPIN_PER_SPEED = 1 / 120; // rad/s of spin per px/s of speed
const HITS_PER_STARBIT = 3; // your hits per starbit he bursts out at the end...
const MAX_REWARD = 8; // ...up to this many (same as volleyball)

const LINES = {
  start: lineBag(["pong? i'll be the ball!", 'ooh, pong! bonk me across!', "boing boing! let's play pong"]),
  hit: lineBag(['boing!', 'bonk!', 'wheee!', 'whoa!', 'ping!']),
  // (Never mention "AI" in what he says: the other side is just "the other paddle".)
  missed: lineBag(['aw, you missed me!', 'whoops! got past you', 'so close! one more?']),
  missedLong: lineBag(['wow, what a rally!', "that went on forever! you're good", 'phew! great rally!']),
  newBest: (n) => [`new high score! ${n}!!`, `${n}! that's your best ever!`, `whoa, new record: ${n}!`][Math.floor(Math.random() * 3)],
  foul: lineBag(['hey! no grabbing the ball!', "you can't hold the ball! game over"]),
  dizzy: lineBag(['too dizzy to be a ball...', '@_@ game over...']),
};

// ---- State (reset every start) ----
let endGame = null;
let phase = 'setup'; // 'setup' | 'ready' | 'play'
let vx = 0;
let vy = 0;
let youY = 0; // paddle centers (y)
let aiY = 0;
let aiTargetY = 0;
let aiError = 0;
let aiV = 0; // the other paddle's velocity (px/s), for its springy motion
let hits = 0; // paddle hits this rally (both sides): what speeds him up
let score = 0; // YOUR hits: the score
const card = createScoreCard('pong');
let scored = false; // he got past YOUR paddle (set in update, acted on at the tick)
let spin = 0; // his spin angle as the ball (radians). Kept here and written to pet.rotation every
// frame, because drag.js resets pet.rotation to 0 each frame while he isn't held.
let els = null; // { you, ai, youLabel }
let fieldScale = 1; // see REF_FIELD: measured at the start of each game
let paddleLen = PADDLE_LEN; // PADDLE_LEN × fieldScale
const sc = (px) => px * fieldScale; // a tuned distance / speed, scaled to this screen
const ready = createReady();

const areaOf = (ctx) => (ctx.area ? ctx.area() : { left: 0, top: 0, right: ctx.stageWidth(), bottom: ctx.groundY() + ctx.pet.size });
const ballX = (pet) => pet.x + pet.size / 2;
const ballY = (pet) => pet.y + pet.size / 2;
const setBall = (pet, x, y) => { pet.x = x - pet.size / 2; pet.y = y - pet.size / 2; };
const youFace = (a) => a.left + PADDLE_INSET + PADDLE_THICK; // the right edge of your paddle (the side he hits)
const aiFace = (a) => a.right - PADDLE_INSET - PADDLE_THICK; // the left edge of the other paddle
const clampPaddle = (a, y) => clamp(y, a.top + paddleLen / 2, a.bottom - paddleLen / 2);
// The gap the ball crosses between the two paddle faces.
const fieldWidth = (a) => aiFace(a) - youFace(a);

// ---- Paddles (plain DOM) ----
function injectStyles() {
  if (document.getElementById('pong-styles')) return;
  const style = document.createElement('style');
  style.id = 'pong-styles';
  style.textContent = `
    /* The team's light button art, stretched to the paddle with its edge kept PADDLE_EDGE thick.
       (Its height is set per game: the paddle length scales with the screen.) */
    .pong-paddle {
      position: absolute; left: 0; top: 0; width: ${PADDLE_THICK}px; height: ${PADDLE_LEN}px;
      box-sizing: border-box; pointer-events: none; display: none; will-change: transform;
      border: ${PADDLE_EDGE}px solid transparent;
      border-image: url('${PADDLE_ART}') ${PADDLE_ART_EDGE} fill / ${PADDLE_EDGE}px stretch;
      filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.35));
    }
    /* "YOU": Sour Gummy (declared in pet.css) in the app's yellow, on the team's purple button art
       (menuIcons/button-hover.png) as a border-image, so the hand-drawn edge stays the same thickness at
       any label size (like the dialogue's buttons). Sits just above your paddle. */
    .pong-label {
      position: absolute; left: 50%; bottom: 100%; transform: translateX(-50%);
      font-family: 'Sour Gummy', 'Segoe UI', system-ui, sans-serif; font-weight: 800; font-size: 22px; line-height: 1;
      color: ${YELLOW}; white-space: nowrap; margin-bottom: 14px; letter-spacing: 1px;
      padding: 4px 10px 5px;
      border: 10px solid transparent;
      border-image: url('${LABEL_ART}') 120 fill / 10px stretch;
      filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.35)); /* big + shadowed: readable at any resolution */
      transition: opacity ${YOU_LABEL_FADE}s ease-out;
    }
  `;
  document.head.appendChild(style);
}

function buildPaddles(stage) {
  injectStyles();
  const make = () => {
    const el = document.createElement('div');
    el.className = 'pong-paddle';
    stage.appendChild(el);
    return el;
  };
  const you = make();
  const youLabel = document.createElement('div'); // only your paddle is labelled
  youLabel.className = 'pong-label';
  youLabel.textContent = 'YOU';
  you.appendChild(youLabel);
  return { you, ai: make(), youLabel };
}

// The other paddle's springy, always-moving motion (see AI_SPRING). Its target is aiTargetY (set
// in onTick) plus a slow up-and-down sway that fades out just before he reaches it.
function moveAiPaddle(ctx, a, dt) {
  const { pet } = ctx;
  const now = ctx.clock.seconds;
  const incoming = phase === 'play' && vx > 0;
  const arriveIn = incoming ? Math.max(0, (aiFace(a) - (ballX(pet) + BALL_R)) / vx) : Infinity;
  const swayK = clamp((arriveIn - AI_SETTLE) / AI_SETTLE, 0, 1); // 1 while far off, 0 for the last AI_SETTLE s
  const sway = (Math.sin(now * 1.7) + 0.4 * Math.sin(now * 3.1 + 1)) * sc(AI_SWAY) * swayK;
  const target = clampPaddle(a, aiTargetY + sway);
  const maxV = Math.max(sc(AI_SPEED), Math.hypot(vx, vy) * AI_SPEED_PER_BALL);
  aiV = clamp(aiV + ((target - aiY) * AI_SPRING - aiV * AI_DAMP) * dt, -maxV, maxV);
  const next = clampPaddle(a, aiY + aiV * dt);
  if (next !== aiY + aiV * dt) aiV = 0; // stopped by the screen edge
  aiY = next;
}

function drawPaddles(ctx) {
  const a = areaOf(ctx);
  els.you.style.transform = `translate(${Math.round(a.left + PADDLE_INSET)}px, ${Math.round(youY - paddleLen / 2)}px)`;
  els.ai.style.transform = `translate(${Math.round(aiFace(a))}px, ${Math.round(aiY - paddleLen / 2)}px)`;
}

function showPaddles(show) {
  if (!els) return;
  els.you.style.display = show ? 'block' : 'none';
  els.ai.style.display = show ? 'block' : 'none';
}

// ---- Ball ----
function serve(ctx) {
  const a = (rand(...SERVE_ANGLE) * Math.PI) / 180 * (Math.random() < 0.5 ? 1 : -1);
  vx = -Math.cos(a) * sc(SERVE_SPEED); // toward you (left) first
  vy = Math.sin(a) * sc(SERVE_SPEED);
  hits = 0;
  score = 0;
  aiError = 0;
  ctx.log('pong-serve', {});
}

// He hit a paddle at `y`: bounce away, angled by where on the paddle he hit, a bit faster.
function bounceOff(ctx, side, y, paddleY) {
  const { pet } = ctx;
  const speed = Math.hypot(vx, vy) + sc(SPEEDUP);
  const rel = clamp((y - paddleY) / (paddleLen / 2 + sc(BALL_R * HIT_GRACE)), -1, 1);
  const angle = (rel * MAX_BOUNCE * Math.PI) / 180;
  const dir = side === 'you' ? 1 : -1; // off your paddle he goes right; off theirs, left
  vx = Math.cos(angle) * speed * dir;
  vy = Math.sin(angle) * speed;
  hits++;
  pet.squash = 0.72; // squish on impact (eased back each frame)
  if (side === 'you') {
    score++;
    card.set(score);
    aiError = rand(-1, 1) * (sc(AI_ERROR_BASE) + speed * AI_ERROR_PER_SPEED); // a little wobble in its aim (it still always gets there, see update)
  }
  ctx.log('pong-hit', { side: side === 'you' ? 'left' : 'right', speed: Math.round(speed) });
  if (hits % 3 === 1) chat(ctx, LINES.hit(), 700, { gap: 1.5 });
}

// Where the ball will cross x = targetX on its way RIGHT, following bounces off the top/bottom edges.
function predictY(a, bx, by, targetX) {
  if (vx <= 0) return null;
  const t = (targetX - bx) / vx;
  const lo = a.top + BALL_R;
  const hi = a.bottom - BALL_R;
  const span = hi - lo;
  if (span <= 0) return by;
  let y = by + vy * t - lo; // fold the straight path back into [lo, hi]
  const period = span * 2;
  y = ((y % period) + period) % period;
  return lo + (y > span ? period - y : y);
}

function finish(result) {
  const end = endGame;
  endGame = null;
  end?.(result);
}

export default {
  name: 'pong',
  category: 'games',
  priority: 10,

  canStart(ctx, reason) {
    const { pet } = ctx;
    if (pet.mode === 'drag' || pet.mode === 'toss') return false; // being held / thrown
    return readyToPlay(ctx, reason); // right after a game: "i'm tired"
  },

  start(ctx, end) {
    const { pet } = ctx;
    endGame = end;
    phase = 'setup';
    vx = 0;
    vy = 0;
    scored = false;
    spin = 0;
    const a = areaOf(ctx);
    // Size the game to this screen (see REF_FIELD).
    // (Measured between where his edges touch each paddle: the distance he actually flies.)
    fieldScale = clamp((fieldWidth(a) - 2 * BALL_R) / (REF_FIELD - 2 * BALL_R), ...SCALE_RANGE);
    paddleLen = PADDLE_LEN * fieldScale;
    youY = clampPaddle(a, (a.top + a.bottom) / 2);
    aiY = youY;
    aiTargetY = aiY;
    aiV = 0;
    els = els || buildPaddles(ctx.stage);
    els.you.style.height = els.ai.style.height = `${paddleLen}px`;
    els.youLabel.style.opacity = '1'; // shown again for each new game
    drawPaddles(ctx);
    showPaddles(true);
    score = 0;
    card.start(ctx);
    pet.mode = 'pong'; // behaviors stand down
    cancelJump();
    requestMood(ctx, 'playful', 'pong');
  },

  onTick(ctx) {
    const { pet } = ctx;

    // Something else took over.
    if (pet.mode !== 'pong') {
      if (pet.mode === 'drag' && phase === 'play') {
        ctx.say(LINES.foul(), 2200);
        finish('foul');
      } else {
        finish(`interrupted:${pet.mode}`);
      }
      return;
    }
    if (pet.mood !== 'playful' && pet.mood !== 'happy') {
      if (pet.mood === 'dizzy') ctx.say(LINES.dizzy(), 2000);
      finish(`mood:${pet.mood}`);
      return;
    }

    const a = areaOf(ctx);

    // ---- setup: glide to the middle ----
    if (phase === 'setup') {
      const cx = (a.left + a.right) / 2;
      const cy = (a.top + a.bottom) / 2;
      if (Math.hypot(ballX(pet) - cx, ballY(pet) - cy) < 4) {
        phase = 'ready';
        ready.start();
        startJump({ height: rand(14, 20), air: 0.3 });
        ctx.say(LINES.start(), ready.pause * 1000);
        ctx.log('pong-ready', {});
      }
      return;
    }

    // ---- ready: "3... 2... 1... GO!" ----
    if (phase === 'ready') {
      if (ready.tick(ctx)) {
        phase = 'play';
        serve(ctx);
        // You know which paddle is yours by now: fade the "YOU" label out.
        const label = els.youLabel;
        ctx.after(YOU_LABEL_FOR, () => { label.style.opacity = '0'; }, 'pong: hide YOU label');
      }
      return;
    }

    // ---- play ----
    if (scored) {
      // He got past you: the rally's over (the other paddle never misses).
      const line = card.isNewBest() ? LINES.newBest(score) : score >= 10 ? LINES.missedLong() : LINES.missed();
      ctx.say(line, 2600);
      const reward = Math.min(MAX_REWARD, Math.floor(score / HITS_PER_STARBIT));
      if (reward > 0) burstStarbits(ctx, reward);
      ctx.log('pong-over', { score, reward });
      finish('missed');
      return;
    }

    // The other paddle: aim at where he'll arrive (plus a little wobble), or, while he's heading to
    // you, lean loosely toward him from the middle (it sways on top of this; see update).
    const predicted = predictY(a, ballX(pet), ballY(pet), aiFace(a) - BALL_R);
    const mid = (a.top + a.bottom) / 2;
    aiTargetY = predicted !== null ? predicted + aiError : mid + (ballY(pet) - mid) * AI_SHADOW;
  },

  update(ctx, dt) {
    const { pet, cursor } = ctx;
    if (pet.mode !== 'pong' || !els) return;
    const a = areaOf(ctx);

    // Paddles: yours follows the mouse up/down; the other chases its target, springy.
    if (cursor.y > -1000) youY = clampPaddle(a, approach(youY, cursor.y, dt, PADDLE_FOLLOW));
    moveAiPaddle(ctx, a, dt);
    drawPaddles(ctx);

    updateJump(pet, dt);
    pet.squash = approach(pet.squash, 1, dt, 10);

    if (phase === 'setup') {
      const cx = (a.left + a.right) / 2;
      const cy = (a.top + a.bottom) / 2;
      const dx = cx - ballX(pet);
      const dy = cy - ballY(pet);
      const d = Math.hypot(dx, dy);
      const s = Math.min(d, sc(SETUP_SPEED) * dt);
      if (d > 0.5) setBall(pet, ballX(pet) + (dx / d) * s, ballY(pet) + (dy / d) * s);
      if (Math.abs(dx) > 1) pet.facing = dx > 0 ? 1 : -1;
      return;
    }
    if (phase !== 'play' || scored) return;

    // ---- Ball physics ----
    const px = ballX(pet);
    const py = ballY(pet);
    let bx = px + vx * dt;
    let by = py + vy * dt;

    // Top / bottom edges of the usable area.
    if (by - BALL_R < a.top) { by = a.top + BALL_R; vy = Math.abs(vy); }
    if (by + BALL_R > a.bottom) { by = a.bottom - BALL_R; vy = -Math.abs(vy); }

    // Paddles: check whether he crossed a paddle's face this frame (no tunnelling at speed).
    const reach = paddleLen / 2 + sc(BALL_R * HIT_GRACE); // (the forgiving edge scales with the paddle)
    const yf = youFace(a);
    if (vx < 0 && px - BALL_R >= yf && bx - BALL_R <= yf) {
      const t = (px - BALL_R - yf) / ((px - bx) || 1);
      const yAt = py + (by - py) * t;
      if (Math.abs(yAt - youY) <= reach) {
        bx = yf + BALL_R;
        bounceOff(ctx, 'you', yAt, youY);
      }
    }
    const af = aiFace(a);
    if (vx > 0 && px + BALL_R <= af && bx + BALL_R >= af) {
      const t = (af - (px + BALL_R)) / ((bx - px) || 1);
      const yAt = py + (by - py) * t;
      // ENDLESS: the other paddle never misses. If its capped speed left it short, it lunges the
      // last bit (snaps to just reach him) so he always bounces back to you.
      if (Math.abs(yAt - aiY) > reach) aiY = clampPaddle(a, yAt + Math.sign(aiY - yAt) * paddleLen * 0.3);
      bx = af - BALL_R;
      bounceOff(ctx, 'ai', yAt, aiY);
    }

    // Past YOUR paddle? He bonks into the left edge of the screen: you missed, the rally's over.
    if (bx - BALL_R <= a.left) { bx = a.left + BALL_R; scored = true; }
    // (Never past the other paddle, but just in case: bounce back off the right edge.)
    if (bx + BALL_R >= a.right) { bx = a.right - BALL_R; vx = -Math.abs(vx); }
    if (scored) {
      vx = 0;
      vy = 0;
      pet.squash = 0.7;
      ctx.log('pong-point', { to: 'ai', hits });
    }

    setBall(pet, bx, by);
    if (Math.abs(vx) > 1) pet.facing = vx >= 0 ? 1 : -1;
    spin += (Math.hypot(vx, vy) / fieldScale) * SPIN_PER_SPEED * dt * (vx >= 0 ? 1 : -1); // spinning ball
    pet.rotation = spin;
    pet.bob = 0;
  },

  stop(ctx) {
    const { pet } = ctx;
    endGame = null;
    showPaddles(false);
    if (pet.mode === 'pong') pet.mode = 'idle'; // hand him back (grabbed → stays 'drag')
    const played = phase === 'play'; // got past "GO!"
    if (played) markPlayed(ctx); // shared rest between games (./games.js)
    card.end(ctx, played); // saves the score → high score; the card slides away a moment later
    if (pet.mood === 'happy' || pet.mood === 'playful') requestMood(ctx, 'playful', 'pong over');
  },
};
