// ACTOR BUBBLES: speech for characters who aren't Starby (his visiting friend, the aliens), in the
// same team talkbox art as his own bubble (./talkbox.js), and following the same rules as ./bubble.js:
//   - Settings → UI: Chat size scales the bubble, Font size the text (./uiScale.js), like his.
//   - the tail points at whoever is talking: the bubble sits centered over (or under) them.
//   - it stays inside the usable screen: no room on the preferred side → it flips to the other side
//     (tail toward them either way); near a left/right edge, place() returns how far the SPEAKER
//     should step in from the edge, so the caller can move them and the tail stays on them (the
//     tail is drawn in the middle of the art, so the bubble can't slide sideways without leaving
//     them). Until they've moved, the bubble slides just enough to stay on screen.
//   - a speaker who's off screen (hopping in / flying out / leaving) shows no bubble. With
//     { onlyIfFits: true } it also waits (hidden) until the bubble can sit right on them, for speakers
//     on their way in or out who can't step over (it appears / goes the moment that changes).
// Until the talkbox art has loaded (a moment after launch) it's a plain white box.
//
//   const b = createActorBubble(ctx.stage);
//   b.say('hiii!');                                       // sizes it (call place() right after)
//   const dx = b.place({ x, top, bottom }, ctx.area());   // every frame while it shows
//   b.hide(); b.remove();
import { createTalkbox, loadTalkbox } from './talkbox.js';
import { chatScale, fontScale } from './uiScale.js';

const FONT = 14; // px, same as Starby's bubble (./bubble.js)
const MAX_TEXT = 200; // px: lines wrap past this
const GAP = 3; // px between the tail tip and the speaker
const EDGE = 6; // px kept clear of the screen edges

/**
 * @param {HTMLElement} stage  where the bubble goes (screen coordinates)
 * @param {object} [o]
 * @param {string|number} [o.z]  z-index
 */
export function createActorBubble(stage, { z = 3 } = {}) {
  loadTalkbox();
  let tb = null; // the talkbox, remade when the Font size setting changes
  let tbFont = null;
  let art = false; // showing the talkbox art (false = the plain box)
  let shown = false;
  const plain = document.createElement('div');
  Object.assign(plain.style, {
    position: 'absolute', left: '0', top: '0', maxWidth: `${MAX_TEXT}px`, padding: '6px 10px', background: '#fff', color: '#372118',
    border: '2px solid #372118', borderRadius: '12px', font: `700 ${FONT}px 'Sour Gummy', 'Segoe UI', sans-serif`,
    textTransform: 'lowercase', pointerEvents: 'none', zIndex: String(z), display: 'none', textAlign: 'center',
  });
  stage.appendChild(plain);

  function talkbox() {
    const fs = fontScale();
    if (tb && tbFont === fs) return tb;
    tb?.remove();
    tb = createTalkbox({ fontSize: FONT * fs, maxText: MAX_TEXT * fs, padX: 9, padY: 6 });
    tbFont = fs;
    Object.assign(tb.el.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', zIndex: String(z), display: 'none' });
    stage.appendChild(tb.el);
    return tb;
  }

  const api = {
    /** Show `text` (sized now; place() puts it where it goes). */
    say(text) {
      const box = talkbox();
      art = box.setText(text);
      box.el.style.display = art ? '' : 'none';
      plain.style.display = art ? 'none' : '';
      plain.style.fontSize = `${FONT * fontScale()}px`;
      plain.style.maxWidth = `${MAX_TEXT * fontScale()}px`;
      if (!art) plain.textContent = text;
      shown = true;
      // A quick pop from the tail (the `scale` property, so it doesn't fight place()'s transform).
      (art ? box.el : plain).animate([{ scale: '0.85' }, { scale: '1' }], { duration: 170, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' });
    },

    hide() {
      shown = false;
      if (tb) tb.el.style.display = 'none';
      plain.style.display = 'none';
    },

    get showing() { return shown; },

    /**
     * Put the bubble by its speaker. who = the speaker's box on screen: { x: where the tail points
     * (their middle), top, bottom }. a = the usable screen { left, top, right, bottom }.
     * prefer: 'above' (default) or 'below' them. opts.onlyIfFits: hidden while it can't sit on them.
     * Returns px the SPEAKER should move sideways (+ = right) for the bubble to sit exactly on them
     * (0 = it already does). The caller eases them over; meanwhile the bubble slides to stay on screen.
     */
    place(who, a, prefer = 'above', opts = {}) {
      if (!shown) return 0;
      const node = art ? tb.el : plain;
      // Off screen (hopping in, flying out): no bubble pointing at nothing.
      const off = who.x < a.left || who.x > a.right || who.bottom < a.top || who.top > a.bottom;
      node.style.display = off ? 'none' : '';
      if (off) return 0;
      const s = art ? chatScale() : 1;
      const W = (art ? tb.w : node.offsetWidth || 120) * s;
      const H = (art ? tb.h : node.offsetHeight || 30) * s;
      const tail = art ? tb.tailFrac : 0.5;
      const fitsAbove = who.top - GAP - H >= a.top + EDGE;
      const fitsBelow = who.bottom + GAP + H <= a.bottom - EDGE;
      const below = prefer === 'below' ? fitsBelow || !fitsAbove : !fitsAbove && fitsBelow;
      let top = below ? who.bottom + GAP : who.top - GAP - H;
      top = Math.max(a.top + EDGE, Math.min(a.bottom - EDGE - H, top)); // (a bubble taller than the room left)
      const want = who.x - tail * W; // tail tip right on them
      const left = Math.max(a.left + EDGE, Math.min(a.right - EDGE - W, want));
      if (opts.onlyIfFits && Math.abs(left - want) > 0.5) {
        node.style.display = 'none';
        return left - want;
      }
      // Positioned with left/top, and only SCALED by transform: the pop animation (the `scale`
      // property in say()) then grows it around its tail where it really is. (Positioned with a
      // translate instead, the pop would scale around its unmoved spot at the stage's corner and the
      // bubble would visibly slide in from there.)
      if (art) {
        tb.setFlipped(below);
        // Scaled around the tail (transform-origin) moves the corner by origin × (1 − s): undo that.
        const ox = tail * tb.w;
        const oy = below ? 0 : tb.h;
        node.style.transformOrigin = `${(tail * 100).toFixed(1)}% ${below ? '0%' : '100%'}`;
        node.style.left = `${(left - ox * (1 - s)).toFixed(1)}px`;
        node.style.top = `${(top - oy * (1 - s)).toFixed(1)}px`;
        node.style.transform = `scale(${s})`;
      } else {
        node.style.transformOrigin = `50% ${below ? '0%' : '100%'}`;
        node.style.left = `${left.toFixed(1)}px`;
        node.style.top = `${top.toFixed(1)}px`;
      }
      return W > a.right - a.left - 2 * EDGE ? 0 : left - want; // (wider than the screen: moving won't help)
    },

    remove() {
      tb?.remove();
      tb = null;
      plain.remove();
    },
  };
  return api;
}

/** One frame's step toward `d` px away: snappy for big gaps, at least `minSpeed` px/s (shared feel with pet.js). */
export function roomStep(d, dt, rate = 14, minSpeed = 600) {
  if (Math.abs(d) < 0.25) return 0;
  const step = Math.max(Math.abs(d) * Math.min(1, dt * rate), minSpeed * dt);
  return Math.sign(d) * Math.min(Math.abs(d), step);
}
