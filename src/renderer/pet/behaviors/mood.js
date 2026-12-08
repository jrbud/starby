// Emotions (Person 3). Owns pet.mood and works out pet.face every frame.
//
// Three layers, so emotions don't need new pet.mode values:
//   pet.mode  what the body is doing (Person 1): idle | walk | follow | flee | drag | toss
//   pet.mood  how he feels (this file):          happy | mad | playful | dizzy | yawning | sleepy
//   pet.face  which PNG frames to show (see "Face" below and ../frames.js)
//   pet.goal  { x, y } a mood wants him to walk to (yawning → his nap spot on the taskbar), or null.
//             idle.js walks there once Person 1 hooks it up (Phase 2).
// Other behaviors don't check mood names; they read the rules in ./moods.js.
//
// Transitions (all numbers are tuning knobs, below):
//   happy/playful → mad       POKES_TO_MAD (5) clicks within POKE_WINDOW (10s); speech.js warns him off
//                             on the pokes before (escalating). Every further click restarts the 5s timer.
//   happy/playful → playful   thrown (released at ≥500px/s). Each throw / edge hit restarts the 5s timer.
//   happy/playful/mad → dizzy spun 3+ turns (drag.js logs 'dizzy'), 3 throws within 20s, or the
//                             cursor circling him 3 times within 6s, the whole loop OUTSIDE his body
//                             (CIRCLE_CLEAR: tight little circles on top of him don't count).
//                             Lasts 5s, then back to playful (if he was playful) or happy.
//   dizzy → mad               thrown (≥PLAYFUL_SPEED) or spun again while he's still dizzy:
//                             "hey! i was already dizzy!"
//   happy → yawning           1 min without interaction, or the system 'idle' event.
//                             Interaction = click, grab, throw, edge hit, flinch, starbits pickup,
//                             or the cursor within 120px.
//   happy → sad (lonely)      instead of yawning when bored: SAD_INSTEAD_CHANCE (less at night).
//                             pet.sadKind = 'lonely'. Clicks DON'T fix it; petting, chatting
//                             (dialogue "What's wrong?" → starby.cheerUp()) or starting a game do.
//                             Left alone for LONELY_FOR, he gets over it and goes to nap (yawning).
//   happy/playful → cheering  ./cheerleader.js asks (a long stretch in a work app). Lasts CHEER_FOR.
//   yawning → happy           any interaction
//   yawning → sleepy          reached his nap spot in pet.goal: sitting on the taskbar (below him,
//                             kept away from the screen edges so his thought cloud / bubbles fit)
//   any → sad (sulk)          said no to a game (events/invite.js calls requestMood). Lasts 5s, or
//                             one click cheers him up early. Then back to happy. (Already lonely?
//                             He stays lonely: a sulk never replaces the deeper sad.)
//   happy → playful           the cursor rests on him for HOVER_FOR seconds; staying there keeps
//                             him playful.
//   sleepy                    asleep: he doesn't talk at all (../talkbox.js setSpeechGate), only dreams.
//                             Only on the taskbar: asleep anywhere else, he drifts down to it (sinkToNapSpot)
//   sleepy → happy            picked up and shaken, or THROWN (released at ≥WAKE_THROW_SPEED; a
//                             real throw then also makes him playful). Clicks, the cursor or just
//                             setting him down don't wake him; he keeps sleeping where he lands.
//   A SLINGSHOT (slingshot.js logs 'slingshot' { speed }) counts as a throw everywhere above:
//   it wakes him, makes him playful, and counts toward the 3 throws that make him dizzy.
//
// SETTINGS → STARBY → EMOTIONS (settingsStore.emotionsOff): an emotion switched off never triggers.
//   dizzy   no dizzy (spins, throws, cursor circles, events asking for it)
//   asleep  no drowsy/yawning AND no sleeping: when bored he just stays happy (or gets lonely, if sad is on)
//   sad     no sulk, no lonely
//   mad     no anger from pokes (and no poke warnings, speech.js), swats or throwing/spinning him while dizzy
//   cheer   no cheerleading (cheerleader.js asks through requestMood)
// Switching one off while he's in it ends it (back to happy). Blocked in setMood/enter, so every
// path (events, dialogue, DevTools) respects it. emotionOn(name) for other files.
//
// Everything is logged as 'mood' { from, to, reason }. In DevTools: starby.setMood('sleepy').
import { chat, lineBag } from './chatter.js';
import { MOODS } from './moods.js';
import { petBounds, CORNER_WALK_SPEED, startJump, isJumping } from './motion.js';
import { setSpeechGate } from '../talkbox.js';
import { GAMES } from '../events/games.js';

const GAME_NAMES = new Set(GAMES.map((g) => g.name)); // starting one of these cheers a sad star up

// ---- Tuning ----
// Exported: speech.js warns on the pokes leading up to it ("one more poke and i'm gonna be mad!").
export const POKES_TO_MAD = 5; // clicks...
export const POKE_WINDOW = 10; // ...within this many seconds
const MAD_FOR = 5; // seconds after the last poke
const PLAYFUL_SPEED = 500; // px/s release speed that counts as a throw
const WAKE_THROW_SPEED = 300; // px/s: a throw at least this fast wakes a sleeping star (not a gentle drop)
const PLAYFUL_FOR = 5; // seconds after the last throw (shown as a countdown on the mood label)
const DIZZY_FOR = 5;
const SAD_FOR = 5; // seconds; a click cheers him up sooner
const SAD_INSTEAD_CHANCE = 0.3; // bored: chance he gets lonely-sad instead of sleepy...
const SAD_INSTEAD_CHANCE_NIGHT = 0.1; // ...at night (sleepier then)
const LONELY_FOR = 180; // seconds of lonely-sad with nobody cheering him up → he naps it off
export const CHEER_FOR = 60; // seconds of cheerleading (./cheerleader.js)
const HOVER_FOR = 0.8; // seconds the cursor rests on a happy star before he turns playful
// PETTING: rub the cursor slowly back and forth over him → sparkly eyes, a tiny happy hop, a line.
// (Fast circles still make him dizzy, see trackCircle.) A grumpy (mad) star calms down when petted.
const RUB_TURNS = 3; // direction changes...
const RUB_WINDOW = 2.5; // ...within this many seconds, while over him...
const RUB_SPEED = [30, 900]; // ...at a gentle speed (px/s)
const PET_COOLDOWN = 5; // seconds (was 20: you can pet him again much sooner now)
const TICK_DT = 0.1; // onTick runs 10x a second
const PET_LINES = lineBag(['hehe, that\'s nice', 'aww, pets!', '*happy twinkle*', 'more pets please', 'ooh, right there']);
const DIZZY_TOSSES = 3; // throws...
const DIZZY_TOSS_WINDOW = 20; // ...within this many seconds
const CIRCLE_RADIUS = 200; // cursor must circle within this distance of his center...
// ...and the whole loop must go AROUND him: the cursor dipping within this many star-sizes of his
// center (i.e. onto his body) restarts the count, so tight little circles on top of him (or a
// rub that turns loopy) never make him dizzy.
const CIRCLE_CLEAR = 0.6;
const CIRCLE_TURNS = 3;
const CIRCLE_WINDOW = 6; // seconds
const YAWN_AFTER = 60; // seconds without interaction
const YAWN_AFTER_NIGHT = 60;
const NEAR_RADIUS = 120; // cursor this close counts as interacting
const CORNER_REACHED = 6; // px from pet.goal
const SHAKE_SPEED = 700; // px/s cursor speed that counts as a shake stroke
const SHAKE_REVERSALS = 4; // direction flips...
const SHAKE_WINDOW = 1.2; // ...within this many seconds wake him up

const TAU = Math.PI * 2;
const CAN_GET_MAD = ['happy', 'playful'];
const CAN_GET_PLAYFUL = ['happy', 'playful'];
const CAN_GET_DIZZY = ['happy', 'playful', 'mad'];

// Lines for mood changes. Click and idle lines per mood live in speech.js.
const LINES = {
  dizzy: lineBag(['@_@ the world is spinning', 'whoa... wobbly...', 'which way is up?']),
  yawning: lineBag(['*yaaawn*', 'getting sleepy...', "think i'll find a nap spot"]),
  sleepy: lineBag(['zzz...', '*snore*', 'zzz... mm... starbits...']),
  wake: lineBag(["huh?! i'm up, i'm up!", 'whoa! good morning?', 'okay okay, no more naps']),
  roused: lineBag(["oh! hi, i'm awake", 'hm? oh, hi!', "i wasn't sleeping!"]),
  calmDown: lineBag(['hmph. fine.', "ok... i'm not mad anymore", 'we\'re good.']),
  cheerUp: lineBag(["ok, i'm feeling better!", 'i\'m all good now!', 'maybe next time!']),
  lonely: lineBag(['*sigh*... nobody wants to hang out', "it's kinda lonely down here...", "i'm fine. totally fine. *sniff*"]),
  lonelyCheered: lineBag(['hehe... thanks. i needed that', 'okay, i feel way better now!', "you do care! yay!"]),
  dizzyMad: lineBag(["hey!! i was already dizzy!", "not while i'm spinning! hmph!", "ugh, my head... that's it, i'm mad"]),
  cheerDone: lineBag(["okay, i'll let you work! you got this", 'phew! cheering is hard work', 'go team you! ...okay, break time']),
};

// ---- State ----
let moodTimer = null; // scheduler id: when the current timed mood ends
let moodEndsAt = null; // session seconds when that timer fires (for moodStatus / the debug label)
let lastInteraction = 0; // session seconds
let isNight = false;
const circle = { prevAngle: null, steps: [] }; // steps: { t, d } angle swept per tick
const shake = { t: 0, prev: null, lastDir: null, reversals: [] };

const center = (pet) => ({ x: pet.x + pet.size / 2, y: pet.y + pet.size / 2 });

// Top corners of the usable screen area (below a top taskbar, beside a side one).
// His nap spot: straight down onto the taskbar, but not too close to a screen edge: his dream
// cloud floats up and to his LEFT (behaviors/dream.js), and speech bubbles need room either side,
// so nothing gets pushed sideways by the edge.
const NAP_ROOM_LEFT = 140; // px kept clear on his left (the thought cloud)
const NAP_ROOM_RIGHT = 100; // px on his right
const SINK_SPEED = 150; // px/s: asleep somewhere else (dropped, thrown...) → he drifts down onto the taskbar
function napSpot(ctx) {
  const { pet } = ctx;
  const b = petBounds(ctx);
  const lo = Math.min(b.minX + NAP_ROOM_LEFT, b.maxX);
  const hi = Math.max(lo, b.maxX - NAP_ROOM_RIGHT);
  return { x: Math.max(lo, Math.min(hi, pet.x)), y: b.maxY };
}

// He only sleeps ON THE TASKBAR: asleep anywhere else (dropped or thrown while sleeping, put to
// sleep up high...) he slowly drifts down to his nap spot, still asleep.
function sinkToNapSpot(ctx, dt) {
  const { pet } = ctx;
  if (pet.mood !== 'sleepy' || pet.mode !== 'idle') return;
  const spot = napSpot(ctx);
  const dx = spot.x - pet.x;
  const dy = spot.y - pet.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.5) return;
  const step = Math.min(d, SINK_SPEED * dt);
  pet.x += (dx / d) * step;
  pet.y += (dy / d) * step;
}

const inShop = (ctx) => ctx.activeEvent?.() === 'shop';

// ---- Emotions switched off in Settings (see the header) ----
// pet.mood → the Settings emotion that controls it.
const MOOD_EMOTION = { dizzy: 'dizzy', yawning: 'asleep', sleepy: 'asleep', sad: 'sad', mad: 'mad', cheering: 'cheer' };
let emotionsOff = new Set();
/** Is this Settings emotion ('dizzy', 'asleep', 'sad', 'mad', 'cheer') switched on? */
export const emotionOn = (name) => !emotionsOff.has(name);
const moodAllowed = (mood) => !MOOD_EMOTION[mood] || emotionOn(MOOD_EMOTION[mood]);

function applyEmotionSettings(ctx, s) {
  emotionsOff = new Set(Array.isArray(s?.emotionsOff) ? s.emotionsOff : []);
  // Switched off while he's in it: that mood ends now.
  if (!moodAllowed(ctx.pet.mood)) {
    setMood(ctx, 'happy', 'emotion switched off');
    lastInteraction = ctx.clock.seconds; // a fresh minute before he can get bored again
  }
}

/** Switch mood. Returns false if it's already that mood (or not a real one), or if it's drowsy/asleep while he's in the shop. */
function setMood(ctx, mood, reason) {
  const { pet } = ctx;
  if (!MOODS[mood] || pet.mood === mood) return false;
  if (!moodAllowed(mood)) return false; // switched off in Settings → Emotions
  // In the shop (events/shop.js) he never gets drowsy or falls asleep, whatever asks for it
  // (bored, "user away", Feeling sleepy?...).
  if ((mood === 'yawning' || mood === 'sleepy') && inShop(ctx)) return false;
  const from = pet.mood;
  pet.mood = mood;
  if (mood !== 'sad') pet.sadKind = null; // (enter() sets it for sad)
  ctx.cancel(moodTimer);
  moodTimer = null;
  moodEndsAt = null;
  pet.goal = mood === 'yawning' ? napSpot(ctx) : null;
  ctx.log('mood', { from, to: mood, reason });
  return true;
}

function endIn(ctx, seconds, fn) {
  ctx.cancel(moodTimer);
  moodEndsAt = ctx.clock.seconds + seconds;
  moodTimer = ctx.after(seconds, () => {
    moodTimer = null;
    moodEndsAt = null;
    fn();
  }, `mood: ${ctx.pet.mood} ends`);
}

/**
 * What's coming next, for the debug label: { endsIn } seconds for timed moods (mad, playful,
 * dizzy), { yawnIn } seconds while happy, or {} for moods that end on an action.
 */
export function moodStatus(ctx) {
  const now = ctx.clock.seconds;
  if (moodEndsAt !== null) return { endsIn: Math.max(0, moodEndsAt - now) };
  if (ctx.pet.mood === 'happy') {
    return { yawnIn: Math.max(0, (isNight ? YAWN_AFTER_NIGHT : YAWN_AFTER) - (now - lastInteraction)) };
  }
  return {};
}

/** Enter a mood and arm its timer. Re-entering mad/playful restarts the timer. */
function enter(ctx, mood, reason) {
  if (!moodAllowed(mood)) return false; // switched off in Settings → Emotions
  const from = ctx.pet.mood;
  const changed = setMood(ctx, mood, reason);
  if (mood === 'mad') {
    endIn(ctx, MAD_FOR, () => {
      if (setMood(ctx, 'happy', 'calmed down')) chat(ctx, LINES.calmDown(), 2000, { wait: 4 });
    });
  } else if (mood === 'playful') {
    endIn(ctx, PLAYFUL_FOR, () => setMood(ctx, 'happy', 'played out'));
  } else if (mood === 'dizzy' && changed) {
    const back = from === 'playful' ? 'playful' : 'happy';
    endIn(ctx, DIZZY_FOR, () => enter(ctx, back, 'steady again'));
  } else if (mood === 'yawning' && changed) {
    chat(ctx, LINES.yawning(), 3000, { wait: 10 });
  } else if (mood === 'sad' && reason === 'lonely') {
    if (!changed) return false;
    ctx.pet.sadKind = 'lonely';
    chat(ctx, LINES.lonely(), 3000, { wait: 8 });
    // Nobody cheered him up: he gets over it and goes off for a nap.
    endIn(ctx, LONELY_FOR, () => {
      if (moodAllowed('yawning')) enter(ctx, 'yawning', 'napped off the lonely');
      else if (setMood(ctx, 'happy', 'got over the lonely')) lastInteraction = ctx.clock.seconds; // (asleep switched off)
    });
  } else if (mood === 'sad') {
    // A sulk (said no to a game) never replaces lonely: that one needs real cheering up.
    if (ctx.pet.sadKind === 'lonely') return false;
    ctx.pet.sadKind = 'sulk';
    endIn(ctx, SAD_FOR, () => {
      if (setMood(ctx, 'happy', 'cheered up')) chat(ctx, LINES.cheerUp(), 2500, { wait: 6 });
    });
  } else if (mood === 'cheering' && changed) {
    endIn(ctx, CHEER_FOR, () => {
      lastInteraction = ctx.clock.seconds; // (don't yawn the second the cheering ends)
      if (setMood(ctx, 'happy', 'done cheering')) chat(ctx, LINES.cheerDone(), 2500, { wait: 4 });
    });
  } else if (mood === 'sleepy' && changed) {
    chat(ctx, LINES.sleepy(), 3000, { wait: 5, ignoreQuiet: true });
  }
  return changed;
}

/**
 * For scripted events (../events/, e.g. tag): switch mood through the normal path, so it's
 * logged and timed like any other change (playful still wears off by itself, etc.).
 */
export function requestMood(ctx, mood, reason) {
  return enter(ctx, mood, reason);
}

function interacted(ctx, kind) {
  lastInteraction = ctx.clock.seconds;
  if (ctx.pet.mood === 'yawning' && setMood(ctx, 'happy', `woke: ${kind}`)) {
    chat(ctx, LINES.roused(), 2000, { wait: 3 });
  }
}

/**
 * Cheer a sad star up (petting, chatting, a game). Lonely gets a warmer thank-you; `line` false
 * when the caller says its own (the dialogue's `say`, a game's opening line).
 */
function cheerUp(ctx, how, line = true) {
  if (ctx.pet.mood !== 'sad') return false;
  const lonely = ctx.pet.sadKind === 'lonely';
  if (!setMood(ctx, 'happy', `cheered up: ${how}`)) return false;
  lastInteraction = ctx.clock.seconds; // a fresh minute before he can get bored again
  if (line) ctx.say((lonely ? LINES.lonelyCheered : LINES.cheerUp)(), 2500);
  return true;
}

function getDizzy(ctx, reason, sayLine) {
  if (!CAN_GET_DIZZY.includes(ctx.pet.mood)) return;
  if (enter(ctx, 'dizzy', reason) && sayLine) ctx.say(LINES.dizzy(), 2500);
}

// ---- Reacting to what happened (event log) ----
// pet.gameFocus (set by a game that ASKS you to poke / grab / throw / spin him, e.g. Starby Says):
// those interactions don't change his mood (no getting mad from pokes, playful from throws or dizzy
// from spins), they only count as "someone's here" (no yawning). The game is in charge of his mood.
const GAME_INTERACTIONS = ['click', 'grab', 'swat', 'toss', 'slingshot', 'impact', 'land', 'dizzy'];
let focusSeenAt = -Infinity; // session seconds of the last game-focus interaction

/**
 * Quick pokes so far (clicks within POKE_WINDOW), not counting any made during a pet.gameFocus game:
 * tapping him for Starby Says shouldn't make the first poke after it count as the 5th.
 * Used here (getting mad) and by speech.js (the poke warnings).
 */
export function recentPokes(ctx) {
  const window = Math.min(POKE_WINDOW, ctx.clock.seconds - focusSeenAt);
  return window > 0 ? ctx.events.count('click', window) : 0;
}

function onEntry(ctx, e) {
  const { pet } = ctx;
  if (pet.gameFocus && GAME_INTERACTIONS.includes(e.type)) {
    lastInteraction = ctx.clock.seconds;
    focusSeenAt = ctx.clock.seconds;
    return;
  }
  switch (e.type) {
    case 'click':
      interacted(ctx, 'click');
      // Focus mode (events/focus.js): clicks get a study line, never poke-anger. They don't count
      // toward pokes afterwards either (same trick as pet.gameFocus: recentPokes skips them).
      if (pet.mode === 'focus') {
        focusSeenAt = ctx.clock.seconds;
        if (pet.mood === 'sad') enter(ctx, 'happy', 'cheered up by a click');
        break;
      }
      // A click cheers a sulking star up (speech.js then answers it with a happy line). Lonely
      // needs more than a poke: speech.js answers with a lonely line hinting at a chat instead.
      if (pet.mood === 'sad') {
        if (pet.sadKind !== 'lonely') enter(ctx, 'happy', 'cheered up by a click');
      } else if (pet.mood === 'mad') enter(ctx, 'mad', 'poked again');
      else if (CAN_GET_MAD.includes(pet.mood) && recentPokes(ctx) >= POKES_TO_MAD) {
        enter(ctx, 'mad', 'poked'); // speech.js answers this click with a mad line
      }
      break;
    case 'grab':
      interacted(ctx, 'grab'); // a sleeping star stays asleep until shaken (see trackShake)
      break;
    case 'swat': // drag.js: tried to pick up a mad star; counts as another poke
      interacted(ctx, 'swat');
      if (pet.mood === 'mad') enter(ctx, 'mad', 'swatted');
      break;
    case 'toss':
    case 'slingshot': // slingshot.js: a slingshot counts as a throw ({ speed } on the same scale)
      // Thrown while asleep: wakes him up (then the throw counts like any other, so a real
      // throw also makes him playful).
      if (pet.mood === 'sleepy' && e.data.speed >= WAKE_THROW_SPEED && setMood(ctx, 'happy', 'thrown awake')) {
        ctx.say(LINES.wake(), 2500);
      }
      interacted(ctx, e.type);
      // Thrown while he's still dizzy: that's just mean. (mad also makes him swat the next grab.)
      if (pet.mood === 'dizzy' && e.data.speed >= PLAYFUL_SPEED) {
        if (enter(ctx, 'mad', 'thrown while dizzy')) ctx.say(LINES.dizzyMad(), 2500);
        break;
      }
      if (CAN_GET_PLAYFUL.includes(pet.mood) && e.data.speed >= PLAYFUL_SPEED) enter(ctx, 'playful', 'thrown');
      break;
    case 'impact': // drag.js: hit a screen edge during a throw { side, speed }
      interacted(ctx, 'impact');
      if (pet.mood === 'playful') enter(ctx, 'playful', 'hit the edge');
      break;
    case 'land':
      // Throws and slingshots both count. (Not when that last throw just made him mad: he stays mad.)
      if (pet.mood !== 'mad' && ctx.events.count('toss', DIZZY_TOSS_WINDOW) + ctx.events.count('slingshot', DIZZY_TOSS_WINDOW) >= DIZZY_TOSSES) {
        getDizzy(ctx, 'thrown too much', true);
      }
      break;
    case 'dizzy': // drag.js: spun 3+ turns; it already said its own dizzy line
      // Spun AGAIN while still dizzy → mad (this line replaces drag.js's dizzy one).
      if (pet.mood === 'dizzy') {
        if (enter(ctx, 'mad', 'spun while dizzy')) ctx.say(LINES.dizzyMad(), 2500);
        break;
      }
      getDizzy(ctx, 'spun', false);
      break;
    case 'event-start':
      // Playing a game together cheers a sad star right up (the game says its own lines).
      if (GAME_NAMES.has(e.data.name)) cheerUp(ctx, `game: ${e.data.name}`, false);
      break;
    case 'event-end': {
      const wins = STARBY_WINS[e.data.name];
      if (wins && wins.includes(e.data.result)) strikePose(ctx, 'spittle', SPITTLE_FOR); // he won!
      break;
    }
    case 'dance': // events/dance.js: dancing to a song keeps him busy (no yawning mid-playlist)
      lastInteraction = ctx.clock.seconds;
      break;
    case 'flinch':
      interacted(ctx, 'flinch');
      break;
    case 'starbits':
      if (e.data.delta > 0) interacted(ctx, 'starbits');
      break;
    case 'system':
      if (e.data.type === 'time-of-day') isNight = e.data.part === 'night';
      // (Not in focus mode, events/focus.js: he stays happy and still while you work.)
      if (e.data.type === 'idle' && pet.mood === 'happy' && pet.mode !== 'focus') enter(ctx, 'yawning', 'user away');
      // You're back (unlocked, or the PC woke up): wakes a yawning star.
      if (e.data.type === 'unlock' || e.data.type === 'wake') interacted(ctx, e.data.type);
      break;
    default:
      break;
  }
}

// ---- Cursor resting on him (checked per tick) ----
// A happy star turns playful after HOVER_FOR seconds; while the cursor stays, playful is kept
// topped up (refreshed once a second, so it doesn't wear off under your cursor).
let hoverSince = null;
let hoverRefreshedAt = 0;
function trackHover(ctx, now) {
  const { pet, cursor } = ctx;
  const free = pet.mode === 'idle' || pet.mode === 'walk' || pet.mode === 'follow';
  const over = free && cursor.x >= pet.x && cursor.x <= pet.x + pet.size
    && cursor.y >= pet.y && cursor.y <= pet.y + pet.size;
  if (!over) {
    hoverSince = null;
    return;
  }
  if (hoverSince === null) hoverSince = now;
  if (now - hoverSince < HOVER_FOR) return;
  if (pet.mood === 'happy') {
    enter(ctx, 'playful', 'hovered');
    hoverRefreshedAt = now;
  } else if (pet.mood === 'playful' && now - hoverRefreshedAt >= 1) {
    enter(ctx, 'playful', 'still hovered'); // restarts the playful timer
    hoverRefreshedAt = now;
  }
}

// ---- Petting: a slow back-and-forth rub over him (checked per tick) ----
let rubLastX = null;
let rubDir = 0;
const rubTurns = [];
let pettedAt = -Infinity;
function trackRub(ctx, now) {
  const { pet, cursor } = ctx;
  // 'focus' too (events/focus.js, standing still or strolling): it shows its own pet reaction
  // (sparkly eyes + a hop) on the 'petted' log entry, and his pet line only shows if "Talk to me"
  // is on (otherwise he's hushed).
  const free = pet.mode === 'idle' || pet.mode === 'walk' || pet.mode === 'follow' || pet.mode === 'fidget' || pet.mode === 'focus';
  const over = free && pet.mood !== 'sleepy' && cursor.x >= pet.x && cursor.x <= pet.x + pet.size
    && cursor.y >= pet.y && cursor.y <= pet.y + pet.size;
  if (!over) { rubLastX = null; rubDir = 0; return; }
  if (rubLastX !== null) {
    const dx = cursor.x - rubLastX;
    const speed = Math.abs(dx) / TICK_DT;
    const dir = Math.sign(dx);
    if (dir && speed >= RUB_SPEED[0] && speed <= RUB_SPEED[1]) {
      if (rubDir && dir !== rubDir) rubTurns.push(now);
      rubDir = dir;
    }
  }
  rubLastX = cursor.x;
  while (rubTurns.length && now - rubTurns[0] > RUB_WINDOW) rubTurns.shift();
  if (rubTurns.length < RUB_TURNS || now - pettedAt < PET_COOLDOWN) return;
  rubTurns.length = 0;
  pettedAt = now;
  if (pet.mood === 'mad') setMood(ctx, 'happy', 'petted'); // pets fix grumpiness
  // ...and sadness (lonely too): a thank-you instead of the usual pet line.
  if (pet.mood === 'sad') {
    cheerUp(ctx, 'petted');
    strikePose(ctx, 'glistening', 1.8);
    ctx.log('petted', {});
    return;
  }
  strikePose(ctx, 'glistening', 1.8);
  if (!isJumping() && (pet.mode === 'idle' || pet.mode === 'walk')) startJump({ height: 0.12 * pet.size, air: 0.3 });
  ctx.say(PET_LINES(), 2200);
  ctx.log('petted', {});
}

// ---- Cursor circling him (checked per tick) ----
function trackCircle(ctx, now) {
  const { pet, cursor } = ctx;
  const c = center(pet);
  const dx = cursor.x - c.x;
  const dy = cursor.y - c.y;
  const r = Math.hypot(dx, dy);
  const watching = CAN_GET_DIZZY.includes(pet.mood) && pet.mode !== 'drag' && pet.mode !== 'toss';
  if (cursor.x < -1000 || !watching || r > CIRCLE_RADIUS || r < pet.size * CIRCLE_CLEAR) {
    circle.prevAngle = null;
    circle.steps = [];
    return;
  }
  const a = Math.atan2(dy, dx);
  if (circle.prevAngle !== null) {
    let d = a - circle.prevAngle;
    if (d > Math.PI) d -= TAU; // take the short way round
    else if (d < -Math.PI) d += TAU;
    circle.steps.push({ t: now, d });
  }
  circle.prevAngle = a;
  circle.steps = circle.steps.filter((s) => now - s.t <= CIRCLE_WINDOW);
  const swept = circle.steps.reduce((sum, s) => sum + s.d, 0); // signed: back-and-forth cancels out
  if (Math.abs(swept) >= CIRCLE_TURNS * TAU) {
    circle.steps = [];
    getDizzy(ctx, 'cursor circles', true);
  }
}

// ---- Shaking a sleeping star awake (checked per frame: shakes are too fast for ticks) ----
function trackShake(ctx, dt) {
  const { pet, cursor } = ctx;
  shake.t += dt;
  if (pet.mood !== 'sleepy' || pet.mode !== 'drag' || dt <= 0) {
    shake.prev = null;
    shake.lastDir = null;
    shake.reversals = [];
    return;
  }
  if (shake.prev) {
    const vx = (cursor.x - shake.prev.x) / dt;
    const vy = (cursor.y - shake.prev.y) / dt;
    const speed = Math.hypot(vx, vy);
    if (speed >= SHAKE_SPEED) {
      const dir = { x: vx / speed, y: vy / speed };
      // A fast stroke heading back the way the last fast stroke came = one shake reversal.
      if (shake.lastDir && dir.x * shake.lastDir.x + dir.y * shake.lastDir.y < -0.3) shake.reversals.push(shake.t);
      shake.lastDir = dir;
    }
  }
  shake.prev = { x: cursor.x, y: cursor.y };
  shake.reversals = shake.reversals.filter((t) => shake.t - t <= SHAKE_WINDOW);
  if (shake.reversals.length >= SHAKE_REVERSALS) {
    shake.reversals = [];
    if (setMood(ctx, 'happy', 'shaken awake')) {
      lastInteraction = ctx.clock.seconds;
      ctx.say(LINES.wake(), 2500); // answers the user, so instant
    }
  }
}

// ---- Face ----
// pet.face picks the PNG frames (../frames.js). First match wins:
//   sleepy (even while held: he dangles asleep) > dragged (held) > dizzy > yawning > mad >
//   sad (shown with the mad frames: grumpy, not truly mad) > dancing (events/dance.js) >
//   playful (mood, mid-throw, or tag) >
//   up (an event wants him to look up, e.g. a star shower) > talking >
//   up / down (cursor right above / below him) > left / right (walking that way) >
//   glistening / wink / spittle (a random moment now and then; spittle is rare) > happy.
// Spittle (frames.js: the team's spittle.gif, an excited spit-laugh) also plays as a pose when
// Starby WINS a game (STARBY_WINS below, read from 'event-end').
// Everything after "playful" only happens in his normal (happy) mood.
const MOVE_SPEED = 20; // px/s sideways before he counts as walking left/right
const LOOK_RANGE = 220; // px: cursor this far above/below (at most) makes him look up/down
const LOOK_SIDE = 0.6; // ...and within this many star-widths sideways of his middle
const LOOK_MIN = 0.45; // ...but not right on top of him (star-heights)
const FLOURISH_EVERY = [15, 35]; // seconds between random glistening/wink moments
const GLISTEN_CHANCE = 0.6; // otherwise a wink
const GLISTEN_FOR = 2.4; // seconds
const WINK_FOR = 0.7;
const SPITTLE_CHANCE = 0.08; // of each random flourish (~once every 5 min of standing around)
const SPITTLE_FOR = 1.92; // seconds: the GIF's 12 frames x 80ms, twice
// Game results where Starby won ('event-end' { name, result }) → spittle laugh.
const STARBY_WINS = {
  tag: ['star-won'], // you didn't tag him in time
  pong: ['missed'], // you missed him (endless pong)
  'hide-seek': ['star-won'], // you didn't find him
  'starby-says': ['lost'], // you fell for it / were too slow
  catch: ['out'], // you missed him too many times
  volleyball: ['missed'], // the ball landed on your side
  runner: ['hit'], // an asteroid got him (he still laughs: it was fun)
};

let lastX = null;
let moveVX = 0; // smoothed sideways speed while walking, px/s
let flourish = null; // { face, until } for a random glistening/wink moment
let nextFlourishAt = 0;
let pose = null; // { face, until }: a deliberate pose (e.g. a wink for a screenshot), see strikePose

/**
 * Strike a pose: show `face` (a frames.js face, e.g. 'wink') for `seconds`, over talking,
 * looking and walking faces (moods like mad/asleep/dizzy still win). For reactions like
 * "say cheese!" when you take a screenshot.
 */
export function strikePose(ctx, face, seconds) {
  pose = { face, until: ctx.clock.seconds + seconds };
  ctx.log('pose', { face });
}

function cursorAboveOrBelow(ctx) {
  const { pet, cursor } = ctx;
  if (cursor.x < -1000) return null;
  const c = center(pet);
  const dx = cursor.x - c.x;
  const dy = cursor.y - c.y;
  if (Math.abs(dx) > pet.size * LOOK_SIDE) return null;
  if (Math.abs(dy) < pet.size * LOOK_MIN || Math.abs(dy) > LOOK_RANGE) return null;
  return dy < 0 ? 'up' : 'down';
}

function trackMovement(ctx, dt) {
  const { pet } = ctx;
  const walking = pet.mode === 'walk' || pet.mode === 'follow' || pet.mode === 'flee';
  const vx = lastX !== null && dt > 0 ? (pet.x - lastX) / dt : 0;
  lastX = pet.x;
  moveVX = walking ? moveVX + (vx - moveVX) * Math.min(1, dt * 10) : 0;
}

// Moods whose own face stays on while he's being carried (every mood except happy / playful; mad
// can't be carried, sleepy is handled before this).
const HELD_KEEPS_FACE = new Set(['dizzy', 'yawning', 'sad', 'cheering', 'mad']);

function faceFor(ctx) {
  const { pet } = ctx;
  if (pet.mood === 'sleepy') return 'sleepy';
  // Held by the player: his face shows how he FEELS (dizzy, sad, drowsy, cheering keep their own
  // face while you carry him). Only happy and playful use the carried face ('dragged'). (Mad can't
  // be picked up at all: he swats your hand away, drag.js.)
  if (pet.mode === 'drag') return HELD_KEEPS_FACE.has(pet.mood) ? pet.mood : 'dragged';
  // An event can ask for a specific face for a moment (e.g. catch: 'left' while he walks back).
  if (pet.faceOverride) return pet.faceOverride;
  if (pet.mood === 'dizzy' || pet.mood === 'yawning' || pet.mood === 'mad' || pet.mood === 'sad') return pet.mood;
  if (pose && ctx.clock.seconds < pose.until) return pose.face; // strikePose (e.g. screenshot wink)
  if (pet.mood === 'cheering') return 'cheering'; // pom-poms stay in hand while he talks / walks
  if (pet.mode === 'dance') return 'dancing'; // events/dance.js (only runs while happy/playful)
  if (pet.mood === 'playful' || pet.mode === 'toss' || pet.mode === 'tag') return 'playful';
  if (pet.lookUp) return 'up';
  if (ctx.isSpeaking()) return 'talking';
  const look = cursorAboveOrBelow(ctx);
  if (look) return look;
  if (Math.abs(moveVX) >= MOVE_SPEED) return moveVX < 0 ? 'left' : 'right';
  if (flourish && ctx.clock.seconds < flourish.until) return flourish.face;
  return 'happy';
}

// Now and then, while he's just standing there happy: a sparkly-eyed glistening moment or a wink.
function maybeFlourish(ctx, now) {
  if (now < nextFlourishAt) return;
  nextFlourishAt = now + FLOURISH_EVERY[0] + Math.random() * (FLOURISH_EVERY[1] - FLOURISH_EVERY[0]);
  if (ctx.pet.face !== 'happy') return; // busy: skip this one
  if (Math.random() < SPITTLE_CHANCE) {
    flourish = { face: 'spittle', until: now + SPITTLE_FOR }; // rare: a little spit-laugh
  } else {
    const glisten = Math.random() < GLISTEN_CHANCE;
    flourish = { face: glisten ? 'glistening' : 'wink', until: now + (glisten ? GLISTEN_FOR : WINK_FOR) };
  }
  ctx.log('flourish', { face: flourish.face });
}

export default {
  name: 'mood',

  init(ctx) {
    const { pet } = ctx;
    pet.mood = 'happy';
    pet.face = 'happy';
    // Asleep = no talking at all (his dreams still show: behaviors/dream.js). Waking up changes
    // the mood BEFORE the wake-up line, so "huh? i'm up!" still shows.
    // Also silent once his goodbye line is up (behaviors/goodbye.js: nothing may talk over it).
    setSpeechGate(() => pet.mood === 'sleepy' || pet.goodbyeSaid === true);
    pet.goal = null;
    lastInteraction = ctx.clock.seconds;
    nextFlourishAt = ctx.clock.seconds + FLOURISH_EVERY[0];
    ctx.events.onEntry((e) => onEntry(ctx, e));
    ctx.api.getSettings?.().then((s) => applyEmotionSettings(ctx, s)).catch(() => {});
    ctx.api.onSettingsChanged?.((s) => applyEmotionSettings(ctx, s));

    // DevTools: starby.setMood('sleepy'), starby.mood()
    if (typeof window !== 'undefined' && window.starby) {
      window.starby.setMood = (mood) => {
        if (!MOODS[mood]) return `unknown mood; try: ${Object.keys(MOODS).join(', ')}`;
        lastInteraction = ctx.clock.seconds; // restart the 2-min yawn clock too
        enter(ctx, mood, 'devtools');
        return pet.mood;
      };
      window.starby.mood = () => ({ mood: pet.mood, sadKind: pet.sadKind, face: pet.face, goal: pet.goal });
      // starby.lonely(): straight into lonely-sad (setMood('sad') gives the short sulk).
      window.starby.lonely = () => {
        if (pet.mood === 'sad') setMood(ctx, 'happy', 'devtools reset');
        enter(ctx, 'sad', 'lonely');
        return pet.sadKind;
      };
      // Dialogue → "What's wrong?" branch (../dialogue/tree.js) ends with 'starby:cheerUp': the
      // answer's own `say` is his thank-you, so no extra line here.
      window.starby.cheerUp = () => (cheerUp(ctx, 'chatted', false) ? 'happy' : pet.mood);
      // Dialogue → Settings → "feeling sleepy?": "yeah..." and straight into the sleepy walk to his nap spot on
      // the taskbar (no waiting for a random rest first); he falls asleep when he gets there.
      window.starby.getSleepy = () => {
        if (pet.mood === 'sleepy') return 'already asleep';
        const active = ctx.activeEvent();
        if (active === 'intro' || active === 'goodbye' || active === 'shop') return 'not now'; // (never asleep in the shop)
        if (active) ctx.stopEvent('feeling sleepy');
        if (pet.mode === 'drag' || pet.mode === 'toss') return 'being held';
        if (!moodAllowed('yawning')) { ctx.say("nah, i'm wide awake!", 2500); return 'asleep is off'; } // Settings → Emotions
        ctx.say(['yeah... *yawn*', 'yeah... kinda...', 'mmm... yeah... nap time'][Math.floor(Math.random() * 3)], 2500);
        setMood(ctx, 'yawning', 'feeling sleepy (settings)'); // sets pet.goal = his nap spot
        const [lo, hi] = CORNER_WALK_SPEED;
        Object.assign(pet, {
          targetX: pet.goal.x, targetY: pet.goal.y, walkSpeed: lo + Math.random() * (hi - lo), walkKind: 'to-corner', mode: 'walk',
        });
        return 'sleepy';
      };
      // starby.flourish('wink') / starby.flourish('glistening') to see one right now
      window.starby.flourish = (face = 'glistening') => {
        flourish = { face, until: ctx.clock.seconds + (face === 'wink' ? WINK_FOR : GLISTEN_FOR) };
        return face;
      };
    }
  },

  onTick(ctx) {
    const { pet, cursor } = ctx;
    const now = ctx.clock.seconds;

    const c = center(pet);
    if (cursor.x > -1000 && pet.mode !== 'drag' && Math.hypot(cursor.x - c.x, cursor.y - c.y) < NEAR_RADIUS) {
      interacted(ctx, 'cursor');
    }
    trackHover(ctx, now);
    trackCircle(ctx, now);
    trackRub(ctx, now);
    maybeFlourish(ctx, now);
    // Shopping counts as being with him: the yawn clock starts over when the shop closes.
    if (inShop(ctx)) lastInteraction = now;

    const relaxed = pet.mode === 'idle' || pet.mode === 'walk';
    if (pet.mood === 'happy' && relaxed && now - lastInteraction >= (isNight ? YAWN_AFTER_NIGHT : YAWN_AFTER)) {
      // Bored: usually sleepy, sometimes lonely-sad instead. (Settings → Emotions: with asleep off
      // only the lonely chance is left; with both off he just stays happy. Either way the minute
      // starts over, so this doesn't re-roll every tick.)
      const sadChance = isNight ? SAD_INSTEAD_CHANCE_NIGHT : SAD_INSTEAD_CHANCE;
      if (Math.random() < sadChance) enter(ctx, 'sad', 'lonely');
      else enter(ctx, 'yawning', isNight ? 'bored (night)' : 'bored');
      if (pet.mood === 'happy') lastInteraction = now;
    }
    if (pet.mood === 'yawning' && pet.goal && pet.mode === 'idle'
      && Math.hypot(pet.x - pet.goal.x, pet.y - pet.goal.y) <= CORNER_REACHED) {
      enter(ctx, 'sleepy', 'reached corner');
    }
  },

  update(ctx, dt) {
    trackShake(ctx, dt);
    trackMovement(ctx, dt);
    sinkToNapSpot(ctx, dt);
    ctx.pet.face = faceFor(ctx);
  },
};
