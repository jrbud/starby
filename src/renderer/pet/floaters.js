// Floating accessories: they follow Starby instead of being stuck to him.
//   balloon    floats a little above him on a string tied to HIS right hand (screen left),
//              drifting behind whichever way he moves, bobbing, string goes taut/slack
//   ufo        flies lazy loops near him (above/beside), always BEHIND him, never over his face
//   starling   (buddy) a baby star fluttering around him like the UFO, a bit closer and quicker.
//              Shows frame 1; now and then sucks its pacifier (a burst of quick 1 ↔ 2 swaps)
//   comet      (buddy) the pet comet: loops like the UFO but floatier (less gravity: a softer
//              spring, so it drifts and overshoots), and does a full spin now and then
//   paul       (buddy) a little alien who WALKS beside his feet instead of flying. He runs to
//              keep up absurdly fast, flipping his two walk frames very very fast while moving
//              (that's the joke), and faces the way he's running
// BUDDIES AND TEXT: while a speech bubble / dialogue / prompt is up, every buddy (UFO included)
// steers out of its box, so they never sit under his words (they're also behind it: z-order).
// They're pointer-events: none like every floater, so they never block clicks or hit-tests.
//   startail   the sparkle trail streams out behind whichever way he's moving (kept pointing the
//              way he last moved when he stops)
//
// Each one is its own little canvas in the stage, inserted BEFORE #pet so it's always drawn
// behind him, and not a `.hit` element (pointer-events: none), so it never blocks clicks.
// They don't spin/squash with him (that's what worn accessories do); they lag behind with a
// spring, which is what makes them feel like they're floating.
//
// THE STRING: a thin line in Starby's outline brown, drawn by code. That's an explicit team
// decision (supplementary lines are OK; character/accessory art is still hand-drawn only).
import { ACCESSORIES } from './accessories.js';

const ART = 2048;
const STRING_COLOR = '#3a2219'; // matches the dark brown outline in the art
const SVG_NS = 'http://www.w3.org/2000/svg';

// Tuning (sizes are in units of Starby's size, so they scale with him)
const BALLOON = { up: 0.72, out: 0.18, drift: 0.75, string: 0.95, k: 12, c: 4.5 };
// lead/maxLead: it aims a little behind the way he's going (0.15s of his motion, at most 0.8 sizes).
// leash: on a fast throw it can't fall more than this far behind; it's towed along instead.
const UFO = { radius: 1.0, height: 0.85, wobble: 0.12, speed: 0.6, k: 8, c: 5, tilt: 14, lead: 0.15, maxLead: 0.8, leash: 2.5 };
const TRAIL = { back: 0.26, down: 0, minSpeed: 50, turn: 8, idleAlpha: 0.9 };
// Buddies (same units). suck*: seconds between pacifier bursts / how long one lasts / per swap.
const STARLING = {
  radius: 0.8, height: 0.45, wobble: 0.16, speed: 1.1, flutter: 3, k: 10, c: 5, tilt: 18, lead: 0.15, maxLead: 0.8, leash: 2.5,
  suckEvery: [3, 7], suckFor: [0.5, 1.1], suckSwap: 0.07,
};
// Softer spring (k, c) than the UFO = floatier. spin*: seconds between spins / how long one takes.
const COMET = {
  radius: 1.15, height: 0.65, wobble: 0.22, speed: 0.45, k: 3.2, c: 2.2, tilt: 10, lead: 0.12, maxLead: 0.8, leash: 3,
  sway: 8, spinEvery: [4, 9], spinFor: 0.9,
};
// side: how far beside his middle Paul stands. speed/accel: very fast (sizes/s, sizes/s²).
// swap: seconds per walk frame while moving (very very fast). hop: little bounce while running.
const PAUL = { side: 0.8, speed: 9, accel: 70, swap: 0.06, hop: 0.05, moving: 0.4, switchSide: 80 };
const TEXT_SELECTOR = '#bubble, .dlg-slot, .event-prompt, .talkbox-text';
const TEXT_MARGIN = 0.15; // sizes of extra room kept around a text box
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const SNAP = 5; // if HE moves this many star-sizes in a single frame (moved in one jump: a reset,
// a game starting), floaters snap to him instead of flying across the screen. Judged by his own
// jump, not by how far behind a floater is: a fast throw leaves the UFO far behind without any
// jump, and snapping then made it teleport.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * @param {object} o
 * @param {HTMLElement} o.stage   where to put the elements (inserted before o.petEl)
 * @param {HTMLElement} o.petEl
 * @param {object} o.art          createAccessoryArt(...) instance
 * @param {() => number} o.size   Starby's size in css px
 * @param {(name: string) => ({x:number,y:number}|null)} o.anchor  a body point on screen (e.g. 'lhand')
 * @param {() => ({x:number,y:number})} o.center  his middle on screen
 * @param {() => ({left:number,top:number,right:number,bottom:number})} [o.area]  usable screen area (Paul stays in it)
 * @param {() => boolean} [o.speaking]  is his speech bubble up
 */
export function createFloaters({ stage, petEl, art, size, anchor, center, area, speaking }) {
  const active = new Map(); // value → state
  const motion = { last: null, vx: 0, vy: 0 }; // his smoothed velocity (px/s)
  let jumped = false; // he moved SNAP+ star-sizes this frame (teleported)
  let textBoxes = []; // text boxes on screen this frame (stage coords), for buddies to avoid

  // Visible text boxes (speech bubble, dialogue answers, event prompts, talkboxes), in stage coords.
  function findText() {
    const out = [];
    const base = stage.getBoundingClientRect();
    for (const el of stage.ownerDocument.querySelectorAll(TEXT_SELECTOR)) {
      if (el.id === 'bubble' && speaking && !speaking()) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || getComputedStyle(el).visibility === 'hidden') continue;
      out.push({ left: r.left - base.left, top: r.top - base.top, right: r.right - base.left, bottom: r.bottom - base.top });
    }
    return out;
  }

  // Move a buddy's target out of any text box (grown by the buddy's half size + a margin), along
  // whichever side is closest. → the adjusted { x, y }.
  function avoidText(st, x, y, S) {
    const hw = (st.c.el.offsetWidth || 0) / 2 + TEXT_MARGIN * S;
    const hh = (st.c.el.offsetHeight || 0) / 2 + TEXT_MARGIN * S;
    for (const r of textBoxes) {
      const l = r.left - hw, t = r.top - hh, rr = r.right + hw, b = r.bottom + hh;
      if (x <= l || x >= rr || y <= t || y >= b) continue;
      const pushes = [[x - l, l, y], [rr - x, rr, y], [y - t, x, t], [b - y, x, b]];
      pushes.sort((p, q) => p[0] - q[0]);
      [, x, y] = pushes[0];
    }
    return { x, y };
  }

  function makeCanvas(def) {
    const s = size() / ART * def.scale; // css px per art px
    const [, , cw, ch] = def.crop;
    const el = document.createElement('canvas');
    const dpr = Math.max(2, window.devicePixelRatio || 1);
    el.width = Math.ceil(cw * s * dpr);
    el.height = Math.ceil(ch * s * dpr);
    Object.assign(el.style, {
      position: 'absolute', left: '0', top: '0', width: `${cw * s}px`, height: `${ch * s}px`,
      pointerEvents: 'none', willChange: 'transform, opacity',
    });
    el.className = 'floater';
    stage.insertBefore(el, petEl); // behind him
    return { el, s, drawn: null };
  }

  // Draw the cropped art once it's loaded (retried every frame until then). Buddies with
  // `frames` are redrawn when state.frame changes (all frames share the crop, so no jumping).
  function paint(state, def) {
    const file = def.frames ? def.frames[state.frame || 0] : def.file;
    if (state.c.drawn === file) return;
    const img = art.get(file);
    if (!img) {
      art.load?.(file);
      return;
    }
    const k = img.width / ART;
    const [x, y, w, h] = def.crop;
    const g = state.c.el.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.clearRect(0, 0, state.c.el.width, state.c.el.height);
    g.drawImage(img, x * k, y * k, w * k, h * k, 0, 0, state.c.el.width, state.c.el.height);
    state.c.drawn = file;
  }

  function add(value) {
    const def = ACCESSORIES[value];
    if (!def || !['float', 'companion', 'trail'].includes(def.kind)) return;
    const state = { def, c: makeCanvas(def), p: null, v: { x: 0, y: 0 }, theta: Math.random() * 6, rot: 0, alpha: 1, frame: 0 };
    if (def.fly === 'paul') { state.side = Math.random() < 0.5 ? -1 : 1; state.facing = -state.side; state.walkT = 0; }
    if (def.kind === 'float') {
      const svg = document.createElementNS(SVG_NS, 'svg');
      Object.assign(svg.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' });
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', STRING_COLOR);
      path.setAttribute('stroke-width', '1.6');
      path.setAttribute('stroke-linecap', 'round');
      svg.append(path);
      stage.insertBefore(svg, state.c.el); // string behind the balloon (and behind him)
      state.svg = svg;
      state.path = path;
    }
    if (def.kind === 'trail') state.dir = { x: 1, y: 0 }; // trail starts out to his left
    active.set(value, state);
  }

  function remove(value) {
    const st = active.get(value);
    if (!st) return;
    st.c.el.remove();
    st.svg?.remove();
    active.delete(value);
  }

  // Spring toward a target: a = k·(target − p) − c·v
  // leash (px, optional): never more than this far from the target; towed along at that distance.
  function spring(st, tx, ty, k, c, dt, leash = Infinity) {
    if (!st.p || jumped) {
      st.p = { x: tx, y: ty };
      st.v = { x: 0, y: 0 };
    }
    st.v.x += (k * (tx - st.p.x) - c * st.v.x) * dt;
    st.v.y += (k * (ty - st.p.y) - c * st.v.y) * dt;
    st.p.x += st.v.x * dt;
    st.p.y += st.v.y * dt;
    const dx = st.p.x - tx;
    const dy = st.p.y - ty;
    const d = Math.hypot(dx, dy);
    if (d > leash) {
      st.p.x = tx + (dx / d) * leash;
      st.p.y = ty + (dy / d) * leash;
      // Drop the speed that points away from the target, so it doesn't fight the leash.
      const away = (st.v.x * dx + st.v.y * dy) / d;
      if (away > 0) { st.v.x -= (away * dx) / d; st.v.y -= (away * dy) / d; }
    }
  }

  function updateBalloon(st, dt, t, S, mid) {
    const { def } = st;
    const hand = anchor(def.hand) || anchor(def.fallbackHand) || mid;
    const drift = -clamp(motion.vx / 250, -1, 1); // drifts behind the way he's moving
    const tx = hand.x + (-BALLOON.out + drift * BALLOON.drift) * S;
    const ty = hand.y - BALLOON.up * S + Math.sin(t * 1.4) * 0.05 * S;
    spring(st, tx, ty, BALLOON.k, BALLOON.c, dt);
    // The string can't stretch: past its length, pull the balloon back and drop outward speed.
    const L = BALLOON.string * S;
    let dx = st.p.x - hand.x;
    let dy = st.p.y - hand.y;
    let d = Math.hypot(dx, dy) || 1;
    if (d > L) {
      st.p.x = hand.x + (dx / d) * L;
      st.p.y = hand.y + (dy / d) * L;
      const out = (st.v.x * dx + st.v.y * dy) / d;
      if (out > 0) { st.v.x -= (out * dx) / d; st.v.y -= (out * dy) / d; }
      dx = st.p.x - hand.x; dy = st.p.y - hand.y; d = L;
    }
    // Lean along the string; knot (bottom of the balloon) sits on the string's end.
    const lean = Math.atan2(dx, -dy) * 0.6;
    const [cx, cy] = def.crop;
    const kx = (def.knot[0] - cx) * st.c.s;
    const ky = (def.knot[1] - cy) * st.c.s;
    st.c.el.style.transformOrigin = `${kx}px ${ky}px`;
    st.c.el.style.transform = `translate(${st.p.x - kx}px, ${st.p.y - ky}px) rotate(${lean}rad)`;
    // String: hand → knot, sagging when slack.
    const slack = Math.max(0, L - d);
    const mx = (hand.x + st.p.x) / 2;
    const my = (hand.y + st.p.y) / 2 + slack * 0.6;
    st.path.setAttribute('d', `M ${hand.x.toFixed(1)} ${hand.y.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${st.p.x.toFixed(1)} ${st.p.y.toFixed(1)}`);
  }

  function updateUfo(st, dt, t, S, mid) {
    st.theta += dt * UFO.speed;
    const lead = clamp(motion.vx * UFO.lead, -UFO.maxLead * S, UFO.maxLead * S);
    const tx = mid.x + Math.sin(st.theta) * UFO.radius * S - lead;
    const ty = mid.y - UFO.height * S + Math.sin(st.theta * 2.1) * UFO.wobble * S;
    const goal = avoidText(st, tx, ty, S); // out from under his speech bubble
    spring(st, goal.x, goal.y, UFO.k, UFO.c, dt, UFO.leash * S);
    const w = st.c.el.offsetWidth || 1;
    const h = st.c.el.offsetHeight || 1;
    const tilt = clamp(st.v.x / 400, -1, 1) * UFO.tilt;
    st.c.el.style.transformOrigin = '50% 50%';
    st.c.el.style.transform = `translate(${st.p.x - w / 2}px, ${st.p.y - h / 2 + Math.sin(t * 2.3) * 2}px) rotate(${tilt}deg)`;
  }

  // Shared by the flying buddies: a loop around him (like the UFO), steered out of text boxes.
  function flyLoop(st, dt, S, mid, P, phase = 0) {
    st.theta += dt * P.speed;
    const lead = clamp(motion.vx * P.lead, -P.maxLead * S, P.maxLead * S);
    const tx = mid.x + Math.sin(st.theta + phase) * P.radius * S - lead;
    const ty = mid.y - P.height * S + Math.sin((st.theta + phase) * 2.1) * P.wobble * S;
    const goal = avoidText(st, tx, ty, S);
    spring(st, goal.x, goal.y, P.k, P.c, dt, P.leash * S);
  }

  function place(st, x, y, rotDeg, mirror = 1) {
    const w = st.c.el.offsetWidth || 1;
    const h = st.c.el.offsetHeight || 1;
    st.c.el.style.transformOrigin = '50% 50%';
    st.c.el.style.transform = `translate(${x - w / 2}px, ${y - h / 2}px) rotate(${rotDeg}deg) scaleX(${mirror})`;
  }

  function updateStarling(st, dt, t, S, mid) {
    flyLoop(st, dt, S, mid, STARLING, Math.PI); // opposite side of the loop from where the UFO would be
    // Pacifier: frame 1, with a burst of quick 1 ↔ 2 swaps every few seconds.
    if (st.nextSuck == null) st.nextSuck = t + rand(...STARLING.suckEvery);
    if (st.suckUntil == null && t >= st.nextSuck) {
      st.suckFrom = t;
      st.suckUntil = t + rand(...STARLING.suckFor);
    }
    if (st.suckUntil != null && t >= st.suckUntil) {
      st.suckUntil = null;
      st.nextSuck = t + rand(...STARLING.suckEvery);
    }
    st.frame = st.suckUntil != null ? Math.floor((t - st.suckFrom) / STARLING.suckSwap) % 2 : 0;
    const tilt = clamp(st.v.x / 400, -1, 1) * STARLING.tilt;
    place(st, st.p.x, st.p.y + Math.sin(t * STARLING.flutter * 2 * Math.PI) * 0.025 * S, tilt);
  }

  function updateComet(st, dt, t, S, mid) {
    flyLoop(st, dt, S, mid, COMET, Math.PI / 2);
    // Now and then a full spin (eased), otherwise a lazy sway.
    if (st.nextSpin == null) st.nextSpin = t + rand(...COMET.spinEvery);
    let spin = 0;
    if (t >= st.nextSpin) {
      const p = (t - st.nextSpin) / COMET.spinFor;
      if (p >= 1) {
        st.nextSpin = t + rand(...COMET.spinEvery);
        st.spinDir = Math.random() < 0.5 ? -1 : 1;
      } else {
        spin = (1 - Math.cos(p * Math.PI)) / 2 * 360 * (st.spinDir || 1);
      }
    }
    const tilt = clamp(st.v.x / 400, -1, 1) * COMET.tilt + Math.sin(t * 0.7) * COMET.sway;
    place(st, st.p.x, st.p.y + Math.sin(t * 1.3) * 0.03 * S, tilt + spin);
  }

  // Paul walks: his FEET go to a spot on the ground beside Starby's feet. Runs there at a silly
  // speed, swapping walk frames very fast while moving, facing the way he runs.
  function updatePaul(st, dt, t, S, mid) {
    const { def } = st;
    // Trail behind the way Starby's going (switch sides only on a clear move, so he doesn't dither).
    if (Math.abs(motion.vx) > PAUL.switchSide) st.side = motion.vx > 0 ? -1 : 1;
    const feetY = mid.y + S / 2; // Starby's feet (bottom of his frame)
    let tx = mid.x + st.side * PAUL.side * S;
    let ty = feetY;
    const a = area?.();
    const w = st.c.el.offsetWidth || 0;
    const h = st.c.el.offsetHeight || 0;
    if (a) {
      // Stay on screen: if his spot is off the edge, stand on Starby's other side.
      if (tx - w / 2 < a.left || tx + w / 2 > a.right) tx = mid.x - st.side * PAUL.side * S;
      tx = clamp(tx, a.left + w / 2, a.right - w / 2);
      ty = clamp(ty, a.top + h, a.bottom);
    }
    const goal = avoidText(st, tx, ty - h / 2, S); // (avoidText works on his middle)
    tx = goal.x;
    ty = goal.y + h / 2;
    if (!st.p || jumped) {
      st.p = { x: tx, y: ty };
      st.v = { x: 0, y: 0 };
    }
    // Run toward the spot: desired speed slows down close in; accelerate hard toward it.
    const dx = tx - st.p.x;
    const dy = ty - st.p.y;
    const d = Math.hypot(dx, dy);
    const want = Math.min(PAUL.speed * S, d * 12);
    const wx = d > 0.5 ? (dx / d) * want : 0;
    const wy = d > 0.5 ? (dy / d) * want : 0;
    const step = PAUL.accel * S * Math.max(0, dt);
    const ex = wx - st.v.x;
    const ey = wy - st.v.y;
    const e = Math.hypot(ex, ey);
    if (e <= step || e < 1e-6) { st.v.x = wx; st.v.y = wy; } else { st.v.x += (ex / e) * step; st.v.y += (ey / e) * step; }
    st.p.x += st.v.x * dt;
    st.p.y += st.v.y * dt;
    const speed = Math.hypot(st.v.x, st.v.y);
    const moving = speed > PAUL.moving * S;
    if (moving) {
      st.walkT += dt;
      st.frame = Math.floor(st.walkT / PAUL.swap) % 2;
      if (Math.abs(st.v.x) > PAUL.moving * S * 0.5) st.facing = st.v.x > 0 ? 1 : -1;
    } else {
      st.walkT = 0;
      st.frame = 0;
    }
    // Feet on st.p: the art's feet line is def.feet (art y) inside the crop.
    const feetFromTop = (def.feet - def.crop[1]) * st.c.s;
    const hop = moving ? Math.abs(Math.sin(st.walkT * Math.PI / PAUL.swap / 2)) * PAUL.hop * S : 0;
    st.c.el.style.transformOrigin = `50% ${feetFromTop}px`;
    // The art walks to the RIGHT; mirror when running left.
    st.c.el.style.transform = `translate(${st.p.x - w / 2}px, ${st.p.y - feetFromTop - hop}px) scaleX(${st.facing})`;
  }

  function updateTrail(st, dt, t, S, mid) {
    const { def } = st;
    const speed = Math.hypot(motion.vx, motion.vy);
    if (speed > TRAIL.minSpeed) {
      // Ease toward the way he's moving.
      const a = Math.min(1, dt * TRAIL.turn);
      const nx = st.dir.x + (motion.vx / speed - st.dir.x) * a;
      const ny = st.dir.y + (motion.vy / speed - st.dir.y) * a;
      const n = Math.hypot(nx, ny) || 1;
      st.dir = { x: nx / n, y: ny / n };
    }
    st.alpha += ((speed > TRAIL.minSpeed ? 1 : TRAIL.idleAlpha) - st.alpha) * Math.min(1, dt * 4);
    // The art streams out to the LEFT of its front end. Moving left → mirror it to stream right.
    const mirrored = st.dir.x < 0;
    const back = Math.atan2(-st.dir.y, -st.dir.x); // direction the trail should point
    let rot = mirrored ? back : back - Math.PI;
    rot = Math.atan2(Math.sin(rot), Math.cos(rot)); // keep it in -π..π
    const [cx, cy] = def.crop;
    const ax = (def.attach[0] - cx) * st.c.s;
    const ay = (def.attach[1] - cy) * st.c.s;
    const px = mid.x - st.dir.x * TRAIL.back * S;
    const py = mid.y - st.dir.y * TRAIL.back * S + TRAIL.down * S;
    st.c.el.style.transformOrigin = `${ax}px ${ay}px`;
    st.c.el.style.transform = `translate(${px - ax}px, ${py - ay}px) rotate(${rot}rad) scaleX(${mirrored ? -1 : 1})`;
    st.c.el.style.opacity = st.alpha.toFixed(2);
  }

  return {
    /** Which accessory values are worn right now (e.g. ['balloon']); others are removed. */
    setActive(values) {
      const want = new Set(values.filter((v) => ['float', 'companion', 'trail'].includes(ACCESSORIES[v]?.kind)));
      for (const v of [...active.keys()]) if (!want.has(v)) remove(v);
      for (const v of want) if (!active.has(v)) add(v);
    },
    /** Every frame, after he has moved. `t` = seconds. */
    update(dt, t) {
      const mid = center();
      const S = size();
      jumped = !!motion.last && Math.hypot(mid.x - motion.last.x, mid.y - motion.last.y) > SNAP * S;
      if (jumped) {
        motion.vx = 0; // a teleport isn't speed (it would fling the trail / balloon drift)
        motion.vy = 0;
      } else if (motion.last && dt > 0) {
        const a = Math.min(1, dt * 6);
        motion.vx += ((mid.x - motion.last.x) / dt - motion.vx) * a;
        motion.vy += ((mid.y - motion.last.y) / dt - motion.vy) * a;
      }
      motion.last = mid;
      textBoxes = [...active.values()].some((st) => st.def.kind === 'companion') ? findText() : [];
      for (const st of active.values()) {
        if (st.def.kind === 'float') updateBalloon(st, dt, t, S, mid);
        else if (st.def.fly === 'starling') updateStarling(st, dt, t, S, mid);
        else if (st.def.fly === 'comet') updateComet(st, dt, t, S, mid);
        else if (st.def.fly === 'paul') updatePaul(st, dt, t, S, mid);
        else if (st.def.kind === 'companion') updateUfo(st, dt, t, S, mid);
        else updateTrail(st, dt, t, S, mid);
        paint(st, st.def); // after the update: it may have picked a new frame
      }
    },
  };
}
