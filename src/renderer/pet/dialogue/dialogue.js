// THE DIALOGUE: right-click Starby and he talks to you. His line goes in a box above his head,
// and the answers burst out of him into a horseshoe of boxes around him (3 down each side; an odd
// last answer sits centered under him). What he says and the answers live in ./tree.js (plain
// data, at most MAX_OPTIONS answers per node); this file shows them and runs the one you pick.
//
//   right-click him   if he's too close to an edge for everything to fit, he first slides away
//                     from it (quickly), then the boxes burst out. Right-click again closes it.
//   pick an answer    the other boxes snap back into him; the picked one pops. If it opens another
//                     menu, the new boxes burst out FROM the picked box into a fresh horseshoe.
//   while it's open   he's frozen in place (see FROZEN WHILE ASKING below), in the middle of his answers.
//                     In focus mode he's HELD (pet.dialogueHold): events/focus.js lets go of him, so he
//                     flies out of his corner like at any edge, and flies back when it closes.
//   it closes when    you pick an answer that ends it, he's picked up, an event takes over, or
//                     you leave it alone for AUTO_CLOSE seconds (the cursor over a box keeps it open)
//   click away        a left or right click anywhere that isn't a box (or Starby) cancels it: the
//                     boxes snap back into him. The pet window is normally click-through (clicks go
//                     to the desktop), so while a menu is open a transparent full-screen CATCHER sits
//                     behind him and the boxes and click-through is pinned off (ctx.setPinned). That
//                     click only dismisses the menu (like any popup menu); after it, clicks go
//                     through to the desktop again. His line's talkbox isn't a button: clicking it
//                     counts as clicking away.
//   one talkbox       while it's open it holds his speech (../talkbox.js takeSpeech): the speech bubble
//                     he had up goes away as it opens, and any new line he says replaces his line
//                     here (a little pop) instead of stacking a second bubble on top.
//
// LOOK: the answers match the shop / settings windows; his line is a real speech bubble.
//   his line    a talkbox (../talkbox.js: the team's speech bubble art, sized and squished to fit,
//               boiling frame 1 ↔ 2), tail pointing down at him, dark brown text, so it stands
//               apart from the yellow answers. Same bubbles as all his other speech (../bubble.js).
//               Until the art has loaded (a moment after launch) he uses the purple box below.
//   answers     button-idle.png → button-hover.png on hover as a CSS border-image (keeps the
//               hand-drawn edge the same thickness at any size), a small grow on hover
//               (border-image keeps the hand-drawn edge the same thickness at any size)
//   text        Sour Gummy in the shop's yellow (#ffe8a3)
//   boil        frames wobble slightly like hand-drawn animation: an SVG noise displacement
//               filter on the frame art only (text stays crisp), cycling BOIL_SEEDS patterns every
//               BOIL_EVERY ms while anything is showing. Code-only: no new art, PNGs unchanged.
// Every box has the `hit` class, so click-through switches off only over the boxes themselves
// (../clickThrough.js); the gaps between them stay click-through.
// Run by events/index.js as a helper (init / watch / watchFrame).
// EVENT MENUS: events show their choices the same way (talkbox line + burst horseshoe + boil):
//   showMenu(ctx, { line, options: [{ label, onPick }], onCancel })   e.g. "wanna play pong?" [Yes!] [No]
//   setMenuLine(ctx, text)                                   update his line (e.g. a countdown)
//   closeMenu(ctx)                                           take it away (the event ended / timed out)
// An event menu doesn't auto-close (the event has its own timer), closes when the event ends, and
// ignores right-clicks.
// FROZEN WHILE ASKING (every question: the right-click dialogue AND event menus): the moment a
// question opens, he FREEZES (pet.freeze; pet.js holds him still after everything else has moved
// him each frame, so a waiting bounce or an idle bob can't nudge him), his hop / squash / tilt
// settle, and only then (FREEZE_LEAD_MS later) do the boxes pop out, centered on him. Too close to
// an edge for the boxes to fit around him? He slides away from it first (event menus too), so he's
// always in the middle of his answers. He unfreezes when the question closes.
// Pass onCancel to let a click away cancel it (called after the boxes go back); without it the
// menu doesn't catch clicks at all (they go through to the desktop).
// Used by events/invite.js and events/constellation.js (the star quiz).
// DevTools: starby.dialogue() opens it, starby.dialogue('settings') opens a node directly.
import { TREE } from './tree.js';
import { requestGame } from '../events/games.js';
import { strikePose, requestMood } from '../behaviors/mood.js';
import { burstStarbits } from '../behaviors/starbits.js';
import { tellChatSecret } from '../events/secret.js';
import { TICK_SECONDS } from '../core/clock.js';
import { createTalkbox, loadTalkbox, talkboxReady, takeSpeech, releaseSpeech, onSpeechBubbleShown } from '../talkbox.js';
import { SPEECH_SIZE } from '../bubble.js';
import { sfx } from '../../shared/sfx.js';
import { menuScale, chatScale, fontScale } from '../uiScale.js';
import { fillName } from '../userName.js';
import { cancelJump } from '../behaviors/motion.js';

// ---- Tuning ----
export const MAX_OPTIONS = 7; // answers per node (tree.js keeps to this; extras are dropped). 7 = 3 rows of
// pairs + one centered under him (layout handles any count; raised from 6 for Action games' 6th game)
// (Sizes were made 33% bigger at the team's request.)
const GAP = 18; // px between Starby and the side boxes
const ROW_GAP = 12; // px between rows of boxes
const FAN = 16; // px each higher row sits further out (the horseshoe opens upward)
const SAY_GAP = 4; // px between his line's tail tip and his head (or the top boxes)
const EDGE = 10; // px kept clear of the usable screen's edges
const AUTO_CLOSE = 20; // seconds with no hover before it closes on its own
const SECRET_CLICKS = 3; // Shift+right-clicks in a row that open the hidden developer menu
const SECRET_GAP = 1.5; // seconds allowed between them
let secretClicks = 0;
let lastSecretAt = -Infinity;
const ROOM_SPEED = 18; // how snappily he slides away from an edge (approach rate)
const ROOM_MAX_MS = 450; // ...and the longest that may take before the boxes burst anyway
const FREEZE_LEAD_MS = 180; // he freezes and settles this long BEFORE a question's boxes pop out
const IN_MS = 230; // burst out: each box flies to its spot with a little overshoot
const STAGGER_MS = 28; // ...one after another
const OUT_MS = 150; // unpicked boxes snapping back into him
const POP_MS = 170; // the picked box popping
const SAY_MS = 200; // speech box popping up
const POSE_FOR = 1.4; // seconds a node's `pose` face shows (unless it says otherwise)
const ASSETS = '../../../assets'; // relative to src/renderer/pet/index.html
const BOIL_EVERY = 140; // ms per boil step (~7 fps, the classic hand-drawn boil rate)
const BOIL_SEEDS = [3, 11, 27];
const BOIL_STRENGTH = 2.6; // px the frame edges wobble (keep it subtle)
const BOIL_GRAIN = 0.04; // noise frequency: lower = broader, gentler waves
// The button art (1871×687) has ~55px of empty margin, then the hand-drawn border, then the flat
// fill from ~120px in: slice there, so the edges keep their look and the fill stretches.
const SLICE = 120;
// His line in the dialogue: the SAME text size, wrap width and padding as his left-click speech
// bubble (../bubble.js SPEECH_SIZE), so both look equally big. (Was 21px / 280px / 16×9 padding,
// bigger than the speech bubble.) Both are then scaled by Chat size + Font size.
const TALK_FONT = SPEECH_SIZE.fontSize; // px
const TALK_MAX = SPEECH_SIZE.maxText; // px: his line wraps past this
// Chat stage directions (tree.js `spin`, `more`, answer-less nodes):
const SPIN_TURN_S = 0.32; // seconds per quick spin (2 spins = 0.64s...)
const SPIN_LEAD_S = 0.35; // his line shows this long before he starts spinning
const BEAT_HOLD_S = 0.6; // after a node's last spin, before it closes / the answers burst
// pet.js FREEZE_SETTLE (1/s): applyFreeze eases pet.freeze.rotation back to 0 every frame AFTER
// watchFrame runs, so a spin pre-scales the angle by exactly that much to land where it should.
// (If pet.js changes its value, a spin just looks a little softer mid-turn; it still ends upright.)
const FREEZE_SETTLE = 30;
// How long a line stays up before the next one replaces it (tree.js `more`), in seconds.
const readFor = (text) => Math.max(1.6, Math.min(5, 0.9 + 0.055 * String(text).length));

// Events and what a right-click does during them.
// hoop-shot: right-drag is its slingshot (hoopShot.js also swallows right-clicks while it runs).
const IGNORE = ['intro', 'shop', 'hoop-shot']; // nothing: the launch animation / he's in the shop window
const SNAP_OUT = ['dance', 'invite']; // stop it, then talk normally
const CALM = ['focus', 'hush']; // talk normally, the event keeps going (he stays parked/quiet)
const HOLD = ['focus']; // ...and these let the dialogue move him while it's open (pet.dialogueHold)
// anything else (games, sky events) → the 'busy' node: keep going, or stop it

// ---- State ----
let root = null; // container for everything (holds the --boil variable)
let say = null; // { el, textEl, w, h, slot, kind, start, dur }
let boxes = []; // { el, option, w, h, slot, from, kind, start, dur }
let ext = null; // how far the whole layout reaches from his middle: { left, right, top, bottom }
let open = null; // { id, event }: node showing, and the event running when it opened
let room = null; // { x, y, until }: sliding him away from an edge before the burst
let froze = false; // we put him in 'dialogue' mode (and must hand him back)
// px from his middle the side boxes must stay clear of, on BOTH sides (so he stays centered):
// an event menu's `clearX`, e.g. events/friend.js keeps the boxes off the friend holding his hand.
let sideClear = 0;
let quietFor = 0;
let boilTimer = null;
let ctxRef = null;
let catcher = null; // full-screen click catcher behind the boxes (see 'click away' above)
let catching = false;
let armed = null; // the box (or 'away' = the catcher) pressed and not released yet
// A node's stage directions, played before its answers burst (see playStage):
// { steps: [{ kind: 'line'|'spin', ... }], i, nextAt, node, sayPopped }
let stage = null;
let spin = null; // { start, dur, turns } (ms): spinning him on the spot while frozen
// While open, his ctx.say lines land here (replacing his line) instead of a second bubble.
const takeLine = (text) => { if (ctxRef && open && say) replaceLine(ctxRef, text, true); };
// While an EVENT menu is open (the star quiz's question, a game invite) his line belongs to the event:
// other speech (click replies, system reactions, chatter...) is dropped instead of replacing the
// question. The event changes its own line with setMenuLine, and says its result after closeMenu.
const dropLine = () => {};
let boilStep = 0;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutBack = (p, k = 1.5) => 1 + (k + 1) * (p - 1) ** 3 + k * (p - 1) ** 2;
const easeIn = (p) => p * p * p;
// His standing middle (ignores hops/bob, so the boxes don't bounce when he does, e.g. invites).
const centerOf = (pet) => ({ x: pet.x + pet.size / 2, y: pet.y + pet.size / 2 });

// ---- Styles + boil filters ----
function injectStyles() {
  if (document.getElementById('dialogue-styles')) return;
  const style = document.createElement('style');
  style.id = 'dialogue-styles';
  style.textContent = `
    @font-face {
      font-family: 'Sour Gummy';
      src: local('Sour Gummy'), url('${ASSETS}/fonts/SourGummy.ttf') format('truetype');
      font-weight: 100 900;
      font-display: swap;
    }
    .dlg-root {
      --dialogue-yellow: #ffe8a3; /* shop.css --yellow */
      position: absolute; left: 0; top: 0; width: 0; height: 0; pointer-events: none;
      font-family: 'Sour Gummy', 'Segoe UI', system-ui, sans-serif; color: var(--dialogue-yellow);
    }
    .dlg-catcher { position: fixed; inset: 0; display: none; background: transparent; }
    .dlg-slot {
      /* max-content: the root is 0 wide, so without it text would wrap at every word. */
      position: absolute; left: 0; top: 0; width: max-content; opacity: 0; pointer-events: none;
      transform-origin: 50% 50%; will-change: transform, opacity;
      filter: drop-shadow(0 3px 5px rgba(0, 0, 0, 0.28));
    }
    .dlg-say {
      max-width: calc(320px * var(--font-scale, 1)); padding: 17px 24px 19px; isolation: isolate; text-align: center; text-transform: lowercase;
      font-size: calc(20px * var(--font-scale, 1)); font-weight: 700; line-height: 1.25; transform-origin: 50% 100%;
    }
    .dlg-frame {
      position: absolute; inset: 0; z-index: -1; pointer-events: none;
      border: 16px solid transparent;
      border-image: url('${ASSETS}/menuIcons/button-hover.png') ${SLICE} fill / 16px stretch;
      filter: var(--boil, none);
    }
    .dialogue-option {
      position: relative; isolation: isolate; display: block; cursor: pointer;
      border: 0; background: none; margin: 0; padding: 12px 21px 13px;
      font: inherit; font-size: calc(18.5px * var(--font-scale, 1)); font-weight: 700; color: var(--dialogue-yellow);
      text-align: center; white-space: nowrap; transition: transform 110ms ease-out;
      text-transform: lowercase; /* every choice is lowercase (tree, invites, quiz answers) */
    }
    .dialogue-option::before {
      content: ''; position: absolute; inset: 0; z-index: -1; pointer-events: none;
      border: 12px solid transparent;
      border-image: url('${ASSETS}/menuIcons/button-idle.png') ${SLICE} fill / 12px stretch;
      filter: var(--boil, none);
    }
    .dialogue-option:hover { transform: scale(1.06); }
    .dialogue-option:hover::before { border-image-source: url('${ASSETS}/menuIcons/button-hover.png'); }
  `;
  document.head.appendChild(style);
  // Load both button images now, so the first hover doesn't flash while one loads.
  for (const f of ['button-idle', 'button-hover']) new Image().src = `${ASSETS}/menuIcons/${f}.png`;
}

function injectBoilFilters() {
  if (document.getElementById('dialogue-boil-filters')) return;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'dialogue-boil-filters';
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  svg.innerHTML = BOIL_SEEDS.map((seed, i) => `
    <filter id="dialogue-boil-${i}" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency="${BOIL_GRAIN}" numOctaves="2" seed="${seed}" result="noise" />
      <feDisplacementMap in="SourceGraphic" in2="noise" scale="${BOIL_STRENGTH}" xChannelSelector="R" yChannelSelector="G" />
    </filter>`).join('');
  document.body.appendChild(svg);
}

function startBoil() {
  if (boilTimer) return;
  const step = () => {
    boilStep = (boilStep + 1) % BOIL_SEEDS.length;
    root?.style.setProperty('--boil', `url(#dialogue-boil-${boilStep})`); // answers: noise boil
  };
  step();
  boilTimer = setInterval(step, BOIL_EVERY);
}

function stopBoil() {
  clearInterval(boilTimer);
  boilTimer = null;
}

function build(ctx) {
  injectStyles();
  injectBoilFilters();
  root = document.createElement('div');
  root.className = 'dlg-root';
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  ctx.stage.appendChild(root);
  // Behind everything on the stage (Starby and the boxes stay clickable above it).
  catcher = document.createElement('div');
  catcher.className = 'dlg-catcher hit';
  // Click away = cancel, on the RELEASE (see the answer buttons for why).
  catcher.addEventListener('mousedown', (e) => {
    if (e.button === 0 || e.button === 2) armed = 'away';
  });
  catcher.addEventListener('mouseup', (e) => {
    const was = armed;
    armed = null;
    if ((e.button === 0 || e.button === 2) && was === 'away') cancel(ctx);
  });
  catcher.addEventListener('contextmenu', (e) => e.preventDefault());
  ctx.stage.insertBefore(catcher, ctx.stage.firstChild);
}

// Catch clicks everywhere (on) / hand them back to the desktop (off).
function setCatching(ctx, on) {
  if (catching === on) return;
  catching = on;
  if (catcher) catcher.style.display = on ? 'block' : 'none';
  ctx.setPinned?.(on, 'menu'); // its own pin owner (clickThrough.js): drags can't unpin it
  if (!on && ctx.cursor && ctx.cursor.x > -1000) {
    // Re-check click-through for where the cursor is now (clickThrough.js does it on mousemove).
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: ctx.cursor.x, clientY: ctx.cursor.y }));
  }
}

// Clicked away: the boxes go back into him.
function cancel(ctx) {
  if (!open) return;
  const onCancel = open.onCancel;
  ctx.log('dialogue-cancel', { node: open.id });
  close(ctx);
  onCancel?.();
}

// ---- Layout (offsets from his middle) ----
// Horseshoe: answers alternate left, right, left, right... top to bottom, the upper rows a little
// further out; an odd last answer goes centered under him. The speech box sits above it all.
function layout(ctx) {
  const S = ctx.pet.size;
  const n = boxes.length;
  const pairs = Math.floor(n / 2);
  const H = Math.max(0, ...boxes.map((b) => b.h));
  const rowStep = H + ROW_GAP;
  // His line sits right on his head (tail tip SAY_GAP above it), shifted so the tail points at him.
  // Any row of boxes at the same height as that bubble moves out sideways to clear it (the top of the
  // horseshoe just opens wider), so the bubble never has to float up above the boxes.
  const sx = (0.5 - say.tailFrac) * say.w;
  const sayBottom = -S / 2 - SAY_GAP;
  const sayTop = sayBottom - say.h;
  const clear = Math.abs(sx) + say.w / 2 + 8; // boxes beside the bubble start past this
  for (let i = 0; i < pairs * 2; i++) {
    const b = boxes[i];
    const row = Math.floor(i / 2);
    const side = i % 2 ? 1 : -1;
    const y = (row - (pairs - 1) / 2) * rowStep;
    let out = Math.max(S / 2, sideClear) + GAP + (pairs - 1 - row) * FAN;
    if (y - b.h / 2 < sayBottom && y + b.h / 2 > sayTop) out = Math.max(out, clear);
    b.slot = { x: side * (out + b.w / 2), y };
  }
  if (n % 2) {
    const b = boxes[n - 1];
    const lastRowY = pairs ? ((pairs - 1) / 2) * rowStep : 0;
    b.slot = { x: 0, y: Math.max(S / 2 + ROW_GAP + b.h / 2, pairs ? lastRowY + rowStep : 0) };
  }
  let left = S / 2; let right = S / 2; let top = -S / 2; let bottom = S / 2;
  for (const b of boxes) {
    left = Math.max(left, b.w / 2 - b.slot.x);
    right = Math.max(right, b.slot.x + b.w / 2);
    top = Math.min(top, b.slot.y - b.h / 2);
    bottom = Math.max(bottom, b.slot.y + b.h / 2);
  }
  say.slot = { x: sx, y: sayBottom - say.h / 2 };
  top = Math.min(top, sayTop);
  left = Math.max(left, say.w / 2 - say.slot.x);
  right = Math.max(right, say.slot.x + say.w / 2);
  ext = { left, right, top: -top, bottom };
}

// Answers never cover him (layout keeps every box outside his body) and never run off the screen:
// fitCenter slides him so the whole horseshoe fits, but if it's simply WIDER than the screen
// (long labels, a big Menu size, a small display), sliding can't help. Then the boxes reaching too
// far get a max width so their label wraps onto two lines (taller, narrower), and it's laid out again.
const MIN_WRAP_W = 120; // px on screen: never squeeze a box narrower than this
function fitOnScreen(ctx) {
  const a = ctx.area();
  const avail = a.right - a.left - 2 * EDGE;
  for (let pass = 0; pass < 3; pass++) {
    layout(ctx);
    if (ext.left + ext.right <= avail + 0.5) return;
    // How far each side may reach from his middle: the longer side gives way first.
    let capL; let capR;
    if (ext.left > avail / 2 && ext.right > avail / 2) { capL = avail / 2; capR = avail / 2; }
    else if (ext.left > ext.right) { capR = ext.right; capL = avail - ext.right; }
    else { capL = ext.left; capR = avail - ext.left; }
    const sideCount = Math.floor(boxes.length / 2) * 2;
    let changed = false;
    boxes.forEach((b, i) => {
      const side = i < sideCount;
      const reach = side ? Math.abs(b.slot.x) + b.w / 2 : b.w / 2;
      const cap = side ? (b.slot.x < 0 ? capL : capR) : Math.min(capL, capR);
      if (reach <= cap + 0.5) return;
      const w = Math.max(MIN_WRAP_W, b.w - (reach - cap) * (side ? 1 : 2));
      if (w >= b.w - 0.5) return;
      b.el.style.maxWidth = `${(w / menuScale()).toFixed(1)}px`; // (natural px: drawn scaled by Menu size)
      b.el.firstChild.style.whiteSpace = 'normal';
      measure(b);
      changed = true;
    });
    if (!changed) return;
  }
  layout(ctx);
}

// Where his middle must be for everything to fit on screen (or as close as it gets).
function fitCenter(ctx, c) {
  const a = ctx.area();
  const fit = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
  return {
    x: fit(c.x, a.left + ext.left + EDGE, a.right - ext.right - EDGE),
    y: fit(c.y, a.top + ext.top + EDGE, a.bottom - ext.bottom - EDGE),
  };
}

// ---- Animation state per box ----
function stateOf(b, now) {
  const p = b.dur ? clamp01((now - b.start) / b.dur) : 1;
  if (b.kind === 'wait') return { x: b.from.x, y: b.from.y, s: 0.35, o: 0, p };
  if (b.kind === 'in') {
    const e = easeOutBack(p);
    return { x: lerp(b.from.x, b.slot.x, e), y: lerp(b.from.y, b.slot.y, e), s: 0.35 + 0.65 * e, o: clamp01(p * 3), p };
  }
  if (b.kind === 'out') {
    const e = easeIn(p);
    return { x: lerp(b.from.x, b.to.x, e), y: lerp(b.from.y, b.to.y, e), s: 1 - 0.75 * e, o: 1 - e, p };
  }
  if (b.kind === 'pop') {
    const e = 1 - (1 - p) ** 2;
    return { x: b.from.x, y: b.from.y, s: 1 + 0.18 * e, o: 1 - e, p };
  }
  return { x: b.slot.x, y: b.slot.y, s: 1, o: 1, p: 1 }; // 'shown'
}

function setKind(b, kind, now, dur, extra = {}) {
  Object.assign(b, { kind, start: now, dur }, extra);
}

// ---- Building a node ----
const resolve = (ctx, line) => {
  if (typeof line === 'function') return line(ctx);
  if (Array.isArray(line)) return line[Math.floor(Math.random() * line.length)];
  return line || '';
};

// His line: the talkbox bubble if its art is loaded, else the purple box (button art).
function makeSay() {
  const base = { w: 0, h: 0, slot: { x: 0, y: 0 }, from: { x: 0, y: 0 }, kind: 'wait', start: 0, dur: 0, tailFrac: 0.5 };
  if (talkboxReady()) {
    const fs = fontScale(); // Font size setting: bigger text, wraps proportionally wider
    const tb = createTalkbox({ fontSize: TALK_FONT * fs, maxText: TALK_MAX * fs, padX: SPEECH_SIZE.padX, padY: SPEECH_SIZE.padY, className: 'dlg-slot' }); // not a button: clicking it = clicking away
    root.appendChild(tb.el);
    return { ...base, el: tb.el, tb, talk: true };
  }
  const el = document.createElement('div');
  el.className = 'dlg-slot dlg-say';
  const frame = document.createElement('div');
  frame.className = 'dlg-frame';
  const textEl = document.createElement('div');
  el.append(frame, textEl);
  root.appendChild(el);
  return { ...base, el, textEl, talk: false };
}

function setSayText(ctx, text) {
  text = fillName(text); // "{name}" → what he calls you (../userName.js)
  if (say.talk && say.tb.setText(text)) {
    say.tailFrac = say.tb.tailFrac;
    say.el.style.transformOrigin = `${(say.tailFrac * 100).toFixed(1)}% 100%`; // pops from the tail
    return;
  }
  say.textEl.textContent = text;
}

function makeBox(ctx, option, from) {
  const el = document.createElement('div');
  el.className = 'dlg-slot hit';
  const btn = document.createElement('button');
  btn.className = 'dialogue-option';
  btn.textContent = option.label;
  el.appendChild(btn);
  root.appendChild(el);
  const b = { el, option, w: 0, h: 0, slot: { x: 0, y: 0 }, from: { ...from }, kind: 'wait', start: 0, dur: 0 };
  // mousedown so it answers on the first press even though the pet window isn't focusable.
  // Pressed here, released here = picked. It acts on the RELEASE, not the press: closing the menu
  // (which turns click-through back on) while the button is still held could leave Windows routing
  // the mouse to this window afterwards, so other apps couldn't be clicked.
  btn.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    if (e.button === 0) armed = b;
  });
  btn.addEventListener('mouseup', (e) => {
    e.stopPropagation();
    const was = armed;
    armed = null;
    if (e.button === 0 && was === b && open && (b.kind === 'shown' || b.kind === 'in')) choose(ctx, b);
  });
  return b;
}

// Settings → UI (../uiScale.js): each box is laid out at its natural size (bw × bh) and scaled
// when drawn: his line by Chat size, the answers by Menu size. w × h = its size on screen, which
// is what the layout works with. (Font size is applied before measuring: --font-scale, TALK_FONT.)
const scaleOf = (b) => (b === say ? chatScale() : menuScale());
const measure = (b) => {
  const s = scaleOf(b);
  b.bw = b.el.offsetWidth;
  b.bh = b.el.offsetHeight;
  b.w = b.bw * s;
  b.h = b.bh * s;
};

// Show node `id`; its boxes burst out from `origin` (an offset from his middle).
// `id` is a node id in TREE, or a node object (event menus: { line, options, menu: true }).
function showNode(ctx, id, origin = { x: 0, y: 0 }) {
  const first = !open; // a question just opening (not the next node after an answer)
  const from = open ? open.id : null; // the node we came from (tree.js options functions get it)
  const node = typeof id === 'string' ? TREE[id] : id;
  if (!node) { close(ctx); return; }
  if (typeof id !== 'string') id = node.id || 'menu';
  stage = null;
  spin = null;
  const all = typeof node.options === 'function' ? node.options(ctx, from) : node.options || [];
  let options = all.filter((o) => !o.show || o.show(ctx));
  if (options.length > MAX_OPTIONS) {
    console.warn(`dialogue: node '${id}' has ${options.length} answers; only ${MAX_OPTIONS} fit (tree.js)`);
    options = options.slice(0, MAX_OPTIONS);
  }
  root.style.setProperty('--font-scale', String(fontScale())); // Font size setting (the CSS above)
  sideClear = node.clearX || 0;
  if (!say) say = makeSay();
  setSayText(ctx, resolve(ctx, node.line));
  // prompt.mp3: he's asking you something (every dialogue step, and event menus like
  // "wanna play?" via showMenu, all come through here).
  sfx.play('prompt');
  // A face to make while he says it (tree.js `pose`), e.g. really winking on "*wink*".
  if (node.pose) strikePoses(ctx, node.pose);
  // Stage directions (tree.js `spin` / `more`, or a node with no answers): played before the
  // answers burst, or before it closes on its own. See playStage.
  if (!node.menu && (node.spin || node.more?.length || !options.length)) stage = buildStage(ctx, node, options.length > 0);
  boxes.push(...options.map((o) => makeBox(ctx, o, origin)));
  const fresh = boxes.filter((b) => b.kind === 'wait');
  // Measure (they're laid out but invisible), then place everything.
  measure(say);
  for (const b of fresh) measure(b);
  const live = boxes;
  boxes = fresh; // layout only the new node's boxes...
  fitOnScreen(ctx); // (lays them out; wraps long labels if the horseshoe is wider than the screen)
  boxes = live; // ...keep the leaving ones animating
  open = { id, event: open ? open.event : ctx.activeEvent(), menu: Boolean(node.menu) };
  quietFor = 0;
  // Freeze first (see FROZEN WHILE ASKING). Too close to an edge? Slide him away so the boxes fit
  // around him, then burst; either way not before he's had FREEZE_LEAD_MS to settle.
  if (first) freeze(ctx);
  const now = performance.now();
  const lead = first ? FREEZE_LEAD_MS : 0;
  const c = centerOf(ctx.pet);
  const fit = fitCenter(ctx, c);
  if (Math.hypot(fit.x - c.x, fit.y - c.y) > 1) {
    room = { x: fit.x - ctx.pet.size / 2, y: fit.y - ctx.pet.size / 2, until: now + Math.max(ROOM_MAX_MS, lead), notBefore: now + lead };
  } else if (lead) {
    room = { x: ctx.pet.x, y: ctx.pet.y, until: now + lead, notBefore: now + lead };
  } else {
    arrive(now);
  }
}

// He's in place (slid away from the edge, settled): burst the answers, or start the stage directions.
function arrive(now) {
  if (!stage) { burst(now); return; }
  room = null;
  setKind(say, 'in', now, SAY_MS, { from: { ...say.slot } }); // his line pops first
  stage.nextAt = now + stage.steps[0].hold * 1000;
  stage.started = true;
}

// ---- Stage directions (a chat node's `spin` / `more`) ----
// Steps: his line, then `spin` quick turns, then each `more` line (replacing the last, with its own
// face). Each waits its `hold` (seconds). Then the answers burst; a node with no answers closes
// instead, running its `then` action and showing its `endPose` (e.g. falls asleep, winks).
function buildStage(ctx, node, hasOptions) {
  const steps = [{ kind: 'line', text: null }]; // (the node's own line, already in the talkbox)
  if (node.spin) steps.push({ kind: 'spin', turns: node.spin });
  for (const m of node.more || []) steps.push({ kind: 'line', text: resolve(ctx, m.line), pose: m.pose });
  steps.forEach((s, i) => {
    const next = steps[i + 1];
    const last = !next;
    if (s.kind === 'spin') s.hold = s.turns * SPIN_TURN_S + (last && !hasOptions ? BEAT_HOLD_S : 0.12);
    else if (next?.kind === 'spin') s.hold = SPIN_LEAD_S;
    else if (last && hasOptions) s.hold = 0;
    else s.hold = readFor(s.text ?? resolve(ctx, node.line));
  });
  return { steps, i: 0, nextAt: Infinity, started: false, node, hasOptions };
}

function playStage(ctx, now) {
  if (!stage?.started || now < stage.nextAt) return;
  stage.i += 1;
  const step = stage.steps[stage.i];
  if (!step) { // done
    const { node, hasOptions } = stage;
    stage = null;
    if (hasOptions) { burst(now, false); return; }
    close(ctx);
    runAction(ctx, node.then);
    if (node.endSay) ctx.say(node.endSay, sayMs(node.endSay));
    if (node.endPose) strikePoses(ctx, node.endPose);
    return;
  }
  if (step.kind === 'spin') spin = { start: now, dur: step.turns * SPIN_TURN_S * 1000, turns: step.turns };
  else {
    replaceLine(ctx, step.text, true);
    if (step.pose) strikePoses(ctx, step.pose);
  }
  stage.nextAt = now + step.hold * 1000;
}

// Spin him on the spot while frozen (pet.freeze.rotation; see FREEZE_SETTLE above).
function playSpin(ctx, now, dt) {
  const fz = ctx.pet.freeze;
  if (!spin || !fz) return;
  const p = clamp01((now - spin.start) / spin.dur);
  if (p >= 1) {
    fz.rotation = 0;
    fz.squash = 0.86; // a little "ta-da" squish (settles by itself)
    spin = null;
    return;
  }
  const turned = spin.turns * 2 * Math.PI * (0.5 - 0.5 * Math.cos(Math.PI * p));
  fz.rotation = turned * Math.exp(FREEZE_SETTLE * (dt || 0.016));
}

// A face, or a list of faces one after another: 'wink', { face, for }, [{ face: 'spittle', for: 1.92 }, 'playful'].
function strikePoses(ctx, pose) {
  const list = (Array.isArray(pose) ? pose : [pose]).map((p) => (typeof p === 'string' ? { face: p } : p));
  let at = 0;
  for (const p of list) {
    const secs = p.for || POSE_FOR;
    if (at === 0) strikePose(ctx, p.face, secs);
    else ctx.after(at, () => strikePose(ctx, p.face, secs), 'dialogue pose');
    at += secs;
  }
}

// Long goodbye lines stay up long enough to read.
const sayMs = (text) => Math.max(2200, Math.round(readFor(text) * 1000) + 600);

// Hold him still where he is (pet.js applies pet.freeze every frame); hops / squash / tilt settle.
function freeze(ctx) {
  const { pet } = ctx;
  cancelJump();
  const tilt = Math.atan2(Math.sin(pet.rotation || 0), Math.cos(pet.rotation || 0)); // (after a spin: the short way upright)
  pet.freeze = { x: pet.x, y: pet.y, bob: pet.bob || 0, squash: pet.squash || 1, rotation: tilt };
}

// popSay = false: his line is already up (stage directions showed it first).
function burst(now, popSay = true) {
  room = null;
  let i = 0;
  for (const b of boxes) {
    if (b.kind === 'wait') setKind(b, 'in', now + STAGGER_MS * i++, IN_MS);
  }
  if (popSay) setKind(say, 'in', now, SAY_MS, { from: { ...say.slot } });
}

// ---- Open / pick / close ----
function openDialogue(ctx, id = null) {
  const { pet } = ctx;
  if (pet.mode === 'drag' || pet.mode === 'toss') return false;
  if (pet.noDialogue) return false; // e.g. mid focus slingshot (events/focus.js)
  if (pet.mood === 'sleepy') return false; // asleep: he doesn't talk (shake or throw him awake first)
  let active = ctx.activeEvent();
  if (IGNORE.includes(active)) return false;
  if (SNAP_OUT.includes(active)) {
    ctx.stopEvent('right-click');
    active = ctx.activeEvent();
  }
  if (!root) build(ctx);
  clearAll(); // anything still animating away from last time
  // Hold him still while you talk (only if he was just hanging around).
  if (pet.mode === 'idle' || pet.mode === 'walk' || pet.mode === 'follow' || pet.mode === 'fidget') {
    pet.mode = 'dialogue';
    froze = true;
  } else if (HOLD.includes(active)) {
    pet.dialogueHold = true; // focus lets go of him while we talk (he goes back after)
  }
  root.style.display = '';
  startBoil();
  open = null;
  // Focus mode has its own menu (tree.js 'focus'); games / sky events get 'busy'.
  const node = id || (active === 'focus' ? 'focus' : active && !CALM.includes(active) ? 'busy' : 'start');
  showNode(ctx, node);
  takeSpeech(takeLine); // his speech bubble goes away; new lines come here
  setCatching(ctx, true); // a click anywhere else cancels
  ctx.log('dialogue-open', { node, event: active });
  return true;
}

// Unpicked boxes snap back into him; the picked one (if any) pops where it is.
function retire(picked, now) {
  for (const b of boxes) {
    if (b.kind === 'out' || b.kind === 'pop') continue;
    const st = stateOf(b, now);
    if (b === picked) setKind(b, 'pop', now, POP_MS, { from: { x: st.x, y: st.y } });
    else setKind(b, 'out', now, OUT_MS, { from: { x: st.x, y: st.y }, to: { x: 0, y: 0 } });
  }
}

function choose(ctx, picked) {
  const { option } = picked;
  const now = performance.now();
  ctx.log('dialogue-choice', { node: open?.id, label: option.label, action: option.action || null, next: option.next || null });
  if (option.onPick) { // an event menu's answer
    close(ctx, picked);
    option.onPick();
    return;
  }
  if (option.secret) {
    // tree.js `secret`: the boxes go away, he does the secret lean-in (events/secret.js) with this
    // text, and when he's back to normal size the chat opens again at `next`. If the secret can't
    // run right now (hushed, another event), it just goes straight to `next`.
    const { lead, text, next } = option.secret;
    close(ctx, picked);
    if (!tellChatSecret(ctx, { lead, text, then: () => openDialogue(ctx, next) })) openDialogue(ctx, next);
    return;
  }
  if (option.next) {
    const origin = { ...stateOf(picked, now) };
    retire(picked, now);
    runAction(ctx, option.action);
    showNode(ctx, option.next, { x: origin.x, y: origin.y });
    return;
  }
  close(ctx, picked); // hand him back first, so an event (game, focus) can take him
  runAction(ctx, option.action);
  const line = typeof option.say === 'function' ? option.say(ctx) : option.say; // (a function: picked each time)
  if (line) ctx.say(line, sayMs(line));
  if (option.pose) strikePoses(ctx, option.pose); // the face he makes saying it (tree.js)
}

function close(ctx, picked = null) {
  if (!open) return;
  open = null;
  stage = null;
  if (spin) { spin = null; ctx.pet.rotation = 0; } // (closed mid-spin: upright again)
  releaseSpeech(takeLine); // lines go back to his speech bubble
  releaseSpeech(dropLine); // (an event menu held it)
  setCatching(ctx, false); // clicks go to the desktop again
  room = null;
  ctx.pet.freeze = null; // he can move again
  const now = performance.now();
  retire(picked, now);
  if (say && say.kind !== 'out') {
    const st = stateOf(say, now);
    setKind(say, 'out', now, OUT_MS, { from: { x: st.x, y: st.y }, to: { x: 0, y: -ctx.pet.size / 2 } });
  }
  if (froze && ctx.pet.mode === 'dialogue') ctx.pet.mode = 'idle';
  froze = false;
  ctx.pet.dialogueHold = false; // focus takes him back to his corner
}

function clearAll() {
  for (const b of boxes) b.el.remove();
  boxes = [];
  if (say?.tb) say.tb.remove(); else say?.el.remove();
  say = null;
}

// ---- Actions (an answer's `action`) ----
function runAction(ctx, action) {
  if (!action || action === 'close') return;
  const api = ctx.api || {};
  const active = ctx.activeEvent();
  if (action === 'shop') api.openShop?.();
  else if (action === 'settings') api.openSettings?.();
  else if (action === 'admin') api.openAdminSettings?.();
  else if (action === 'quit') api.quitApp?.();
  else if (action === 'devtools') api.openPetDevTools?.();
  else if (action === 'focus') ctx.startEvent('focus', 'dialogue');
  else if (action === 'unfocus') { if (active === 'focus') ctx.stopEvent('done'); }
  else if (action === 'stop-event') { if (active) ctx.stopEvent('dialogue'); }
  else if (action.startsWith('game:')) {
    if (active === 'focus') ctx.stopEvent('done'); // asked to play: focus time's over
    requestGame(ctx, action.slice(5));
  } else if (action.startsWith('starbits:')) {
    burstStarbits(ctx, Number(action.slice(9)) || 1); // a ring of starbits out of him (Settings can switch drops off)
  } else if (action === 'sleep') {
    requestMood(ctx, 'sleepy', 'dozed off mid-chat'); // asleep right here (drifts down to his nap spot, mood.js)
  } else if (action.startsWith('starby:')) {
    const [fn, ...args] = action.slice(7).split(':');
    if (typeof window.starby?.[fn] === 'function') window.starby[fn](...args);
  }
}

// ---- Drawing ----
function draw(b, anchor, now, area) {
  const st = stateOf(b, now);
  // Scaled around its transform-origin (answers: middle; his line: the tail, so it pops from there).
  // At its UI scale u its middle must land on anchor + (st.x, st.y): translate by that, minus the
  // origin, minus u × (middle − origin). The animation's own scale (st.s) goes on top, around the origin.
  const u = scaleOf(b);
  const bw = b.bw ?? b.w;
  const bh = b.bh ?? b.h;
  const ox = (b === say ? say.tailFrac : 0.5) * bw;
  const oy = (b === say ? 1 : 0.5) * bh;
  let tx = anchor.x + st.x - ox - u * (bw / 2 - ox);
  let ty = anchor.y + st.y - oy - u * (bh / 2 - oy);
  // Never past the screen's edge, not even for a frame: the burst overshoots its spot (easeOutBack)
  // and his line pops a little bigger than it ends up, so a box resting near an edge would poke past
  // it mid-animation. Its real on-screen box is translate + origin × (1 − scale): keep that inside.
  if (area) {
    const k = st.s * u;
    const keep = (t, o, size, lo, hi) => {
      const from = t + o * (1 - k);
      const len = size * k;
      if (len > hi - lo) return t; // (bigger than the screen: nothing to do)
      return t + Math.max(0, lo - from) - Math.max(0, from + len - hi);
    };
    tx = keep(tx, ox, bw, area.left + 1, area.right - 1);
    ty = keep(ty, oy, bh, area.top + 1, area.bottom - 1);
  }
  b.el.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${(st.s * u).toFixed(3)})`;
  b.el.style.opacity = st.o.toFixed(3);
  // Clickable once it's (nearly) in place; never while flying back in.
  const clickable = b !== say && (b.kind === 'shown' || (b.kind === 'in' && st.p > 0.6));
  b.el.style.pointerEvents = clickable ? 'auto' : 'none';
  if (b.kind === 'in' && st.p >= 1) b.kind = 'shown';
  return (b.kind === 'out' || b.kind === 'pop') && st.p >= 1; // finished leaving
}

// ---- Event menus (see the header) ----
/** Show an event's choices like the dialogue: his `line` in a talkbox, `options` bursting out. */
// clearX (optional): px from his middle the side boxes must start past, on both sides (something
// standing next to him, like his friend). He stays centered between them.
export function showMenu(ctx, { line, options, onCancel = null, clearX = 0 }) {
  if (!root) build(ctx);
  clearAll();
  if (froze && ctx.pet.mode === 'dialogue') ctx.pet.mode = 'idle'; // (the player's dialogue was open)
  froze = false; // the event owns him (but the question still freezes him and may slide him off an edge)
  room = null;
  root.style.display = '';
  startBoil();
  open = null;
  showNode(ctx, { line, options: options.slice(0, MAX_OPTIONS), menu: true, clearX });
  open.onCancel = onCancel;
  takeSpeech(dropLine); // other speech can't talk over the event's question (see dropLine)
  if (onCancel) setCatching(ctx, true); // click away = cancel; otherwise clicks pass through
}

/** Change his line in an open event menu (the answer boxes stay put). */
export function setMenuLine(ctx, text) {
  if (open?.menu) replaceLine(ctx, text, false);
}

// Swap his line in the open dialogue/menu; the answer boxes stay put. `pop`: a little pop to show
// it's a new line (not for countdown ticks).
function replaceLine(ctx, text, pop) {
  if (!open || !say) return;
  setSayText(ctx, text);
  measure(say);
  const all = boxes;
  boxes = all.filter((b) => b.kind !== 'out' && b.kind !== 'pop');
  layout(ctx); // same boxes, same spots; just re-aims the speech box for its new size
  boxes = all;
  if (pop && say.kind === 'shown') setKind(say, 'in', performance.now(), SAY_MS, { from: { ...say.slot } });
}

/** True while his menu is up (the player's right-click dialogue or an event's question). He's held
 *  still then, so things he'd do on his own (an event starting, the daily gift) wait until it closes. */
export const isDialogueOpen = () => Boolean(open);

/** Close whatever is open (the player's dialogue or an event menu), e.g. when the app quits. */
export function closeDialogue(ctx) {
  if (open) close(ctx);
}

/** Take an event menu away (no-op if the player's own dialogue is open instead). */
export function closeMenu(ctx) {
  if (open?.menu) close(ctx);
}

export const dialogue = {
  name: 'dialogue',

  init(ctx) {
    ctxRef = ctx;
    // His speech bubble just popped up: drop our talkbox if it's still animating away (closed).
    onSpeechBubbleShown(() => {
      if (open || !say) return;
      if (say.tb) say.tb.remove(); else say.el.remove();
      say = null;
    });
    loadTalkbox(); // (bubble.js already started it; this just makes sure)
    // drag.js turns a right-click on him into this event (instead of the old native menu).
    ctx.petEl.addEventListener('pet:right-clicked', (e) => {
      if (open?.menu) return; // an event is asking you something: answer with the boxes
      if (ctx.pet.hiding) return; // he's hiding (asteroid shuffle, hide and seek): the boxes would give him away
      // HIDDEN DEVELOPER MENU: Shift+right-click him SECRET_CLICKS times in a row (each within
      // SECRET_GAP of the last) → the 'dev' node (tree.js: admin settings, sky events...). Shift
      // right-clicks never open the normal dialogue, so the menu stays out of sight.
      if (e.detail?.shift) {
        const now = performance.now();
        secretClicks = now - lastSecretAt <= SECRET_GAP * 1000 ? secretClicks + 1 : 1;
        lastSecretAt = now;
        if (secretClicks >= SECRET_CLICKS) {
          secretClicks = 0;
          if (open) close(ctx);
          openDialogue(ctx, 'dev');
        }
        return;
      }
      secretClicks = 0; // a plain right-click breaks the streak
      if (open) close(ctx);
      else openDialogue(ctx);
    });
    if (typeof window !== 'undefined' && window.starby) {
      window.starby.dialogue = (id) => (openDialogue(ctx, id) ? (id || 'start') : 'not now');
    }
  },

  // Every tick: close when he's taken, an event takes over, or it's been left alone too long.
  watch(ctx) {
    if (catching && !open) setCatching(ctx, false); // (safety: never leave the catcher up with nothing open)
    if (!open) return;
    const { pet, cursor } = ctx;
    const under = cursor.x > -1000 ? document.elementFromPoint(cursor.x, cursor.y) : null;
    quietFor = under && under.closest('.dlg-root') ? 0 : quietFor + TICK_SECONDS;
    const taken = pet.mode === 'drag' || pet.mode === 'toss' || (froze && pet.mode !== 'dialogue');
    const eventChanged = ctx.activeEvent() !== open.event;
    if (taken || eventChanged || (!open.menu && quietFor >= AUTO_CLOSE)) close(ctx);
  },

  // Every frame: slide him away from an edge if needed, animate and place the boxes.
  watchFrame(ctx, dt) {
    if (!root || (!say && !boxes.length)) return;
    const now = performance.now();
    const { pet } = ctx;
    if (room) {
      // Frozen: move the frozen spot (pet.js puts him there every frame).
      const spot = pet.freeze || pet;
      const k = Math.min(1, (dt || 0.016) * ROOM_SPEED);
      spot.x += (room.x - spot.x) * k;
      spot.y += (room.y - spot.y) * k;
      const there = Math.hypot(room.x - spot.x, room.y - spot.y) < 1.5;
      if ((there && now >= (room.notBefore || 0)) || now >= room.until) {
        spot.x = room.x;
        spot.y = room.y;
        arrive(now);
      }
      pet.x = spot.x;
      pet.y = spot.y;
    } else if (open && ext && pet.freeze) {
      // Already open, and his line just changed (an event's setMenuLine / a new line replacing his):
      // a longer line can make the layout reach past an edge. The boxes are drawn where everything
      // fits (fitCenter below), so slide him there too: he stays in the middle of his answers and
      // the bubble's tail stays on him.
      const c = centerOf(pet);
      const fit = fitCenter(ctx, c);
      if (Math.hypot(fit.x - c.x, fit.y - c.y) > 0.5) {
        const k = Math.min(1, (dt || 0.016) * ROOM_SPEED);
        pet.freeze.x += (fit.x - c.x) * k;
        pet.freeze.y += (fit.y - c.y) * k;
        pet.x = pet.freeze.x;
        pet.y = pet.freeze.y;
      }
    }
    playStage(ctx, now);
    playSpin(ctx, now, dt);
    const c = centerOf(pet);
    const anchor = ext ? fitCenter(ctx, c) : c;
    const area = ctx.area();
    boxes = boxes.filter((b) => {
      if (!draw(b, anchor, now, area)) return true;
      b.el.remove();
      return false;
    });
    if (say && draw(say, anchor, now, area)) {
      if (say.tb) say.tb.remove(); else say.el.remove();
      say = null;
    }
    if (!open && !say && !boxes.length) {
      root.style.display = 'none';
      stopBoil();
    }
  },
};
