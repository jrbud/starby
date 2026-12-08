// MEMORY — a chill game: remember the order the starbits light up, then click them in that order.
//
//   setup   "memory game! watch closely..." He glides to the middle of the usable screen and one
//           starbit of EVERY colour (the team's starbit PNGs) pops out into a ring around him.
//   show    he lights starbits up one by one: each goes from see-through to fully opaque, grows and spins once in place for
//           a moment (SHOW_ON). No clicking yet (clicks are ignored while he shows).
//   input   "your turn!" Click them in the same order. Each click pops big right away (and the
//           starbit pickup sound); you have INPUT_FOR seconds per click.
//   rounds  ENDLESS, scored like volleyball / pong: round 1 is START_LENGTH starbits long and each
//           round adds one more to the end of the same sequence (so you only learn one new starbit
//           each round), shown a little faster each time (down to a floor). Clearing a round →
//           "round 2!" and the score card at the top goes up by one.
//   end     A wrong click (that starbit shakes) or too slow → the right one lights up to show you,
//           "oops!" (or "new high score!"), and STARBITS_PER_ROUND starbits for each round cleared
//           (up to MAX_REWARD). Your score is the rounds you cleared; your best is kept in the
//           lifetime stats (./scoreCard.js) and shown in Settings → Per game.
//
// The starbits are `.hit` elements during the game, so clicks reach them (the rest of the screen
// stays click-through). Clicks are recorded on mousedown and judged at the next tick.
// Starts like the other games: his invite ("wanna play a memory game?", ./invite.js via the games
// timer), the "Play a game?" buttons, the tray menu ("Play memory"), starby.startEvent('memory').
// Shares the rest between games (./games.js). Owns the star via pet.mode = 'memory'.
// ART: the starbits are the team's PNGs (assets/starbits/<colour>1.png); the see-through, grow, spin and shake are
// CSS effects on those images. Nothing is drawn by code.
import { rand, startJump, cancelJump, isJumping, updateJump } from '../behaviors/motion.js';
import { lineBag } from '../behaviors/chatter.js';
import { requestMood } from '../behaviors/mood.js';
import { burstStarbits } from '../behaviors/starbits.js';
import { TICK_SECONDS } from '../core/clock.js';
import { readyToPlay, markPlayed } from './games.js';
import { STARBIT_COLORS, starbitImage } from '../../shared/starbitArt.js';
import { sfx } from '../../shared/sfx.js';
import { createScoreCard } from './scoreCard.js';

// ---- Tuning ----
const START_LENGTH = 1; // starbits in round 1's sequence (+1 each round after). At 1, your score (rounds
// cleared) is exactly how many starbits in a row you remembered.
// Seconds each starbit stays lit / the gap after it: start here, a bit faster each round, never
// faster than the floors (so long sequences stay watchable).
const SHOW_ON = { start: 0.8, perRound: 0.04, min: 0.4 };
const SHOW_GAP = { start: 0.35, perRound: 0.02, min: 0.15 };
const showTiming = (round) => ({
  on: Math.max(SHOW_ON.min, SHOW_ON.start - SHOW_ON.perRound * round),
  gap: Math.max(SHOW_GAP.min, SHOW_GAP.start - SHOW_GAP.perRound * round),
});
const STAR_SIZE = 46; // px: each starbit
const DIM_OPACITY = 0.35; // starbits resting (not lit): see-through...
const PRESS_FOR = 0.4; // seconds of the big pop when you click a starbit (with the pickup sound)...
const PRESS_HOLD = 0.7; // ...and how long it stays fully opaque before fading back
const HOVER_OPACITY = 0.6; // ...a bit more under the mouse (so you can see what you'll click)...
// ...and fully opaque + bigger when lit (.lit in injectStyles)
const RING = 130; // px from his middle to each starbit
const GLIDE_SPEED = 900; // px/s to the middle
const INTRO_FOR = 1.6; // seconds before the first sequence
const BETWEEN_SETS = 1.6; // seconds of "set 2!" before the next sequence
const INPUT_FOR = 6; // seconds you have for each click
const RESULT_FOR = 2.5; // seconds the result shows before the game ends
const STARBITS_PER_ROUND = 2; // starbits per round cleared, burst out at the end...
const MAX_REWARD = 12; // ...up to this many

const LINES = {
  intro: lineBag(['memory game! watch closely...', 'remember the order! watch me...', 'memory time! keep your eyes on the starbits']),
  yourTurn: lineBag(['your turn!', 'now you!', 'go! same order!']),
  nextRound: (n) => `round ${n}! one more...`,
  newBest: (n) => [`new high score! ${n}!!`, `${n} rounds! your best ever!`, `whoa, new record: ${n}!`][Math.floor(Math.random() * 3)],
  wrong: lineBag(['oops! not that one', 'oh no, wrong one!', 'hehe, so close!']),
  slow: lineBag(['too slow! it was this one', 'time! it was this one']),
};

// ---- State ----
let endGame = null;
let phase = 'done'; // setup | intro | show | input | between | result | done
let phaseLeft = 0;
let round = 0; // 0-based: round 1 is 0
let sequence = []; // indexes into stars (grows by one each round)
let showIndex = 0; // which step of the sequence is being shown
let lit = false; // showing: the current star is lit (vs the gap after it)
let inputIndex = 0; // which step of the sequence you're on
let inputLeft = 0;
let clicked = null; // index of the star you just pressed (judged at the tick)
let stars = []; // { el, color, x, y }
let center = null; // { x, y } where he sits
let cleared = 0; // rounds cleared: your score (= the longest sequence you got right, with START_LENGTH 1)
let played = false;
const card = createScoreCard('memory'); // score + best, top middle (./scoreCard.js)
let styled = false;
let endedHow = 'wrong'; // the finish result once it's over

const areaOf = (ctx) => (ctx.area ? ctx.area() : { left: 0, top: 0, right: ctx.stageWidth(), bottom: ctx.groundY() + ctx.pet.size });

function injectStyles() {
  if (styled || document.getElementById('memory-styles')) return;
  styled = true;
  const style = document.createElement('style');
  style.id = 'memory-styles';
  style.textContent = `
    .memory-star {
      position: absolute; left: 0; top: 0; width: ${STAR_SIZE}px; height: ${STAR_SIZE}px; object-fit: contain;
      /* Centred on its spot with negative margins, not a -50% translate in transform: the spin /
         shake use the separate rotate / translate properties, which CSS applies before transform,
         so a translate in there would move the pivot to the bottom-right corner. */
      margin: ${-STAR_SIZE / 2}px 0 0 ${-STAR_SIZE / 2}px;
      cursor: default; transform: scale(0.3); opacity: 0;
      transition: transform 180ms cubic-bezier(0.2, 1.4, 0.4, 1), opacity 180ms ease-out, filter 150ms ease-out;
      filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.35));
    }
    /* Resting: see-through, so a lit one stands out. */
    .memory-star.in { transform: scale(1); opacity: ${DIM_OPACITY}; }
    /* Hover only while it's YOUR turn (.can-click, see setClickable), and :where() keeps this rule
       no stronger than .lit / .pop / .wrong below, so those always win over a hover (you're
       always hovering the one you click). */
    .memory-star.can-click:where(:hover) { transform: scale(1.08); opacity: ${HOVER_OPACITY}; }
    .memory-star.can-click { cursor: pointer; }
    /* Lit up while he shows the order (and the right one after a miss): fully opaque, bigger, one spin in place. */
    .memory-star.lit {
      transform: scale(1.5); opacity: 1;
      animation: memory-spin var(--lit-for, 0.8s) ease-in-out; /* one full turn over the whole time it's lit (set in flash) */
    }
    /* You clicked it (right away, on mousedown): fully opaque, brighter, a big bouncy pop. */
    .memory-star.pop {
      opacity: 1; filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.35)) brightness(1.3);
      animation: memory-pop ${PRESS_FOR}s cubic-bezier(0.2, 1.5, 0.4, 1);
      /* Opaque + bright INSTANTLY (no fade-in); it fades back with the normal transition after. */
      transition: transform 180ms cubic-bezier(0.2, 1.4, 0.4, 1), opacity 0s, filter 0s;
    }
    /* A wrong click: a dim shake. */
    .memory-star.wrong { filter: grayscale(0.7) brightness(0.7); animation: memory-shake 0.12s ease-in-out 4; }
    @keyframes memory-spin { from { rotate: 0deg; } to { rotate: 360deg; } }
    @keyframes memory-shake {
      0%, 100% { translate: 0 0; rotate: 0deg; } 25% { translate: -3px 0; rotate: -10deg; } 75% { translate: 3px 0; rotate: 10deg; }
    }
    @keyframes memory-pop { 0% { scale: 1; } 35% { scale: 1.8; } 100% { scale: 1; } }
  `;
  document.head.appendChild(style);
}

function finish(result) {
  const end = endGame;
  endGame = null;
  end?.(result);
}

// One starbit of every colour, in a ring around where he'll sit, kept on screen.
function buildStars(ctx) {
  injectStyles();
  removeStars();
  stars = STARBIT_COLORS.map((color, i) => {
    const angle = -Math.PI / 2 + (i / STARBIT_COLORS.length) * Math.PI * 2; // starting at the top
    const x = center.x + Math.cos(angle) * RING;
    const y = center.y + Math.sin(angle) * RING;
    const el = document.createElement('img');
    el.className = 'memory-star hit'; // .hit: clickable while the game runs
    el.src = starbitImage(color, 1);
    el.alt = '';
    el.draggable = false;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    const index = i;
    el.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (phase !== 'input' || clicked !== null) return;
      clicked = index; // judged at the next tick...
      // ...but the pop and the sound happen right now, so every click feels clicked.
      flash(stars[index], 'pop', PRESS_HOLD, ctx);
      sfx.play('game-pick'); // the starbit pickup clips, at the Games volume
    });
    ctx.stage.appendChild(el);
    return { el, color, x, y };
  });
  // Pop out one after another.
  stars.forEach((s, i) => ctx.after(0.05 * i, () => s.el.classList.add('in'), 'memory: star in'));
}

// Your turn or not: only clickable stars react to hover (see .can-click in injectStyles). Clicks
// outside the 'input' phase are ignored anyway (the mousedown handler checks the phase).
function setClickable(on) {
  for (const s of stars) s.el.classList.toggle('can-click', on);
}

function removeStars() {
  for (const s of stars) s.el.remove();
  stars = [];
}

function flash(star, cls, seconds, ctx) {
  star.el.classList.remove(cls);
  star.el.style.setProperty('--lit-for', `${seconds}s`); // .lit's spin takes exactly as long as it stays lit
  void star.el.offsetWidth; // restart the animation if it's already running
  star.el.classList.add(cls);
  ctx.after(seconds, () => star.el.classList.remove(cls), `memory: ${cls} off`);
}

// Grow the sequence to n starbits by adding random ones to the end (never the same starbit twice
// in a row). Round 1 starts it from empty; each round after keeps it and adds one.
function growSequence(n) {
  while (sequence.length < n) {
    let pick;
    do { pick = Math.floor(Math.random() * stars.length); } while (sequence.length && pick === sequence[sequence.length - 1]);
    sequence.push(pick);
  }
}

function startShow(ctx) {
  growSequence(START_LENGTH + round);
  showIndex = 0;
  lit = false;
  phase = 'show';
  phaseLeft = 0.5; // a beat before the first one lights
  ctx.log('memory-show', { round: round + 1, length: sequence.length });
}

// You got one wrong (or were too slow): the game's over. how = 'wrong' | 'slow' (the finish result).
function endWithResult(ctx, how, line) {
  phase = 'result';
  setClickable(false);
  phaseLeft = RESULT_FOR;
  endedHow = how;
  const best = card.isNewBest();
  ctx.say(best ? LINES.newBest(cleared) : line, RESULT_FOR * 1000);
  const reward = Math.min(MAX_REWARD, cleared * STARBITS_PER_ROUND);
  if (reward > 0) burstStarbits(ctx, reward);
  if (best) {
    requestMood(ctx, 'happy', 'memory high score');
    startJump({ height: rand(18, 24), air: 0.32 });
  }
  ctx.log('memory-end', { score: cleared, reward, length: sequence.length });
}

export default {
  name: 'memory',
  category: 'games',
  priority: 10, // a game: same level as the others

  canStart(ctx, reason) {
    const { pet } = ctx;
    if (pet.mode === 'drag' || pet.mode === 'toss') return false;
    return readyToPlay(ctx, reason); // asked right after a game: "i'm tired"
  },

  start(ctx, end, reason) {
    const { pet } = ctx;
    endGame = end;
    const a = areaOf(ctx);
    // Sit in the middle, with room for the ring (and his speech bubble above it).
    const cx = (a.left + a.right) / 2;
    const cy = Math.max(a.top + RING + STAR_SIZE + 70, Math.min(a.bottom - RING - STAR_SIZE, (a.top + a.bottom) / 2));
    center = { x: cx, y: cy };
    round = 0;
    sequence = [];
    cleared = 0;
    clicked = null;
    played = false;
    phase = 'setup';
    pet.mode = 'memory'; // behaviors stand down
    cancelJump();
    requestMood(ctx, 'playful', 'memory game');
    ctx.say(LINES.intro(), 2500);
    card.start(ctx);
    ctx.log('memory-start', { reason });
  },

  onTick(ctx) {
    const { pet } = ctx;
    if (!endGame || phase === 'done' || phase === 'setup') {
      if (endGame && pet.mode !== 'memory') finish(`interrupted:${pet.mode}`);
      return;
    }
    if (pet.mode !== 'memory') { finish(`interrupted:${pet.mode}`); return; } // grabbed, etc.

    if (phase === 'intro' || phase === 'between') {
      phaseLeft -= TICK_SECONDS;
      if (phaseLeft <= 0) startShow(ctx);
    } else if (phase === 'show') {
      phaseLeft -= TICK_SECONDS;
      if (phaseLeft > 1e-6) return;
      const { on, gap } = showTiming(round);
      if (!lit) {
        if (showIndex >= sequence.length) { // shown them all: your turn
          phase = 'input';
          setClickable(true);
          inputIndex = 0;
          inputLeft = INPUT_FOR;
          played = true;
          ctx.say(LINES.yourTurn(), 1500);
          return;
        }
        flash(stars[sequence[showIndex]], 'lit', on, ctx);
        lit = true;
        phaseLeft = on;
      } else {
        lit = false;
        showIndex++;
        phaseLeft = gap;
      }
    } else if (phase === 'input') {
      inputLeft -= TICK_SECONDS;
      if (clicked !== null) {
        const want = sequence[inputIndex];
        const got = clicked;
        clicked = null;
        if (got === want) {
          inputIndex++;
          inputLeft = INPUT_FOR;
          if (inputIndex >= sequence.length) { // round cleared: one longer next time
            cleared++;
            card.set(cleared);
            round++;
            phase = 'between';
            setClickable(false);
            phaseLeft = BETWEEN_SETS;
            ctx.say(LINES.nextRound(round + 1), BETWEEN_SETS * 1000);
            if (!isJumping()) startJump({ height: rand(10, 14), air: 0.25 });
          }
        } else {
          stars[got].el.classList.remove('pop'); // it shakes instead
          flash(stars[got], 'wrong', 0.6, ctx);
          flash(stars[want], 'lit', 0.9, ctx); // show which one it was
          endWithResult(ctx, 'wrong', LINES.wrong());
        }
      } else if (inputLeft <= 0) {
        flash(stars[sequence[inputIndex]], 'lit', 0.9, ctx); // show which one it was
        endWithResult(ctx, 'slow', LINES.slow());
      }
    } else if (phase === 'result') {
      phaseLeft -= TICK_SECONDS;
      if (phaseLeft <= 0) finish(endedHow);
    }
  },

  update(ctx, dt) {
    const { pet } = ctx;
    if (pet.mode !== 'memory' || phase === 'done') return;
    updateJump(pet, dt);
    pet.squash += (1 - pet.squash) * Math.min(1, dt * 10);
    if (phase === 'setup') {
      // Glide to the middle, then the starbits pop out around him.
      const tx = center.x - pet.size / 2;
      const ty = center.y - pet.size / 2;
      const dx = tx - pet.x;
      const dy = ty - pet.y;
      const d = Math.hypot(dx, dy);
      const step = GLIDE_SPEED * dt;
      if (d <= step || d < 0.5) {
        pet.x = tx;
        pet.y = ty;
        buildStars(ctx);
        phase = 'intro';
        phaseLeft = INTRO_FOR;
      } else {
        pet.x += (dx / d) * step;
        pet.y += (dy / d) * step;
        if (Math.abs(dx) > 1) pet.facing = dx > 0 ? 1 : -1;
      }
    }
  },

  stop(ctx) {
    const { pet } = ctx;
    endGame = null;
    phase = 'done';
    removeStars();
    if (pet.mode === 'memory') pet.mode = 'idle';
    card.end(ctx, played); // saves the score → high score; the card slides away a moment later
    if (played) markPlayed(ctx); // shared rest between games
    played = false;
  },
};
