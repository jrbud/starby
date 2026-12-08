// COPYCAT — Starby copies your cursor around, a moment late, and taunts you the whole time.
//
//   approach  he RUNS over to a spot beside your cursor (OFFSET to one side; APPROACH_SPEED), chasing
//             it if you move: "comin'!"
//   announce  he stops, faces you and says it: "hehe, i'm gonna copy you!" (ANNOUNCE_FOR)
//   copy      for COPY_FOR seconds he copies your MOVES from beside the cursor: he aims at where your
//             cursor was a moment ago (DELAY, drifting a little) plus his OFFSET, so he does what you
//             did, slightly after you did it. He's not stuck to the cursor: he moves like a little
//             body (a loose springy chase that speeds up, overshoots and settles, MAX_SPEED at most),
//             his aim wobbles (WOBBLE) and now and then he gets distracted (DISTRACT_*) and hurries
//             to catch up. He stays on the side he started on, switching sides only when the screen
//             edge is in the way.
//             TAUNTS the whole time (TAUNT_EVERY): general ones, plus reactions to what you do (moving
//             fast, standing still).
//   tricks    dizzy   lead him round in circles: after DIZZY_TURNS loops (not too slowly) he gets
//                     dizzy, wobbles on the spot ("woah... the room is spinning") and gives up
//                     → 'dizzy', and his mood goes dizzy. (Off while Dizzy is off in Settings → Emotions.)
//             caught  he's a moment behind, so a quick dash at him gets your cursor onto him: grab him
//                     and he's caught: "hey!! no fair!" → 'caught' (drag.js does the grabbing as usual)
//   ends      bored   after COPY_FOR: "ok i'm bored now" → 'bored'
//             lost    your cursor's been off this screen for LOST_AFTER: "huh? where'd you go?" → 'lost'
//             thrown / anything else that takes him → interrupted
//
// ITS OWN CATEGORY ('copycat'), like dance: not a game (not on the game buttons, not in the games
// timer, no shared rest). Its own timer (watch, below): COPYCAT_EVERY (8–12 minutes) after the last
// copycat ended (or after launch) it's due, and then it only happens START_CHANCE of the time (else
// it waits another COPYCAT_EVERY). Only when nothing else is running, he's relaxed (idle/walking)
// and happy/playful, and you're moving the mouse (moved in the last USER_AROUND seconds: there has
// to be something to copy). Not a good moment → he tries again every RETRY seconds. Priority 3: just
// above dance, so sky events, invites and games take over.
// Also: Developer window → "Copycat", or starby.startEvent('copycat').
// No reward: it's just him being silly.
//
// Owns the star via pet.mode = 'copycat'. Decisions (timer, ending, taunts) on ticks; moving every frame.
import { rand, clamp, petBounds, startJump, cancelJump, isJumping, updateJump } from '../behaviors/motion.js';
import { lineBag } from '../behaviors/chatter.js';
import { requestMood, emotionOn } from '../behaviors/mood.js';
import { TICK_SECONDS } from '../core/clock.js';

// ---- Tuning ----
const APPROACH_SPEED = 620; // px/s running over to your cursor first
const APPROACH_MAX = 6; // seconds: can't reach you by then (you keep running off) → announce anyway
const ANNOUNCE_FOR = 1.8; // seconds standing still saying "i'm gonna copy you!"
const COPY_FOR = 25; // seconds of copying before he gets bored
const OFFSET = 1.4; // star-sizes beside the cursor (left or right) he copies from
const DELAY = 0.6; // seconds: he copies where your cursor was this long ago...
const DELAY_DRIFT = 0.15; // ...give or take this (slowly changing: sometimes quicker, sometimes slower)
const SPRING = 14; // how hard he pulls toward where he's aiming (lower = looser, lags more)...
const DAMPING = 5; // ...and how much that's held back (lower = more overshoot / wobble)
const MAX_SPEED = 850; // px/s: fastest he can go (a fast flick leaves him behind)
const WOBBLE = 0.12; // star-sizes his aim wanders around (smooth, never jittery)
const DISTRACT_EVERY = [5, 9]; // seconds between chances to get distracted...
const DISTRACT_CHANCE = 0.4; // ...this often...
const DISTRACT_FOR = [0.45, 0.9]; // ...standing there looking around for this long
const LOST_AFTER = 3; // seconds with your cursor off this screen → he gives up
const MOVING = 40; // px/s: faster than this, he faces the way he's going
const STEP_PX = 26; // px travelled per little step-bob
const STEP_BOB = 3; // px high

// Tricks
const DIZZY_TURNS = 3; // loops of going round in circles that make him dizzy...
const DIZZY_FADE = 0.2; // ...counted with this much forgetting per second (circles slower than about one
// every 5 seconds never add up to DIZZY_TURNS; one a second gets him in about 5 seconds)
const DIZZY_MIN_SPEED = 140; // px/s: he has to actually be moving for his turning to count
const DIZZY_FOR = 1.8; // seconds wobbling on the spot before it ends

// Taunts
const TAUNT_EVERY = [2.6, 4.2]; // seconds between taunts while copying
const FAST = 1400; // px/s: your cursor moving faster than this = "whoa, slow down!"
const STILL_FOR = 1.6; // seconds of your cursor not moving = "c'mon, do something!"

// Timer
const COPYCAT_EVERY = [8 * 60, 12 * 60]; // seconds between copycats (from the end of the last one)
const START_CHANCE = 0.5; // when due, it happens this often (else: wait another COPYCAT_EVERY)
const RETRY = 15; // seconds: not a good moment → try again this soon
const USER_AROUND = 3; // seconds since the cursor last moved, to count as "you're moving it"
const HISTORY = 2; // seconds of cursor positions kept

const LINES = {
  coming: lineBag(["comin'!", 'wait for meee!', 'hold still!']),
  start: lineBag(["hehe, i'm gonna copy you!", 'copycat time! whatever you do, i do!', "i'm your shadow now!", "follow the leader! you're the leader!"]),
  taunt: lineBag([
    "can't shake me!", 'copy copy copy!', "i'm right behind you!", 'is that all you got?', 'too easy!',
    "hehe, you can't lose me", 'do something harder!', "nice move. i'll do it better", 'neener neener!',
    "i'm basically you now", 'monkey see, monkey do!', 'you lead, i follow!',
  ]),
  fast: lineBag(['whoa, slow down!', 'hey! wait up!', 'too fast!!', "that's cheating!"]),
  still: lineBag(["c'mon, do something!", 'are we just standing here?', 'helloooo? move!', "i'm waiting..."]),
  bored: lineBag(["ok i'm bored now", 'copying is boring now...', 'ok, you win. i stop.', 'yawn. done copying!']),
  lost: lineBag(["huh? where'd you go?", 'hello? come back!', 'aw, you lost me']),
  dizzy: lineBag(['woah... the room is spinning', 'ok... ok you got me... so dizzy', 'no fair... too many circles...']),
  caught: lineBag(['hey!! no fair!', 'aaah! you caught me!', 'ok ok, you win! let me go!', 'how did you DO that']),
};

// ---- State ----
let endGame = null;
let phase = 'approach'; // approach | announce | copy | dizzy
let t = 0; // seconds into the phase
let trail = []; // [{ t, x, y }] cursor positions (session seconds), oldest first
let vel = { x: 0, y: 0 }; // his speed (px/s), middle of the star
let wob = { a: 0, b: 0, c: 0, d: 0 }; // wobble phases
let side = 1; // which side of the cursor he copies from: 1 = right, -1 = left
let nextDistractAt = 0;
let distractedUntil = 0;
let lookFace = null; // face while distracted
let offScreenFor = 0;
let stepPhase = 0;
let spin = 0; // loops he's gone round lately (signed; fades)
let lastHeading = null;
let nextTauntAt = 0;
let cursorSpeed = 0; // px/s, smoothed
let stillFor = 0; // seconds the cursor hasn't moved
let nextAt = null; // session seconds when the timer next tries to start a copycat
let lastCursorSeen = { x: -9999, y: -9999 };
let cursorMovedAt = -Infinity;

const cursorOn = (c) => c.x > -1000 && c.y > -1000; // pet.js parks it far off screen when it leaves
const middle = (pet) => ({ x: pet.x + pet.size / 2, y: pet.y + pet.size / 2 });
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)); // → -π..π
const newGap = () => rand(...COPYCAT_EVERY);

function finish(result) {
  const end = endGame;
  endGame = null;
  end?.(result);
}

const setPhase = (p) => { phase = p; t = 0; };

// Where the cursor was `ago` seconds back (interpolated along the trail).
function cursorAgo(now, ago) {
  if (!trail.length) return null;
  const at = now - ago;
  if (at <= trail[0].t) return trail[0];
  for (let i = trail.length - 1; i > 0; i--) {
    const a = trail[i - 1];
    const b = trail[i];
    if (a.t <= at) {
      const u = b.t > a.t ? (at - a.t) / (b.t - a.t) : 1;
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    }
  }
  return trail[trail.length - 1];
}

// His spot beside a cursor position: OFFSET to his side. If that side runs off the screen (cursor
// near that edge), he switches sides.
function besideSpot(ctx, p) {
  const { pet } = ctx;
  const b = petBounds(ctx);
  const off = OFFSET * pet.size;
  const fits = (s) => {
    const x = p.x + s * off - pet.size / 2;
    return x >= b.minX && x <= b.maxX;
  };
  if (!fits(side) && fits(-side)) side = -side;
  return { x: p.x + side * off, y: p.y };
}

// Move his middle by (dx, dy), kept on screen; little step-bob; face the way he's going.
function moveBy(ctx, dx, dy, dt) {
  const { pet } = ctx;
  const b = petBounds(ctx);
  pet.x = clamp(pet.x + dx, b.minX, b.maxX);
  pet.y = clamp(pet.y + dy, b.minY, b.maxY);
  const speed = Math.hypot(dx, dy) / Math.max(dt, 1e-3);
  if (!isJumping()) {
    stepPhase += Math.hypot(dx, dy) / STEP_PX * Math.PI;
    pet.bob = speed > MOVING ? -Math.abs(Math.sin(stepPhase)) * STEP_BOB : pet.bob * (1 - Math.min(1, dt * 12));
  }
  if (speed > MOVING && Math.abs(dx) > Math.abs(dy) * 0.4) {
    pet.facing = dx > 0 ? 1 : -1;
    pet.faceOverride = dx > 0 ? 'right' : 'left';
  } else if (speed <= MOVING) {
    pet.faceOverride = null; // standing: his usual face (talking, happy...)
  }
}

// Counts how many loops he's gone round lately: his heading's turning while he's moving, slowly
// forgotten, so only quick circles add up.
function countSpin(dt) {
  spin *= Math.exp(-DIZZY_FADE * dt);
  const sp = Math.hypot(vel.x, vel.y);
  if (sp < DIZZY_MIN_SPEED) { lastHeading = null; return; }
  const h = Math.atan2(vel.y, vel.x);
  if (lastHeading !== null) spin += wrap(h - lastHeading) / (Math.PI * 2);
  lastHeading = h;
}

export default {
  name: 'copycat',
  category: 'copycat', // its own category, with its own timer (like dance)
  priority: 3, // above dance (2); sky events (14), games (10) and invites (5) take over

  canStart(ctx, reason) {
    const { pet, cursor } = ctx;
    if (pet.mode === 'drag' || pet.mode === 'toss') return false;
    if (!cursorOn(cursor)) return false; // nothing to copy
    if (reason === 'timer') {
      // His own timer: only when he's in the mood and you're moving the mouse.
      const relaxed = pet.mode === 'idle' || pet.mode === 'walk';
      const goodMood = pet.mood === 'happy' || pet.mood === 'playful';
      return relaxed && goodMood && ctx.clock.seconds - cursorMovedAt <= USER_AROUND;
    }
    return true; // menu / DevTools
  },

  // Every tick, even when not running: notice the cursor moving, and run the copycat timer.
  watch(ctx) {
    const now = ctx.clock.seconds;
    const { cursor } = ctx;
    if (cursor.x !== lastCursorSeen.x || cursor.y !== lastCursorSeen.y) {
      lastCursorSeen = { x: cursor.x, y: cursor.y };
      cursorMovedAt = now;
    }
    if (nextAt === null) nextAt = now + newGap();
    if (endGame || now < nextAt) return;
    if (ctx.activeEvent()) { nextAt = now + RETRY; return; } // busy: try again soon
    if (Math.random() >= START_CHANCE) { nextAt = now + newGap(); return; } // not this time
    if (ctx.startEvent('copycat', 'timer')) return; // started (stop() sets the next time)
    nextAt = now + RETRY; // not a good moment: try again soon
  },

  start(ctx, end, reason) {
    const { pet, cursor } = ctx;
    endGame = end;
    trail = [];
    vel = { x: 0, y: 0 };
    wob = { a: rand(0, 6), b: rand(0, 6), c: rand(0, 6), d: rand(0, 6) };
    offScreenFor = 0;
    stepPhase = 0;
    lookFace = null;
    spin = 0;
    lastHeading = null;
    cursorSpeed = 0;
    stillFor = 0;
    side = middle(pet).x >= cursor.x ? 1 : -1; // the side he's coming from
    pet.mode = 'copycat'; // behaviors stand down
    cancelJump();
    setPhase('approach');
    ctx.say(LINES.coming(), 1400);
    ctx.log('copycat-start', { reason });
  },

  onTick(ctx) {
    const { pet, cursor } = ctx;
    if (!endGame) return;
    if (pet.mode === 'drag' && (phase === 'copy' || phase === 'announce')) { // you grabbed him: caught!
      ctx.say(LINES.caught(), 2200);
      ctx.log('copycat-caught', {});
      finish('caught');
      return;
    }
    if (pet.mode !== 'copycat') { finish(`interrupted:${pet.mode}`); return; }
    if (phase !== 'copy') return;
    const now = ctx.clock.seconds;
    offScreenFor = cursorOn(cursor) ? 0 : offScreenFor + TICK_SECONDS;
    if (offScreenFor >= LOST_AFTER) {
      ctx.say(LINES.lost(), 2500);
      finish('lost');
      return;
    }
    if (t >= COPY_FOR) {
      ctx.say(LINES.bored(), 2500);
      finish('bored');
      return;
    }
    // Taunting the whole time: reacting to what you do, or just being cheeky.
    if (now >= nextTauntAt) {
      let line;
      if (cursorSpeed > FAST) line = LINES.fast();
      else if (stillFor > STILL_FOR) line = LINES.still();
      else line = LINES.taunt();
      ctx.say(line, 1800);
      nextTauntAt = now + rand(...TAUNT_EVERY);
    }
  },

  update(ctx, dt) {
    const { pet, cursor } = ctx;
    if (pet.mode !== 'copycat' || !endGame) return;
    t += dt;
    const now = ctx.clock.seconds;
    updateJump(pet, dt);
    pet.squash += (1 - pet.squash) * Math.min(1, dt * 10);

    // Remember where the cursor's been (he copies the path, a moment late), and how fast it's going.
    if (cursorOn(cursor)) {
      const last = trail[trail.length - 1];
      if (last && now > last.t) {
        const v = Math.hypot(cursor.x - last.x, cursor.y - last.y) / (now - last.t);
        cursorSpeed += (v - cursorSpeed) * Math.min(1, dt * 8);
        stillFor = v < 5 ? stillFor + dt : 0;
      }
      trail.push({ t: now, x: cursor.x, y: cursor.y });
      while (trail.length > 2 && now - trail[0].t > HISTORY) trail.shift();
    }

    if (phase === 'approach') {
      // Run over to his spot beside your cursor first, then say what he's up to.
      const c = middle(pet);
      const spot = cursorOn(cursor) ? besideSpot(ctx, cursor) : c;
      const dx = spot.x - c.x;
      const dy = spot.y - c.y;
      const d = Math.hypot(dx, dy);
      const step = Math.min(d, APPROACH_SPEED * dt);
      if (d > 1) moveBy(ctx, (dx / d) * step, (dy / d) * step, dt);
      if (d <= 3 || t >= APPROACH_MAX) {
        pet.faceOverride = null; // faces you, talking
        pet.bob = 0;
        startJump({ height: rand(8, 12), air: 0.25 }); // a little hop: "hehe!"
        ctx.say(LINES.start(), ANNOUNCE_FOR * 1000 + 600);
        setPhase('announce');
      }
      return;
    }

    if (phase === 'announce') {
      if (!isJumping()) pet.bob *= 1 - Math.min(1, dt * 12);
      if (t >= ANNOUNCE_FOR) {
        vel = { x: 0, y: 0 };
        nextDistractAt = now + rand(...DISTRACT_EVERY);
        distractedUntil = 0;
        nextTauntAt = now + rand(...TAUNT_EVERY);
        setPhase('copy');
      }
      return;
    }

    if (phase === 'dizzy') {
      // Wobbling on the spot, then it's over (his mood takes over the dizziness).
      pet.faceOverride = 'dizzy';
      pet.rotation = Math.sin(t * 9) * 0.25 * Math.max(0, 1 - t / DIZZY_FOR);
      pet.bob = 0;
      if (t >= DIZZY_FOR) {
        pet.rotation = 0;
        requestMood(ctx, 'dizzy', 'copycat: led in circles');
        finish('dizzy');
      }
      return;
    }

    // ---- copy ----
    const c = middle(pet);
    const S = pet.size;
    // Distracted now and then: stops, looks around, then hurries to catch up.
    if (now >= nextDistractAt) {
      nextDistractAt = now + rand(...DISTRACT_EVERY);
      if (Math.random() < DISTRACT_CHANCE) {
        distractedUntil = now + rand(...DISTRACT_FOR);
        lookFace = ['up', 'left', 'right'][Math.floor(Math.random() * 3)];
      }
    }
    let aim;
    if (now < distractedUntil) {
      aim = c; // stays put (slows to a stop on the spring)
    } else {
      lookFace = null;
      const delay = DELAY + DELAY_DRIFT * Math.sin(now * 0.7 + wob.a); // reaction time drifts
      const past = cursorAgo(now, delay) || c;
      // The wobble: two slow waves per axis, so his line wanders without jitter.
      const wx = (Math.sin(now * 1.7 + wob.b) + 0.5 * Math.sin(now * 3.1 + wob.c)) * WOBBLE * S;
      const wy = (Math.sin(now * 1.3 + wob.d) + 0.5 * Math.sin(now * 2.7 + wob.a)) * WOBBLE * S;
      const spot = besideSpot(ctx, past); // copying your move from beside where you were
      aim = { x: spot.x + wx, y: spot.y + wy };
    }
    // A loose springy chase: pulled toward the aim, held back by damping (overshoots a bit), capped.
    vel.x += (SPRING * (aim.x - c.x) - DAMPING * vel.x) * dt;
    vel.y += (SPRING * (aim.y - c.y) - DAMPING * vel.y) * dt;
    const sp = Math.hypot(vel.x, vel.y);
    if (sp > MAX_SPEED) { vel.x *= MAX_SPEED / sp; vel.y *= MAX_SPEED / sp; }
    moveBy(ctx, vel.x * dt, vel.y * dt, dt);
    if (lookFace) pet.faceOverride = lookFace; // looking around

    // Led round in circles one too many times: dizzy. (Dizzy switched off in Settings → Emotions: this
    // trick is off too, no dizzy line or wobble; he keeps copying until he's bored or caught.)
    countSpin(dt);
    if (emotionOn('dizzy') && Math.abs(spin) >= DIZZY_TURNS) {
      cancelJump();
      vel = { x: 0, y: 0 };
      ctx.say(LINES.dizzy(), 2600);
      ctx.log('copycat-dizzy', {});
      setPhase('dizzy');
    }
  },

  stop(ctx) {
    const { pet } = ctx;
    endGame = null;
    trail = [];
    pet.bob = 0;
    pet.squash = 1;
    pet.rotation = 0;
    pet.faceOverride = null;
    if (pet.mode === 'copycat') pet.mode = 'idle';
    nextAt = ctx.clock.seconds + newGap(); // the next one, 8–12 minutes after this one ended
  },
};
