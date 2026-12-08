// VOLLEYBALL — a game on the taskbar: you and Starby keep a beach ball in the air.
//
//   setup   he goes down to the taskbar and stays on the half of the screen he's already on
//           (his "court"); YOUR court is the other half. The ball appears on his head (with a sparkle).
//   ready   "volleyball! you take that side", then "3...", "2...", "1...", "GO!" (./games.js)
//   play    he serves: a hop and the ball arcs over to your half. Touch it with your mouse before
//           it lands (no click: just have the cursor there) and it pops back over to him on its
//           own (auto-aimed, you only have to reach it). He shuffles a little to where it's coming
//           down and ALWAYS hits it back with a tiny jump. Every one of your hits makes the next
//           arcs faster. His shots vary (SHOT_KINDS): high lobs, low drives and normal ones, coming
//           down all over your half, so you have to keep moving.
//   end     ONLY YOU CAN MISS: the ball lands on your side → 'missed'. He bursts out 1 starbit per
//           HITS_PER_STARBIT of your hits (up to MAX_REWARD). Grabbing him mid-game is a foul
//           ('foul'); made dizzy etc. → ends quietly. However it ends, the ball bursts in dust +
//           sparkles (it never just vanishes).
//
// Started when he asks you to play (./invite.js, Yes), from his menu (Wanna play a game? → Action
// games → Volleyball), or starby.startEvent('volleyball') in DevTools. Shared rest after (./games.js).
//
// Owns the star via pet.mode = 'volley' (behaviors stand down for modes they don't know). The ball
// flies along fixed arcs (a parabola from where it was hit to where it's headed, see arc()), so his
// hits always connect; everything that has to line up with a frame (hits, landing) runs in update.
//
// ART: the ball is the team's beach ball (assets/events/beachball.png); its pop-in / burst are the
// team's starcloud + dust effects (assets/effects/). Nothing else is drawn: the middle of the screen
// is the net, and he says which side is yours.
import { rand, clamp, approach, startJump, cancelJump, updateJump, isJumping, speechSafeX } from '../behaviors/motion.js';
import { chat, lineBag } from '../behaviors/chatter.js';
import { requestMood } from '../behaviors/mood.js';
import { burstStarbits } from '../behaviors/starbits.js';
import { readyToPlay, markPlayed, createReady } from './games.js';
import { createEffects } from '../effects.js';
import { createScoreCard } from './scoreCard.js';
import { sfx } from '../../shared/sfx.js';

// ---- Tuning ----
const BALL_ART = '../../../assets/events/beachball.png'; // team art; relative to src/renderer/pet/index.html
const BALL_ART_SIZE = 2048; // the PNG is 2048 × 2048...
const BALL_ART_CENTER = [1024, 829]; // ...with the ball's middle here (PNG px, measured)...
const BALL_ART_R = 495; // ...and this radius (it's hand drawn: 483 wide, 511 tall)
const BALL_SIZE = 0.5; // ball diameter, as a share of his size...
const BALL_MIN = 34; // ...but at least this many px
const CURSOR_REACH = 14; // px past the ball's edge that still counts as touching it (forgiving)
const SETUP_SPEED = 700; // px/s getting down to his spot on the taskbar
const COURT_IN = 0.22; // his spot stays at least this share of his half away from the screen edge...
const COURT_NET = 0.3; // ...and this share away from the middle (the net)
const SHUFFLE = 0.18; // he moves at most this share of his half (each way) to meet the ball
const SHUFFLE_MAX = 130; // ...and never more than this many px
const HOP = 0.11; // his hitting jump: this share of his size high ("a tiny bit")...
const HOP_AIR = 0.26; // ...and seconds in the air
const HOP_LEAD = 0.08 + HOP_AIR / 2; // crouch + half the air: the ball arrives at the top of his hop
// Arcs get FASTER: horizontal speed starts at SPEED and gains SPEEDUP per hit of yours, up to MAX_SPEED.
const SPEED = 520; // px/s
const SPEEDUP = 1.05;
const MAX_SPEED = 1200; // px/s
const MIN_FLIGHT = 0.7; // seconds: short hops across still take this long
// FLOATY: the ball never falls faster than this "gravity" (px/s²). A high arc takes longer instead
// of plunging, so it hangs in the air like a beach ball. (Its gravity is 8h/T², see along().)
const MAX_GRAVITY = 1800;
// ...and FLATTER: how high each arc goes above its ends (px), shrinking per hit, never below MIN_ARC.
const ARC = 300;
const ARC_SHRINK = 9;
const MIN_ARC = 110;
const LAND_AREA = [0.06, 0.94]; // where on your half his hits come down (share from your edge to the net)...
const LAND_APART = 0.3; // ...at least this share of your half away from where the last one came down
// His shots to you come in kinds, so you can't just park the cursor: [kind, weight]. A lob goes way
// up (LOB_HIGH of the room above) and floats down slower; a drive is low and flat and a bit quicker;
// a normal one is in between. He rarely does the same kind twice in a row.
const SHOT_KINDS = [['lob', 3], ['normal', 4], ['drive', 3]];
const LOB_HIGH = [0.55, 0.9]; // share of the room between his hit and the top of the screen
const LOB_TIME = 1.35; // lobs take this much longer in the air
const DRIVE_HIGH = [25, 70]; // px above the line from his hit to the ground
const DRIVE_TIME = 0.85;
// Every shot of his leaves at least this steeply upward (sendToYou), so none come in flat.
const MIN_LAUNCH_DEG = 45;
const MIN_LAUNCH_SLOPE = Math.tan((MIN_LAUNCH_DEG * Math.PI) / 180); // rise per px across (1 at 45°)
const ROLL_FOR = 1.3; // seconds the missed ball bounces and rolls before the game ends
const HITS_PER_STARBIT = 3; // your hits per starbit he bursts out at the end...
const MAX_REWARD = 8; // ...up to this many
const CHEER_EVERY = 5; // he cheers the rally every this many of your hits

const LINES = {
  start: lineBag(["volleyball! you take that side", "beach ball time! that side's yours", "volleyball! keep it up over there"]),
  hit: lineBag(['nice!', 'boop!', 'got it!', 'hup!', 'ooh good one']),
  cheer: lineBag(['what a rally!', "we're on fire!", "it's getting fast!", 'keep it going!']),
  missedServe: lineBag(['aw, you missed my serve!', 'whoops! it got past you', 'too quick? one more!']),
  missed: lineBag(['whoops! it landed on your side', 'aw, so close!', 'it got you! good game']),
  missedLong: lineBag(['wow, what a rally! good game', "that was so long! you're good at this", 'phew! great rally!']),
  newBest: (n) => [`new high score! ${n}!!`, `${n}! that's your best ever!`, `whoa, new record: ${n}!`][Math.floor(Math.random() * 3)],
  foul: lineBag(['hey! no grabbing me mid-game!', "you can't carry me! game over"]),
  dizzy: lineBag(['too dizzy for volleyball...', '@_@ game over...']),
};

// ---- State (reset every start) ----
let endGame = null;
let phase = 'setup'; // 'setup' | 'ready' | 'play' | 'landed'
let side = 1; // HIS side: 1 = right half, -1 = left half (yours is the other one)
let homeX = 0; // the middle of his spot (x)
let standX = 0; // where he's shuffling to (his middle, x)
let hits = 0; // your hits this game
let flight = null; // { x0, y0, x1, y1, h, T, t, to: 'you' | 'him' }
let hopped = false; // he's started his hitting hop for the ball coming to him
let ball = { x: 0, y: 0, vx: 0, vy: 0, spin: 0 }; // the ball's middle + (after landing) its free motion
let rollLeft = 0;
let lastKind = null; // the kind of his last shot (see SHOT_KINDS)
let lastLandX = null; // where his last shot was headed to come down (x)
let el = null; // the ball element (an <img> in a holder)
let fx = null; // our effects player (sparkles + dust), kept playing by watchFrame after the game ends
const ready = createReady();

const areaOf = (ctx) => (ctx.area ? ctx.area() : { left: 0, top: 0, right: ctx.stageWidth(), bottom: ctx.groundY() + ctx.pet.size });
const ballR = (pet) => Math.max(BALL_MIN, pet.size * BALL_SIZE) / 2;
const netX = (a) => (a.left + a.right) / 2;
const halfW = (a) => (a.right - a.left) / 2;
const groundY = (ctx) => areaOf(ctx).bottom - ctx.pet.size; // his y standing on the taskbar
const onYourSide = (a, x) => (x - netX(a)) * side < 0;

// Where the ball touches him: just over his head at the top of his hop, above x.
const contactY = (ctx) => groundY(ctx) + ctx.pet.size * 0.08 - ctx.pet.size * HOP - ballR(ctx.pet) * 0.9;

function arcSpeed() { return Math.min(MAX_SPEED, SPEED * SPEEDUP ** hits); }
function arcHeight() { return Math.max(MIN_ARC, ARC - hits * ARC_SHRINK); }

// Room for an arc to go up from y before it would leave the top of the screen (px).
const roomAbove = (ctx, y) => y - (areaOf(ctx).top + ballR(ctx.pet) + 8);

/** A new flight of the ball from (x0, y0) to (x1, y1), peaking ~h px above its ends; timeK stretches its time. */
function arc(ctx, x0, y0, x1, y1, h, to, timeK = 1) {
  // Keep the top of the arc on screen: (the peak is about h above the higher end)
  h = clamp(h, 20, Math.max(20, roomAbove(ctx, Math.min(y0, y1))));
  const T = Math.max(MIN_FLIGHT, (Math.abs(x1 - x0) / arcSpeed()) * timeK, Math.sqrt((8 * h) / MAX_GRAVITY));
  flight = { x0, y0, x1, y1, h, T, t: 0, to };
  hopped = false;
}

// Position (and velocity) along the flight at u = t / T: a straight line from end to end, lifted by
// a parabola. (The same as throwing it with gravity 8h/T², but it lands exactly where it's aimed.)
function along(f, u) {
  return {
    x: f.x0 + (f.x1 - f.x0) * u,
    y: f.y0 + (f.y1 - f.y0) * u - 4 * f.h * u * (1 - u),
    vx: (f.x1 - f.x0) / f.T,
    vy: ((f.y1 - f.y0) - 4 * f.h * (1 - 2 * u)) / f.T,
  };
}

function pickKind() {
  const roll = () => {
    let n = Math.random() * SHOT_KINDS.reduce((s, [, w]) => s + w, 0);
    for (const [kind, w] of SHOT_KINDS) { n -= w; if (n <= 0) return kind; }
    return SHOT_KINDS[0][0];
  };
  let kind = roll();
  if (kind === lastKind) kind = roll(); // (a repeat only if it comes up twice)
  lastKind = kind;
  return kind;
}

// He sends it over to your half (landing on the taskbar): a random kind of shot (lob / normal /
// drive) to a spot well away from where the last one came down, so you have to move for it.
function sendToYou(ctx) {
  const a = areaOf(ctx);
  const r = ballR(ctx.pet);
  const yourEdge = side === 1 ? a.left : a.right;
  const span = netX(a) - yourEdge; // (negative when your half is on the right)
  let x1 = yourEdge + span * rand(...LAND_AREA);
  for (let i = 0; i < 6 && lastLandX !== null && Math.abs(x1 - lastLandX) < Math.abs(span) * LAND_APART; i++) {
    x1 = yourEdge + span * rand(...LAND_AREA);
  }
  const kind = pickKind();
  const y1 = a.bottom - r;
  let h;
  if (kind === 'lob') h = roomAbove(ctx, ball.y) * rand(...LOB_HIGH);
  else if (kind === 'drive') h = rand(...DRIVE_HIGH);
  else h = arcHeight() + rand(-40, 80);
  // FAIRNESS: every shot of his leaves at least MIN_LAUNCH_DEG upward (never a flat line drive you
  // can't react to). On the arc (see along()) the launch is vx = dx/T, vy = (dy - 4h)/T, so the
  // angle above horizontal is ≥ θ when 4h - dy ≥ tan θ · |dx|, i.e. h ≥ (tan θ · |dx| + dy) / 4.
  const steep = (dx) => (MIN_LAUNCH_SLOPE * Math.abs(dx) + (y1 - ball.y)) / 4;
  h = Math.max(h, steep(x1 - ball.x));
  const timeK = kind === 'lob' ? LOB_TIME : kind === 'drive' ? DRIVE_TIME : 1;
  arc(ctx, ball.x, ball.y, x1, y1, h, 'you', timeK);
  // Not enough room above for that arc (arc() keeps the peak on screen)? Land it closer instead,
  // still on your half, so the angle holds.
  if (flight.h < steep(x1 - ball.x)) {
    const maxDx = Math.max(0, (4 * flight.h - (y1 - ball.y)) / MIN_LAUNCH_SLOPE);
    const nearest = netX(a) - Math.sign(span) * r * 2; // just over the net, on your side
    const want = ball.x + Math.sign(x1 - ball.x) * maxDx;
    x1 = Math.sign(span) > 0 ? Math.min(nearest, Math.max(x1, want)) : Math.max(nearest, Math.min(x1, want));
    arc(ctx, ball.x, ball.y, x1, y1, flight.h, 'you', timeK);
  }
  lastLandX = x1;
  ctx.log('volley-shot', { kind, x: Math.round(x1) });
}

// ---- Effects: the ball pops in and out in the team's sparkles (starcloud) + dust (../effects.js) ----
function sparkles(ctx, n, size, dist) {
  const turn = Math.random() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const ang = turn + (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
    fx.play('starcloud', {
      x: ball.x + Math.cos(ang) * size * 0.2, y: ball.y + Math.sin(ang) * size * 0.2, size: size * rand(0.8, 1.2),
      rotate: rand(-30, 30), life: rand(0.55, 0.8), every: 0.1, drift: { x: Math.cos(ang) * dist, y: Math.sin(ang) * dist },
      grow: -0.2, front: i % 2 === 0,
    });
  }
}

/** The ball appears with a little sparkle and grows in (never just pops into view). */
function appear(ctx) {
  showBall(true);
  drawBall(ctx);
  el.animate([{ scale: '0.2' }, { scale: '1' }], { duration: 280, easing: 'cubic-bezier(0.3, 1.4, 0.5, 1)' });
  const r = ballR(ctx.pet);
  sparkles(ctx, 4, r * 1.1, r * 1.2);
}

/** The ball bursts in a puff of dust and sparkles (end of the game, or the game stopped). */
function burst(ctx) {
  if (!el || el.style.display === 'none') return;
  const r = ballR(ctx.pet);
  // On the taskbar the puff is centred a bit higher, so none of it is cut off at the taskbar's edge.
  ball.y = Math.min(ball.y, areaOf(ctx).bottom - r * 1.7);
  fx.play('dust', { x: ball.x, y: ball.y, size: r * 3.4, rotate: rand(0, 360), life: 0.65, every: 0.1, grow: 0.3, front: true });
  sparkles(ctx, 7, r * 1.3, r * 2.6);
  sfx.play('game-hit', { volume: 0.35 }); // Settings → Sounds → Games
  showBall(false);
  ctx.log('volley-ball-burst', {});
}

// You touched it: it pops back over to him, to a spot a little to either side of his.
function sendToHim(ctx) {
  const a = areaOf(ctx);
  const range = Math.min(SHUFFLE_MAX, halfW(a) * SHUFFLE);
  standX = speechSafeX(ctx, homeX + rand(-range, range) - ctx.pet.size / 2) + ctx.pet.size / 2;
  arc(ctx, ball.x, ball.y, standX, contactY(ctx), arcHeight(), 'him');
}

// ---- The ball (plain DOM: the team's PNG, sized and spun around its middle) ----
function buildBall(ctx) {
  if (!el) {
    el = document.createElement('div');
    el.className = 'volleyball-ball';
    Object.assign(el.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', display: 'none', willChange: 'transform' });
    const img = document.createElement('img');
    img.src = BALL_ART;
    img.alt = '';
    img.draggable = false;
    img.style.position = 'absolute';
    img.style.filter = 'drop-shadow(0 2px 4px rgba(0, 0, 0, 0.3))';
    img.onerror = () => console.warn(`[volleyball] missing ball art: ${BALL_ART}`);
    el.appendChild(img);
  }
  // Behind him (and so behind his speech bubble, which lives inside #pet): his lines stay readable
  // while the ball sits on his head for the countdown or comes down onto him.
  fx = fx || createEffects({ stage: ctx.stage, petEl: ctx.petEl });
  fx.preload(['starcloud', 'dust']);
  if (!el.parentNode) {
    if (ctx.petEl && ctx.petEl.parentNode === ctx.stage) ctx.stage.insertBefore(el, ctx.petEl);
    else ctx.stage.appendChild(el);
  }
  const r = ballR(ctx.pet);
  const scale = r / BALL_ART_R; // screen px per PNG px
  Object.assign(el.children[0].style, {
    width: `${BALL_ART_SIZE * scale}px`, height: `${BALL_ART_SIZE * scale}px`,
    left: `${r - BALL_ART_CENTER[0] * scale}px`, top: `${r - BALL_ART_CENTER[1] * scale}px`,
  });
  Object.assign(el.style, { width: `${2 * r}px`, height: `${2 * r}px`, transformOrigin: '50% 50%' });
}

function drawBall(ctx) {
  if (!el) return;
  const r = ballR(ctx.pet);
  el.style.transform = `translate(${(ball.x - r).toFixed(1)}px, ${(ball.y - r).toFixed(1)}px) rotate(${ball.spin.toFixed(3)}rad)`;
}

// The ball resting on his head (before his serve).
function putOnHead(ctx) {
  const { pet } = ctx;
  ball.x = pet.x + pet.size / 2;
  ball.y = pet.y + pet.bob + pet.size * 0.08 - ballR(pet) * 0.9;
}

function showBall(show) {
  if (el) el.style.display = show ? 'block' : 'none';
}

// ---- Score card: your hits this rally + your best ever (./scoreCard.js, shared with pong) ----
const card = createScoreCard('volleyball');

function finish(result) {
  const end = endGame;
  endGame = null;
  end?.(result);
}

export default {
  name: 'volleyball',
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
    hits = 0;
    lastKind = null;
    lastLandX = null;
    flight = null;
    rollLeft = 0;
    const a = areaOf(ctx);
    // His court is the half he's on now; his spot is where he is, kept off the edge and the net.
    const mid = pet.x + pet.size / 2;
    side = mid >= netX(a) ? 1 : -1;
    const hw = halfW(a);
    const lo = side === 1 ? netX(a) + hw * COURT_NET : a.left + hw * COURT_IN;
    const hi = side === 1 ? a.right - hw * COURT_IN : netX(a) - hw * COURT_NET;
    homeX = clamp(mid, lo, Math.max(lo, hi));
    standX = homeX;
    buildBall(ctx);
    showBall(false);
    card.start(ctx);
    ball = { x: 0, y: 0, vx: 0, vy: 0, spin: 0 };
    pet.mode = 'volley'; // behaviors stand down
    cancelJump();
    requestMood(ctx, 'playful', 'volleyball');
    ctx.log('volley-setup', { side: side === 1 ? 'right' : 'left', homeX: Math.round(homeX) });
  },

  onTick(ctx) {
    const { pet } = ctx;

    // Something else took over.
    if (pet.mode !== 'volley') {
      if (pet.mode === 'drag' && (phase === 'play' || phase === 'ready')) {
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

    // ---- setup: get down to his spot ----
    if (phase === 'setup') {
      if (Math.abs(pet.x + pet.size / 2 - homeX) < 3 && Math.abs(pet.y - groundY(ctx)) < 3) {
        phase = 'ready';
        ready.start();
        putOnHead(ctx);
        appear(ctx);
        ctx.say(LINES.start(), ready.pause * 1000);
        ctx.log('volley-ready', {});
      }
      return;
    }

    // ---- ready: "3... 2... 1... GO!", then he serves ----
    if (phase === 'ready') {
      if (ready.tick(ctx)) {
        phase = 'play';
        cancelJump();
        startJump({ height: pet.size * HOP, air: HOP_AIR });
        sendToYou(ctx);
        ctx.log('volley-serve', {});
      }
      return;
    }

    // ---- landed on your side: let it roll a moment, then it's over ----
    if (phase === 'landed' && rollLeft <= 0) {
      const line = card.isNewBest() ? LINES.newBest(hits)
        : hits === 0 ? LINES.missedServe() : hits >= 10 ? LINES.missedLong() : LINES.missed();
      ctx.say(line, 2600);
      const reward = Math.min(MAX_REWARD, Math.floor(hits / HITS_PER_STARBIT));
      if (reward > 0) burstStarbits(ctx, reward);
      ctx.log('volley-over', { hits, reward });
      burst(ctx); // the ball goes out in a puff of dust + sparkles
      finish('missed');
    }
  },

  update(ctx, dt) {
    const { pet, cursor } = ctx;
    if (pet.mode !== 'volley') return;
    const a = areaOf(ctx);
    const r = ballR(pet);
    const ground = groundY(ctx);

    updateJump(pet, dt);
    if (!isJumping()) pet.squash = approach(pet.squash, 1, dt, 10);
    pet.facing = side === 1 ? -1 : 1; // always facing the net

    if (phase === 'setup') {
      const dx = homeX - pet.size / 2 - pet.x;
      const dy = ground - pet.y;
      const d = Math.hypot(dx, dy);
      const s = Math.min(d, SETUP_SPEED * dt);
      if (d > 0.5) { pet.x += (dx / d) * s; pet.y += (dy / d) * s; }
      if (Math.abs(dx) > 1) pet.facing = dx > 0 ? 1 : -1;
      return;
    }
    pet.y = ground;

    // He shuffles toward where the ball's coming down (a few steps at most).
    const want = speechSafeX(ctx, standX - pet.size / 2); // (room for his bubble, like other events)
    const left = flight && flight.to === 'him' ? Math.max(0.15, flight.T - flight.t - HOP_LEAD) : 0.4;
    const speed = Math.max(140, Math.abs(want - pet.x) / left);
    pet.x += clamp(want - pet.x, -speed * dt, speed * dt);

    if (phase === 'ready') { // the ball sits on his head, bobbing with him
      putOnHead(ctx);
      drawBall(ctx);
      return;
    }

    if (phase === 'landed') { // missed: it bounces and rolls a little on the taskbar
      rollLeft -= dt;
      ball.vy += 2200 * dt;
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      if (ball.y > a.bottom - r) { ball.y = a.bottom - r; ball.vy = -Math.abs(ball.vy) * 0.4; ball.vx *= 0.7; }
      if (ball.x < a.left + r) { ball.x = a.left + r; ball.vx = Math.abs(ball.vx) * 0.5; }
      if (ball.x > a.right - r) { ball.x = a.right - r; ball.vx = -Math.abs(ball.vx) * 0.5; }
      ball.vx = approach(ball.vx, 0, dt, 1.5);
      ball.spin += (ball.vx / r) * dt;
      drawBall(ctx);
      return;
    }
    if (phase !== 'play' || !flight) return;

    // ---- the ball in flight ----
    flight.t += dt;
    const u = Math.min(1, flight.t / flight.T);
    const p = along(flight, u);
    ball.x = p.x;
    ball.y = p.y;
    ball.spin += (p.vx / r) * dt * 0.6;

    if (flight.to === 'him') {
      // Hop so he's at the top of it right as the ball arrives, then hit it back over.
      if (!hopped && flight.T - flight.t <= HOP_LEAD) {
        hopped = true;
        cancelJump();
        startJump({ height: pet.size * HOP, air: HOP_AIR });
      }
      if (u >= 1) {
        ball.y = Math.min(ball.y, contactY(ctx)); // right on his head
        sendToYou(ctx);
        ctx.log('volley-return', { hits, speed: Math.round(arcSpeed()) });
      }
    } else {
      // Your touch: the cursor over the ball, on your side of the net.
      const touching = cursor.x > -1000 && Math.hypot(cursor.x - ball.x, cursor.y - ball.y) <= r + CURSOR_REACH;
      if (touching && onYourSide(a, ball.x - side * r)) { // (any of it over the net counts)
        hits++;
        ctx.log('volley-hit', { hits });
        card.set(hits);
        if (hits % CHEER_EVERY === 0) chat(ctx, LINES.cheer(), 1200, { gap: 1 });
        else if (hits % 2 === 1) chat(ctx, LINES.hit(), 800, { gap: 1.5 });
        sendToHim(ctx);
      } else if (u >= 1) {
        // It landed on your side: you missed.
        phase = 'landed';
        rollLeft = ROLL_FOR;
        ball.vx = p.vx * 0.5;
        ball.vy = -Math.abs(p.vy) * 0.35;
        flight = null;
        ctx.log('volley-missed', { hits });
      }
    }
    drawBall(ctx);
  },

  // Keeps the sparkles / dust playing after the game has ended.
  watchFrame(ctx, dt) {
    fx?.update(dt);
  },

  stop(ctx) {
    const { pet } = ctx;
    endGame = null;
    burst(ctx); // stopped mid-game (foul, mood...): the ball still bursts rather than vanishing
    showBall(false);
    flight = null;
    if (pet.mode === 'volley') pet.mode = 'idle'; // hand him back (grabbed → stays 'drag')
    const played = phase === 'play' || phase === 'landed'; // got past "GO!"
    if (played) markPlayed(ctx); // shared rest between games (./games.js)
    card.end(ctx, played); // saves the score → high score; the card slides away a moment later
    if (pet.mood === 'happy' || pet.mood === 'playful') requestMood(ctx, 'playful', 'volleyball over');
  },
};
