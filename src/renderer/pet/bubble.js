// Speech bubble UI. Behaviors call ctx.say(text, ms) rather than touching this directly.
//
// Every line is drawn in the team's talkbox art (./talkbox.js: picks the bubble size, squishes it
// so short lines don't get tall empty bubbles, boils frame 1 ↔ 2). The bubble sits above his head
// with the tail pointing at him, and is kept ON SCREEN every frame while it shows:
//   - near the left/right edge HE steps away from it (pet.js makeSpeechRoom, using reach() below),
//     so the bubble can stay centered on him with the tail pointing right at him. Only while
//     something holds him in place (dragged, flying, a game that IS his position...) does the
//     bubble slide sideways instead (the tail then stays as close to him as it can).
//   - no room above him (top of the screen) → it flips below him, tail pointing up
// It can also show an OBJECT instead of words (showContent), in the speech box or the THOUGHT CLOUD
// (style 'think'): behaviors/dream.js uses the cloud for his dreams while he sleeps, so dreams follow the same one-bubble-at-a-time rule as his speech.
// Until the talkbox art has loaded (a moment after launch), lines use the old plain box from
// pet.css. The #bubble element lives inside #pet, so it moves with him; pet.css's .bubble look
// is switched off with the `talkbox-host` class while a talkbox is showing.
// Only one talkbox at a time: while the dialogue is open it holds his speech (./talkbox.js
// takeSpeech), so new lines go into ITS talkbox and this bubble stays hidden.
import { createTalkbox, loadTalkbox, registerSpeechBubble, speechTakenBy, speechBubbleShown, speechMuted } from './talkbox.js';
import { sfx } from '../shared/sfx.js';
import { chatScale, fontScale } from './uiScale.js';

const GAP = 3; // px between the tail tip and his head (or feet, when flipped)
// Thought cloud (dreams): its trailing dots come from his upper-LEFT, so the dots' tip sits here
// (share of his box) and the cloud floats lower and further left than a speech bubble.
const THINK_TIP = { x: 0.12, y: 0.28 };
const EDGE = 6; // px kept clear of the screen edges
const FONT = 14; // px
const MAX_TEXT = 200; // px: lines wrap past this
const PAD_X = 9; // px around the text
const PAD_Y = 6;
// The same sizes for his line in the right-click / event menus (dialogue/dialogue.js), so what he
// says there is exactly as big as his left-click speech bubble.
export const SPEECH_SIZE = { fontSize: FONT, maxText: MAX_TEXT, padX: PAD_X, padY: PAD_Y };
// ZOOMED (opts.zoom() > 1, events/secret.js: he leans right up to the screen): he's drawn that many
// times bigger around his middle, so the bubble goes above his BIG head (or below his big feet),
// never over his face, and grows a little so it reads easily from up close.
const ZOOM_GROW = 0.15; // bubble scale gained per 1× of zoom...
const ZOOM_GROW_MAX = 1.6; // ...up to this

function injectHostStyles() {
  if (document.getElementById('bubble-host-styles')) return;
  const style = document.createElement('style');
  style.id = 'bubble-host-styles';
  // Beats pet.css's `.bubble` (more specific), so pet.css doesn't need changing.
  style.textContent = `
    #pet .bubble.talkbox-host {
      left: 0; top: 0; bottom: auto; width: 0; height: 0; max-width: none; margin: 0; padding: 0;
      background: none; border: 0; border-radius: 0; transform: none;
    }
    #pet .bubble .talkbox { position: absolute; left: 0; top: 0; will-change: transform; }
  `;
  document.head.appendChild(style);
}

/**
 * @param {HTMLElement} el      the #bubble element (inside #pet)
 * @param {object} [opts]
 * @param {() => {left:number, top:number, right:number, bottom:number}} [opts.area]
 *        usable screen area to stay inside (default: the whole window)
 * @param {() => number} [opts.zoom]  how many times bigger he's drawn around his middle (pet.zoom)
 */
let instance = null; // the one speech bubble (pet.js creates it)
/** The speech bubble (for behaviors that show things in it, e.g. dreams). */
export const speechBubble = () => instance;

export function createBubble(el, opts = {}) {
  injectHostStyles();
  loadTalkbox();
  const area = opts.area || (() => ({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }));
  const petEl = el.parentElement;
  let hideTimer = null;
  let raf = null;
  let tb = null; // the talkbox showing now (speech or think)
  const boxes = {}; // style → its talkbox, made on first use
  // How far the bubble reaches sideways when it sits exactly where it should (tail on him), in px
  // from the left edge of his box: { from, to }. null while nothing shows. See reach().
  let reach = null;

  function place() {
    raf = null;
    if (!tb || !el.classList.contains('talkbox-host') || el.classList.contains('hidden')) { reach = null; return; }
    const pw = petEl.offsetWidth;
    const ph = petEl.offsetHeight;
    const r = petEl.getBoundingClientRect();
    const a = area();
    const think = tb.style === 'think';
    // Chat size setting (./uiScale.js): the bubble is drawn at tb.w × tb.h and scaled by s around its
    // tail, so everything below works with its on-screen size W × H.
    const z = Math.max(1, opts.zoom ? opts.zoom() : 1);
    const s = chatScale() * Math.min(ZOOM_GROW_MAX, 1 + (z - 1) * ZOOM_GROW);
    const W = tb.w * s;
    const H = tb.h * s;
    // Where he looks like he starts / ends vertically (zoom is around his middle).
    const headY = ph / 2 - (z * ph) / 2;
    const feetY = ph / 2 + (z * ph) / 2;
    let left = (think ? pw * THINK_TIP.x : pw / 2) - tb.tailFrac * W; // tail tip over his middle (cloud: his upper-left)
    reach = { from: left, to: left + W };
    let top = think ? ph * THINK_TIP.y - H : headY - H - GAP;
    let flipped = r.top + top < a.top + EDGE; // no room above → below him, tail up
    if (flipped) top = feetY + GAP;
    // Zoomed way in and no room below either: stay above, pinned to the top of the screen (over the
    // tip of his point, never his face, which is lower down).
    if (flipped && z > 1 && r.top + top + H > a.bottom - EDGE) {
      flipped = false;
      top = a.top + EDGE - r.top;
    }
    const screenLeft = r.left + left;
    if (screenLeft < a.left + EDGE) left += a.left + EDGE - screenLeft;
    else if (screenLeft + W > a.right - EDGE) left -= screenLeft + W - (a.right - EDGE);
    tb.setFlipped(flipped);
    // Scaling around the tail (transform-origin) moves the box's corner by origin × (1 − s): undo that.
    const ox = tb.tailFrac * tb.w;
    const oy = flipped ? 0 : tb.h;
    const tx = left - ox * (1 - s);
    const ty = top - oy * (1 - s);
    // left/top for the position, transform only for the size: the pop animation (the `scale`
    // property in show()) then grows it from its tail where it is, instead of from the top-left of
    // his box (with a translate here, the bubble slid sideways a little while it popped).
    tb.el.style.left = `${tx.toFixed(1)}px`;
    tb.el.style.top = `${ty.toFixed(1)}px`;
    tb.el.style.transform = `scale(${s})`;
    tb.el.style.transformOrigin = `${(tb.tailFrac * 100).toFixed(1)}% ${flipped ? '0%' : '100%'}`;
    raf = requestAnimationFrame(place); // follow him (and the screen edges) while it shows
  }

  function hide() {
    clearTimeout(hideTimer);
    el.classList.add('hidden');
    reach = null;
  }
  registerSpeechBubble(hide); // the dialogue hides this bubble when it opens

  // Put a filled talkbox up for `ms` (`fill(tb)` sets its text or content; false = art not ready).
  // style: 'speech' (his lines) or 'think' (the thought cloud, for dreams).
  function show(fill, ms, fallbackText, style = 'speech') {
    // Font size setting (./uiScale.js): bigger text, and lines wrap at a proportionally wider width
    // (so the same words share a line); the bubble grows to fit. Remake the talkbox when it changed.
    const fs = fontScale();
    if (boxes[style] && boxes[style].fontScale !== fs) {
      if (tb === boxes[style]) tb = null;
      boxes[style].remove();
      delete boxes[style];
    }
    if (!boxes[style]) {
      boxes[style] = createTalkbox({ fontSize: FONT * fs, maxText: MAX_TEXT * fs, padX: PAD_X, padY: PAD_Y, style });
      boxes[style].fontScale = fs;
    }
    const box = boxes[style];
    if (fill(box)) {
      tb = box;
      el.textContent = '';
      el.appendChild(tb.el);
      el.classList.add('talkbox-host');
      // A quick pop from the tail (the `scale` property, so it doesn't fight the placement transform).
      tb.el.animate([{ scale: '0.85' }, { scale: '1' }], { duration: 170, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' });
    } else if (fallbackText != null) {
      el.classList.remove('talkbox-host'); // art not loaded yet: the plain box
      el.textContent = fallbackText.toLowerCase(); // he never speaks in uppercase
    } else {
      return false;
    }
    el.classList.remove('hidden');
    speechBubbleShown(); // a dialogue talkbox still shrinking away disappears now (no overlap)
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { el.classList.add('hidden'); reach = null; }, ms);
    // Place it now (not next frame): measures reach() right away, so pet.js makes room from this
    // very frame. place() keeps itself going with one requestAnimationFrame loop.
    cancelAnimationFrame(raf);
    place();
    return true;
  }

  instance = {
    // opts.force: show even while he's muted for being asleep (behaviors/dream.js sleep-talk).
    say(text, ms = 3000, opts = {}) {
      if (!opts.force && speechMuted()) return; // asleep: he doesn't talk (dreams still show, see showContent)
      const taker = speechTakenBy();
      if (taker) { // the dialogue is open: the line replaces his line there (no second bubble)
        hide();
        taker(text);
        return;
      }
      // chat-1..4.mp3 (random): he says something that needs no answer. (Questions go through the dialogue →
      // prompt.mp3; dreams use showContent's think cloud → silent.)
      if (show((t) => t.setText(text), ms, text)) sfx.play('chat');
    },
    /**
     * Show an element (w × h px) in the bubble instead of words, e.g. a dream. Not while the
     * dialogue holds his speech. Returns false if it couldn't show (art not loaded yet / dialogue).
     */
    showContent(node, w, h, ms = 4000, style = 'speech') {
      if (speechTakenBy()) return false;
      return show((t) => t.setContent(node, w, h), ms, null, style);
    },
    // While the dialogue holds his speech he counts as speaking (so chatter waits its turn).
    isShowing: () => Boolean(speechTakenBy()) || !el.classList.contains('hidden'),
    /** Hide right now (e.g. a video call just started, see events/hush.js). */
    hide,
    /**
     * Where the bubble wants to be sideways, in px from the left edge of his box: { from, to }
     * (from < 0 = it starts left of him), or null while nothing shows. pet.js keeps him at least
     * that far from the screen's edges, so the bubble never has to slide off him.
     */
    reach: () => (el.classList.contains('hidden') ? null : reach),
    /** px the bubble keeps clear of the screen edges (pet.js makes room with the same margin). */
    EDGE,
  };
  return instance;
}
