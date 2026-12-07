// ALIEN ATTACK — a RARE random event (about once every 4 hours): the aliens Starby annoyed a long time
// ago are back, and they're still mad. He's honestly just tired of them ("bruhh... they're back").
// Never offered in the dialogue, the game menus or the invites: it only ever happens on its own.
//
//   duck     he runs down to the taskbar and ducks half behind it: "oh no... aliens. again." Seven
//            aliens peek in over the top edge of the screen (LINEUP: green green purple BLUE purple
//            green green).
//   ask      he pops up and asks what to do, with [Let's face them!] [Hide!] around him (showMenu, the
//            same menu as the right-click dialogue). No answer / clicking away = Hide.
//   hide     he ducks all the way behind the taskbar for HIDE_FOR seconds. The aliens come down, look
//            around ("huh? where'd he go?") and fly off. He pops back up: "phew... they're gone."
//   face     the aliens fly down into a line along the top. The blue one (the leader): "there he is! get
//            him!". Starby: "i can dance around your poor aim!"
//   fight    a bullet hell for FIRE_FOR seconds: Starby is stuck to your cursor (move the mouse to dodge;
//            he can't go up into the aliens' band). The aliens scramble around the top, bumping into
//            each other (they never pass through each other: impact + dust effects on every bump) and
//            shoot down at him, lots of bullets, more and in fancier patterns as it goes. His hitbox is
//            small (STARBY_HIT) and the bullets are slow-ish, so it's busy but fair. BULLET SIZE IS
//            INVERTED to his size (Settings → Starby size): a big Starby gets small bullets (easier), a
//            small Starby gets big ones (harder), see BULLET_LEN.
//     hit    ONE hit and he bursts and vanishes (the quit-the-app star burst, fx.js goodbyeBurst). The
//            aliens stop shooting, celebrate, then dive down off the bottom of the screen; no more come.
//            Then a black hole opens and spits him back out: "oh, i forgot i can't die lol". No reward.
//     won    time's up: the aliens run out of bullets. Starby dances; the aliens: "oh..." "we're out of
//            bullets..." "awkward..." "we'll be back!" and they're gone VERY fast (POW: impact + dust
//            where each one was). REWARD starbits burst out of him (a rare event, so a lot).
//     LAST BULLETS: once the aliens stop shooting (out of bullets, or after they hit him) the bullets
//            still in the air can't hurt him any more, and they're never just removed: they keep flying
//            until they've left the screen (the event waits for them), and any still around after
//            LEFTOVER_WAIT pop in a puff of dust + sparkles (popBullets).
//
// ART (the team's, nothing drawn by code): assets/events/aliens/alien-green.png, alien-purple.png,
// alien-blue.png and bullet.png, all on the same 2048×2048 canvas. The bullet is drawn where it sits in
// the alien's cannon, so its spot on that canvas IS the muzzle: bullets leave from exactly there. The
// empty canvas around the bullet is trimmed at load. Effects: the team's impact1/2 + dust1/2
// (../effects.js). The black hole he comes back through is the team's black hole art, the same two
// frames as events/blackHole.js (assets/events/events-1.png / events-2.png), alternating and spinning.
// Missing art: a console warning, and the random timer never starts it (so it can't run invisible).
//
// TIMER: due a random GAP_HOURS after the last one, on the wall clock, remembered in this window's
// localStorage (lives in the app's own data folder), so it still comes round if the app is restarted.
// Checked every CHECK_EVERY seconds; only starts when he's free (idle / walking, happy or playful),
// nothing else is running and you're at the computer. Not a good moment → it tries again next check.
//
// Owns the star via pet.mode = 'aliens' (behaviors stand down). His pointer events are off for the
// whole event (so a click can't grab him mid-dodge and the right-click dialogue can't open), and
// pet.hiding keeps starbit drops and the mood label away. Priority 14 (like the sky events): beats a
// dance, waits for games; a call / fullscreen app / focus (higher) still ends it cleanly.
// DevTools: starby.aliens() (now), starby.aliens(10) (only 10 seconds of shooting, for testing),
//           starby.nextAliens() → minutes until the next one.
import { rand, clamp, approach, speechSafeX } from '../behaviors/motion.js';
import { lineBag } from '../behaviors/chatter.js';
import { requestMood } from '../behaviors/mood.js';
import { burstStarbits } from '../behaviors/starbits.js';
import { launch } from '../behaviors/drag.js';
import { goodbyeBurst } from '../behaviors/fx.js';
import { createEffects } from '../effects.js';
import { createActorBubble, roomStep } from '../actorBubble.js';
import { showMenu, closeMenu } from '../dialogue/dialogue.js';
import { sfx } from '../../shared/sfx.js';

// ---- Tuning ----
const ART_DIR = '../../../assets/events/aliens'; // relative to src/renderer/pet/index.html
const ALIEN_FILES = { green: 'alien-green.png', purple: 'alien-purple.png', blue: 'alien-blue.png' };
const BULLET_FILE = 'bullet.png';
const LINEUP = ['green', 'green', 'purple', 'blue', 'purple', 'green', 'green']; // left to right
const LEADER = 3; // the blue one in the middle does the talking

// Timer
const GAP_HOURS = [3.5, 4.5]; // hours between alien attacks (about every 4 hours)
const CHECK_EVERY = 60; // seconds between "is it time?" checks
const USER_AWAY = 120; // seconds without cursor movement = nobody's watching: wait
const NEXT_KEY = 'starby:aliens:nextAt'; // localStorage: wall-clock ms of the next one

// Sizes (alien box = ALIEN_SIZE × his size, but 7 always fit across the screen)
const ALIEN_SIZE = 1.15;
const ALIEN_HIT = 0.34; // aliens bump as circles this many alien-sizes across (radius)...
const ALIEN_HIT_Y = 0.55; // ...centered this far down their box (the saucer, not the empty canvas)
// His hitbox radius in px (small, bullet-hell style). Fixed, not scaled with him: how hard it is
// comes from the bullets' size (BULLET_LEN), so a big Starby really is easier.
const STARBY_HIT = 14;
const BULLET_HIT = 0.32; // a bullet's hitbox radius, as a share of its smaller side
// A bullet's longest side in px, at Starby's smallest size (50) → his biggest (150), in between in
// proportion. INVERTED on purpose: small Starby = big bullets (harder), big Starby = small ones.
const BULLET_LEN = [40, 17];
const SIZE_RANGE = [50, 150]; // Settings → Starby size (settingsStore.js)
const PEEK_CUT = 0.15; // while peeking, the screen's top edge cuts each alien this far down its art (their eyes show)

// Phases
const DUCK_FOR = 2.6; // seconds: he ducks and says "oh no... aliens"
const PEEK_SHOW = 0.55; // share of him showing while he ducks
const RISE_FOR = 0.35; // seconds popping up before the question
const ASK_FOR = 15; // seconds to answer (then he hides)
const HIDE_FOR = 10; // seconds hidden behind the taskbar
const ENTER_FOR = 1.4; // seconds: aliens fly down into their line
const TAUNT_FOR = 2.2; // seconds of "there he is! get him!"
const REPLY_FOR = 2.4; // seconds of his comeback (you already control him)
const FIRE_FOR = 48; // seconds of shooting (the whole event is about a minute)
const CEASE_MAX = 5; // seconds to let the last bullets clear before the "out of bullets" bit (they're harmless by then)
const LEFTOVER_WAIT = 4; // seconds the end waits for the last bullets to fly off screen; any left then pop (popBullets)
const POW_SPEED = 4200; // px/s: how fast they leave when they're out of bullets
const REWARD = [25, 50]; // starbits for fighting them off

// Movement / shooting
const SCRAMBLE_SPEED = [150, 280]; // px/s, calm → late game
const SCRAMBLE_ACCEL = 900; // px/s²
const RETARGET = [0.7, 1.8]; // seconds between new spots to scramble to
const SHOT_GAP = [1.5, 2.6]; // seconds between one alien's volleys at the start...
const SHOT_GAP_LATE = 0.55; // ...times this by the end (more and more bullets)
const BULLET_SPEED = [160, 210]; // px/s at the start; up to +20% by the end
const FIRST_SHOT = [0.4, 1.8]; // seconds before each alien's first volley
const BUMP_FX_SPEED = 70; // px/s closing speed for a bump to show impact + dust
const BUMP_COOLDOWN = 0.35; // seconds between bump effects for the same pair
const MAX_FX = 30; // cap on effects at once
const FOLLOW_RATE = 28; // how tightly he sticks to the cursor (higher = tighter)
const ATTACH_SPEED = 1600; // px/s max while he first flies over to the cursor

// Black hole (same art as events/blackHole.js: two frames, alternating)
const HOLE_FRAMES = ['../../../assets/events/events-1.png', '../../../assets/events/events-2.png'];
const HOLE_FRAME = 0.25; // seconds per frame
const HOLE_ART_SCALE = 1.46; // the swirl fills ~68% of its canvas: draw the PNGs this much bigger
const HOLE_SIZE = 150; // px
const HOLE_OPEN = 0.45; // seconds to open / close
const SPIT_SPEED = 800; // px/s he's spat out at

const LINES = {
  spot: lineBag(['oh no... aliens. again.', 'bruhh... the aliens are back.', 'ugh. not these guys again...']),
  ask: lineBag(["they're still mad about the... thing. what do we do?", 'bruhh, they found me again. what do we do?']),
  phew: lineBag(["phew... they're gone.", "phew. they're gone... for now."]),
  taunt: lineBag(['there he is! get him!', 'there he is! GET HIM!']),
  reply: lineBag(['i can dance around your poor aim!', "bring it! you couldn't hit a planet!"]),
  where: lineBag(["huh? where'd he go?", 'he was right here...']),
  giveUp: lineBag(["ugh. let's go.", 'fine. next time.']),
  win: lineBag(['too easy. see you never!', 'hehe. they always come back. and they always miss.', 'untouchable. as usual.']),
  back: lineBag(["oh, i forgot i can't die lol", 'ow... they got me. next time tho!', "did you miss me? i'm a star. i don't really do dying"]),
};
// [alien index, line, seconds] — said one after another once they're out of bullets / after a hit.
const OUT_OF_AMMO = [[2, 'oh...', 1.4], [1, "we're out of bullets...", 1.8], [4, 'awkward...', 1.5], [LEADER, "we'll be back!", 1.5]];
const CHEER = [[LEADER, 'we got him!!', 1.2], [5, 'finally!!', 1.1], [2, 'woohoo!', 1.0]];

// ---- Art ----
const art = { state: 'idle', aliens: {}, bullet: null, muzzle: { x: 0.5, y: 0.78 }, bulletFrac: { w: 0.16, h: 0.2 } };

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });
}

// Loads the aliens and the bullet. The bullet's empty canvas is trimmed; where it sat on the canvas is
// remembered as the muzzle (the cannon), as a share of the alien's box.
function loadArt() {
  if (art.state !== 'idle') return;
  art.state = 'loading';
  const alienJobs = Object.entries(ALIEN_FILES).map(([color, file]) => loadImage(`${ART_DIR}/${file}`)
    .then((img) => createImageBitmap(img, { resizeWidth: 320, resizeHeight: 320, resizeQuality: 'high' }).catch(() => img))
    .then((bmp) => { art.aliens[color] = bmp; }));
  const bulletJob = loadImage(`${ART_DIR}/${BULLET_FILE}`).then((img) => {
    const N = 512; // find the bullet on a small copy (fast), then cut it out of the full-size art
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, N, N);
    const { data } = g.getImageData(0, 0, N, N);
    let x0 = N, y0 = N, x1 = -1, y1 = -1;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (data[(y * N + x) * 4 + 3] > 20) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) throw new Error(`${ART_DIR}/${BULLET_FILE} is empty`);
    const k = img.naturalWidth / N;
    const sw = (x1 - x0 + 1) * k;
    const sh = (y1 - y0 + 1) * k;
    art.muzzle = { x: (x0 + x1 + 1) / 2 / N, y: (y0 + y1 + 1) / 2 / N };
    art.bulletFrac = { w: (x1 - x0 + 1) / N, h: (y1 - y0 + 1) / N };
    return createImageBitmap(img, x0 * k, y0 * k, sw, sh, { resizeWidth: 96, resizeHeight: Math.max(1, Math.round((96 * sh) / sw)), resizeQuality: 'high' });
  }).then((bmp) => { art.bullet = bmp; });
  Promise.all([...alienJobs, bulletJob])
    .then(() => { art.state = 'ready'; })
    .catch((err) => {
      art.state = 'missing';
      console.warn(`[alien-attack] missing art (${err.message}): add the PNGs to assets/events/aliens/ (see alienAttack.js)`);
    });
}

// ---- State ----
let endIt = null;
let run = null; // everything about the current attack (see start)
let fx = null; // our own effects player (impact / dust), ../effects.js
let canvas = null; // aliens + bullets are drawn here, behind him
let bubble = null; // the aliens' talkbox { box (../actorBubble.js), hideAt, who }
let holeEl = null;
let styled = false;
let fireForOverride = null; // starby.aliens(10)
let lastCursor = { x: -9999, y: -9999 };
let cursorMovedAt = -Infinity;
let nextCheckAt = 0;
let memoryNextAt = null; // used if localStorage isn't available

const areaOf = (ctx) => (ctx.area ? ctx.area() : { left: 0, top: 0, right: ctx.stageWidth(), bottom: ctx.groundY() + ctx.pet.size });
const centerOf = (pet) => ({ x: pet.x + pet.size / 2, y: pet.y + pet.size / 2 });
const cursorOn = (c) => c.x > -1000 && c.y > -1000;
const lerp = (a, b, k) => a + (b - a) * k;
const deg = (r) => (r * 180) / Math.PI;
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

function readNextAt() {
  try {
    const v = Number(localStorage.getItem(NEXT_KEY));
    if (Number.isFinite(v) && v > 0) return v;
  } catch { /* storage blocked: use memory */ }
  return memoryNextAt;
}
function writeNextAt(ms) {
  memoryNextAt = ms;
  try { localStorage.setItem(NEXT_KEY, String(Math.round(ms))); } catch { /* memory only */ }
}
const newGap = () => rand(...GAP_HOURS) * 3600 * 1000;

function finish(result) {
  const end = endIt;
  endIt = null;
  end?.(result);
}

function injectStyles() {
  if (styled || document.getElementById('alien-attack-styles')) return;
  styled = true;
  const style = document.createElement('style');
  style.id = 'alien-attack-styles';
  style.textContent = `
    .alien-hole {
      position: absolute; left: 0; top: 0; width: ${HOLE_SIZE}px; height: ${HOLE_SIZE}px; pointer-events: none;
      transition: scale ${HOLE_OPEN}s cubic-bezier(0.3, 1.4, 0.5, 1); scale: 0;
    }
    .alien-hole.open { scale: 1; }
    .alien-hole .frames { position: absolute; inset: ${(-(HOLE_ART_SCALE - 1) / 2) * 100}%; animation: alien-hole-spin 2.4s linear infinite; }
    .alien-hole img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
    .alien-hole img + img { animation: alien-hole-flip ${HOLE_FRAME * 2}s steps(1) infinite; }
    @keyframes alien-hole-spin { to { rotate: 360deg; } }
    @keyframes alien-hole-flip { 0% { opacity: 0; } 50% { opacity: 1; } }
  `;
  document.head.appendChild(style);
}

// ---- Him ----
// Floating accessories (balloon, UFO, trail, ribbon) go with him when he hides or vanishes.
function setFloatersVisible(ctx, on) {
  for (const el of ctx.stage.querySelectorAll(':scope > .floater, :scope > svg')) el.style.visibility = on ? '' : 'hidden';
}
function setVisible(ctx, on) {
  ctx.petEl.style.opacity = on ? '' : '0';
  setFloatersVisible(ctx, on);
}
// Ducking behind the taskbar: everything of him below the usable screen's bottom edge is clipped away.
function applyDuckClip(ctx, a) {
  const { pet, petEl } = ctx;
  const cut = clamp(pet.y + pet.size - a.bottom, 0, pet.size);
  petEl.style.clipPath = cut > 0 ? `inset(0px 0px ${cut}px 0px)` : '';
  const gone = cut >= pet.size - 0.5;
  petEl.style.opacity = gone ? '0' : '';
  setFloatersVisible(ctx, cut <= 0);
}
function clearDuckClip(ctx) {
  ctx.petEl.style.clipPath = '';
}
function moveHimToward(pet, tx, ty, speed, dt) {
  const dx = tx - pet.x;
  const dy = ty - pet.y;
  const d = Math.hypot(dx, dy);
  if (d <= speed * dt || d < 0.5) { pet.x = tx; pet.y = ty; return true; }
  pet.x += (dx / d) * speed * dt;
  pet.y += (dy / d) * speed * dt;
  return false;
}

// ---- Aliens ----
function alienSize(ctx, a) {
  return Math.max(48, Math.min(ctx.pet.size * ALIEN_SIZE, (a.right - a.left) / (LINEUP.length + 1.5)));
}
function band(a, A) {
  const top = a.top + A / 2 + 8;
  const height = clamp((a.bottom - a.top) * 0.18, A * 0.6, A * 2.2);
  return { top, bottom: top + height };
}
function lineSpot(a, A, i) {
  return { x: a.left + ((i + 1) * (a.right - a.left)) / (LINEUP.length + 1), y: a.top + A / 2 + 8 };
}
const hitCenter = (al, A) => ({ x: al.x, y: al.y - A / 2 + ALIEN_HIT_Y * A });
const muzzleOf = (al, A) => ({ x: al.x - A / 2 + art.muzzle.x * A, y: al.y - A / 2 + art.muzzle.y * A });

function makeAliens(a, A) {
  return LINEUP.map((color, i) => {
    const spot = lineSpot(a, A, i);
    return {
      color, x: spot.x, y: a.top - A, vx: 0, vy: 0, rot: 0, bobT: rand(0, 6), hop: 0,
      mode: 'peek', target: { ...spot }, retargetIn: rand(...RETARGET), nextShot: rand(...FIRST_SHOT), queue: [],
    };
  });
}

function setAliens(mode) {
  for (const al of run.aliens) al.mode = mode;
}

function moveAliens(ctx, dt, a, A) {
  const { aliens } = run;
  const k = run.fireK;
  const b = band(a, A);
  for (const al of aliens) {
    const ox = al.x;
    const oy = al.y;
    al.bobT += dt;
    if (al.mode === 'peek' || al.mode === 'form') {
      const i = aliens.indexOf(al);
      const spot = lineSpot(a, A, i);
      const ty = al.mode === 'peek' ? a.top - A * PEEK_CUT + A / 2 : spot.y;
      al.x += (spot.x - al.x) * ease(al.mode === 'peek' ? 5 : 3.5, dt);
      al.y += (ty - al.y) * ease(al.mode === 'peek' ? 5 : 3.5, dt);
      al.vx = (al.x - ox) / Math.max(dt, 1e-3);
      al.vy = (al.y - oy) / Math.max(dt, 1e-3);
    } else if (al.mode === 'scramble' || al.mode === 'search') {
      al.retargetIn -= dt;
      if (al.retargetIn <= 0) {
        al.retargetIn = rand(...RETARGET);
        const reach = (a.right - a.left) * 0.25;
        al.target = {
          x: clamp(al.x + rand(-reach, reach), a.left + A * 0.6, a.right - A * 0.6),
          y: rand(b.top, b.bottom),
        };
      }
      const max = al.mode === 'search' ? SCRAMBLE_SPEED[0] * 0.6 : lerp(...SCRAMBLE_SPEED, k);
      const dx = al.target.x - al.x;
      const dy = al.target.y - al.y;
      const d = Math.hypot(dx, dy) || 1;
      al.vx += (dx / d) * SCRAMBLE_ACCEL * dt;
      al.vy += (dy / d) * SCRAMBLE_ACCEL * dt;
      const sp = Math.hypot(al.vx, al.vy);
      if (sp > max) { al.vx *= max / sp; al.vy *= max / sp; }
      if (d < 20) { al.vx *= Math.exp(-dt * 4); al.vy *= Math.exp(-dt * 4); }
      al.x += al.vx * dt;
      al.y += al.vy * dt;
      al.y = clamp(al.y, b.top - A * 0.2, b.bottom + A * 0.2);
    } else if (al.mode === 'hover' || al.mode === 'cheer') {
      al.vx *= Math.exp(-dt * 3);
      al.vy *= Math.exp(-dt * 3);
      al.x += al.vx * dt;
      al.y += al.vy * dt;
      al.hop = al.mode === 'cheer' ? Math.abs(Math.sin(al.bobT * 9)) * A * 0.14 : approach(al.hop, 0, dt, 10);
    } else if (al.mode === 'dive') {
      al.vy = Math.min(2200, al.vy + 2600 * dt);
      al.x += al.vx * dt;
      al.y += al.vy * dt;
    } else if (al.mode === 'leave') {
      al.vy = Math.max(-1400, al.vy - 1200 * dt);
      al.y += al.vy * dt;
    } else if (al.mode === 'pow') {
      al.y += al.vy * dt;
    }
    al.rot = approach(al.rot, clamp(al.vx * 0.0012, -0.3, 0.3), dt, 8);
  }
  bumpAliens(ctx, a, A);
}

// They never pass through each other: overlapping aliens are pushed apart and bounce off (equal masses).
// A real bump (closing fast enough) shows the impact + dust effects where they hit.
function bumpAliens(ctx, a, A) {
  const { aliens } = run;
  const R = ALIEN_HIT * A;
  const solid = (al) => al.mode === 'scramble' || al.mode === 'search' || al.mode === 'hover' || al.mode === 'cheer';
  for (let i = 0; i < aliens.length; i++) {
    const p = aliens[i];
    if (!solid(p)) continue;
    for (let j = i + 1; j < aliens.length; j++) {
      const q = aliens[j];
      if (!solid(q)) continue;
      const pc = hitCenter(p, A);
      const qc = hitCenter(q, A);
      let dx = qc.x - pc.x;
      let dy = qc.y - pc.y;
      let d = Math.hypot(dx, dy);
      if (d >= R * 2) continue;
      if (d < 0.01) { dx = 1; dy = 0; d = 1; }
      const nx = dx / d;
      const ny = dy / d;
      const push = (R * 2 - d) / 2;
      p.x -= nx * push; p.y -= ny * push;
      q.x += nx * push; q.y += ny * push;
      const closing = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny; // > 0 = moving into each other
      if (closing > 0) {
        p.vx -= closing * nx; p.vy -= closing * ny;
        q.vx += closing * nx; q.vy += closing * ny;
        p.retargetIn = Math.min(p.retargetIn, 0.15); // knocked off course: pick a new spot
        q.retargetIn = Math.min(q.retargetIn, 0.15);
        const key = `${i}-${j}`;
        if (closing > BUMP_FX_SPEED && run.t - (run.bumps[key] ?? -9) > BUMP_COOLDOWN) {
          run.bumps[key] = run.t;
          bumpFx(pc.x + nx * R, pc.y + ny * R, Math.atan2(ny, nx), A, closing);
        }
      }
    }
    // The sides of the screen are walls too.
    const pc = hitCenter(p, A);
    if (pc.x - R < a.left && p.vx < 0) wallBump(p, 'left', A, a);
    else if (pc.x + R > a.right && p.vx > 0) wallBump(p, 'right', A, a);
  }
}

function wallBump(al, side, A, a) {
  const speed = Math.abs(al.vx);
  al.vx = -al.vx * 0.8;
  al.retargetIn = Math.min(al.retargetIn, 0.15);
  if (side === 'left') al.x = a.left + ALIEN_HIT * A;
  else al.x = a.right - ALIEN_HIT * A;
  if (speed > BUMP_FX_SPEED) {
    const c = hitCenter(al, A);
    bumpFx(side === 'left' ? a.left : a.right, c.y, side === 'left' ? Math.PI : 0, A, speed);
  }
}

// Impact lines + a dust puff at a contact point. `angle` points from the alien into what it hit
// (impact art is drawn for a wall on the RIGHT; dust is drawn sitting on a floor).
function bumpFx(x, y, angle, A, speed) {
  if (!fx || fx.count() > MAX_FX) return;
  const k = clamp((speed - BUMP_FX_SPEED) / 300, 0, 1);
  const S = A * (0.75 + 0.3 * k);
  fx.play('impact', { x: x - Math.cos(angle) * S * 0.45, y: y - Math.sin(angle) * S * 0.45, size: S, rotate: deg(angle), life: 0.3 + 0.1 * k, every: 0.06, front: true });
  const D = A * (0.6 + 0.25 * k);
  fx.play('dust', {
    x: x - Math.cos(angle) * D * 0.43, y: y - Math.sin(angle) * D * 0.43, size: D, rotate: deg(angle) - 90,
    life: 0.45 + 0.15 * k, every: 0.1, drift: { x: -Math.cos(angle) * D * 0.15, y: -Math.sin(angle) * D * 0.15 }, grow: 0.15,
  });
  if (run && run.t - run.lastBumpSound > 0.4) {
    run.lastBumpSound = run.t;
    sfx.play('explode', { volume: 0.25 + 0.2 * k });
  }
}

// ---- Shooting ----
function pickPattern(k) {
  const table = k < 0.3
    ? [['single', 5], ['down', 3], ['spread3', 2]]
    : k < 0.65
      ? [['single', 2.5], ['spread3', 3], ['fan5', 2.5], ['burst', 2]]
      : [['spread3', 2], ['fan5', 3], ['burst', 2.5], ['ring', 2.5]];
  const total = table.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [name, w] of table) { r -= w; if (r <= 0) return name; }
  return table[0][0];
}

function shoot(al, angle, speed) {
  const m = muzzleOf(al, run.A);
  run.bullets.push({ x: m.x, y: m.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
}

function volley(ctx, al) {
  const k = run.fireK;
  const A = run.A;
  const m = muzzleOf(al, A);
  const s = centerOf(ctx.pet);
  // Aimed at him, but always somewhere downward.
  const aim = clamp(Math.atan2(s.y - m.y, s.x - m.x), 0.3, Math.PI - 0.3);
  const speed = rand(...BULLET_SPEED) * (1 + 0.2 * k);
  const pattern = pickPattern(k);
  if (pattern === 'single') shoot(al, aim + rand(-0.15, 0.15), speed);
  else if (pattern === 'down') shoot(al, Math.PI / 2, speed);
  else if (pattern === 'spread3') for (const off of [-0.22, 0, 0.22]) shoot(al, aim + off, speed * 0.92);
  else if (pattern === 'fan5') for (let i = 0; i < 5; i++) shoot(al, aim - 0.5 + i * 0.25, speed * 0.85);
  else if (pattern === 'burst') { shoot(al, aim, speed * 1.1); al.queue.push({ in: 0.13, aimed: true, speed: speed * 1.1 }, { in: 0.26, aimed: true, speed: speed * 1.1 }); }
  else if (pattern === 'ring') { const n = 9; for (let i = 0; i < n; i++) shoot(al, 0.35 + (i * (Math.PI - 0.7)) / (n - 1), speed * 0.75); }
  al.nextShot = rand(...SHOT_GAP) * lerp(1, SHOT_GAP_LATE, k);
  run.shots += 1;
}

function updateShooting(ctx, dt) {
  for (const al of run.aliens) {
    for (let i = al.queue.length - 1; i >= 0; i--) {
      const q = al.queue[i];
      q.in -= dt;
      if (q.in <= 0) {
        al.queue.splice(i, 1);
        const m = muzzleOf(al, run.A);
        const s = centerOf(ctx.pet);
        shoot(al, clamp(Math.atan2(s.y - m.y, s.x - m.x), 0.3, Math.PI - 0.3), q.speed);
      }
    }
    al.nextShot -= dt;
    if (al.nextShot <= 0) volley(ctx, al);
  }
}

function updateBullets(dt, a) {
  const list = run.bullets;
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.y > a.bottom + 40 || b.y < a.top - 80 || b.x < a.left - 40 || b.x > a.right + 40) list.splice(i, 1);
  }
}

// A bullet's on-screen size: its longest side from BULLET_LEN (inverted to his size), keeping the art's shape.
function bulletDims(ctx) {
  const t = clamp((ctx.pet.size - SIZE_RANGE[0]) / (SIZE_RANGE[1] - SIZE_RANGE[0]), 0, 1);
  const len = lerp(BULLET_LEN[0], BULLET_LEN[1], t);
  const { w, h } = art.bulletFrac;
  const k = len / Math.max(w, h);
  return { w: w * k, h: h * k };
}

// The bullets still in the air pop where they are (dust + a sparkle) instead of vanishing.
function popBullets(ctx) {
  if (!run || !run.bullets.length) return;
  const { w: bw, h: bh } = bulletDims(ctx);
  const size = Math.max(bw, bh) * 2.4;
  for (const b of run.bullets) {
    if (!fx || fx.count() > MAX_FX + 40) break;
    fx.play('dust', { x: b.x, y: b.y, size, rotate: rand(0, 360), life: 0.5, every: 0.1, grow: 0.3 });
    fx.play('starcloud', { x: b.x, y: b.y, size: size * 0.7, rotate: rand(-30, 30), life: 0.55, every: 0.1, drift: { x: 0, y: -size * 0.3 }, grow: -0.2 });
  }
  run.bullets.length = 0;
}

// End the event once the last (harmless) bullets have flown off; after `overBy` ≥ LEFTOVER_WAIT
// seconds of waiting, the ones still on screen pop instead.
function finishWhenClear(ctx, result, overBy) {
  if (run.bullets.length && overBy < LEFTOVER_WAIT) return;
  popBullets(ctx);
  finish(result);
}

// Did a bullet touch him? Returns the bullet or null.
function bulletHit(ctx) {
  const { pet } = ctx;
  const c = centerOf(pet);
  const { w: bw, h: bh } = bulletDims(ctx);
  const r = STARBY_HIT + BULLET_HIT * Math.min(bw, bh);
  for (const b of run.bullets) {
    if ((b.x - c.x) ** 2 + (b.y - c.y) ** 2 <= r * r) return b;
  }
  return null;
}

// ---- Drawing (aliens + bullets on one canvas behind him; never blocks clicks) ----
function ensureCanvas(ctx) {
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'alien-attack';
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
  canvas.style.display = '';
  return dpr;
}

function draw(ctx, a) {
  const dpr = ensureCanvas(ctx);
  const g = canvas.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.save();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.beginPath();
  g.rect(a.left, a.top, a.right - a.left, a.bottom - a.top); // the taskbar covers anything below
  g.clip();
  g.imageSmoothingQuality = 'high';
  const A = run.A;
  // Bullets first, so they come out from under the cannon.
  if (art.bullet) {
    const { w: bw, h: bh } = bulletDims(ctx);
    for (const b of run.bullets) {
      const ang = Math.atan2(b.vy, b.vx) - Math.PI / 2; // the art points down
      const c = Math.cos(ang) * dpr;
      const s = Math.sin(ang) * dpr;
      g.setTransform(c, s, -s, c, b.x * dpr, b.y * dpr);
      g.drawImage(art.bullet, -bw / 2, -bh / 2, bw, bh);
    }
  }
  for (const al of run.aliens) {
    const img = art.aliens[al.color];
    if (!img || al.mode === 'gone') continue;
    const bob = Math.sin(al.bobT * 2.4) * A * 0.04 - al.hop;
    const c = Math.cos(al.rot) * dpr;
    const s = Math.sin(al.rot) * dpr;
    g.setTransform(c, s, -s, c, al.x * dpr, (al.y + bob) * dpr);
    g.drawImage(img, -A / 2, -A / 2, A, A);
  }
  g.restore();
}

function hideCanvas() {
  if (!canvas) return;
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  canvas.style.display = 'none';
}

// ---- The aliens' talking (the team's talkbox art, tail up, under the alien who talks) ----
// ../actorBubble.js: the same bubble, sizes and rules as Starby's own. Under the speaker, tail up at
// them (above them if there's no room under). Near a side edge, the speaking alien drifts in so the
// tail lands on them (while they're free to: hovering, cheering, searching, scrambling).
function alienSay(ctx, who, text, seconds) {
  if (!bubble) bubble = { box: createActorBubble(ctx.stage), hideAt: 0, who: 0 };
  bubble.box.say(text);
  bubble.who = who;
  bubble.hideAt = run.t + seconds;
  placeBubble(ctx);
}

// The saucer's visible top / bottom inside its A×A box (the art has empty canvas around it).
const SAUCER_TOP = 0.3;
const SAUCER_BOTTOM = 0.45;
const DRIFTS = ['hover', 'cheer', 'search', 'scramble']; // modes where the speaker may drift in from an edge

function placeBubble(ctx, dt = 0) {
  if (!bubble) return;
  const al = run && run.aliens[bubble.who];
  if (!run || run.t >= bubble.hideAt || !al || al.mode === 'gone') {
    bubble.box.hide();
    return;
  }
  const A = run.A;
  const y = al.y + Math.sin(al.bobT * 2.4) * A * 0.04 - al.hop; // (drawn with the same bob, see draw)
  const shift = bubble.box.place({ x: al.x, top: y - SAUCER_TOP * A, bottom: y + SAUCER_BOTTOM * A }, areaOf(ctx), 'below');
  if (shift && dt && DRIFTS.includes(al.mode)) {
    const step = roomStep(shift, dt);
    al.x += step;
    if (al.target) al.target.x += step;
  }
}

function hideBubble() {
  if (!bubble) return;
  bubble.hideAt = 0;
  bubble.box.hide();
}

// Lines said one after another: [[who, text, seconds], ...] starting `at` seconds into the phase.
function script(ctx, lines, phaseT) {
  let t = 0;
  for (let i = 0; i < lines.length; i++) {
    const [who, text, seconds] = lines[i];
    if (phaseT >= t && !run.said.has(`${run.phase}:${i}`)) {
      run.said.add(`${run.phase}:${i}`);
      alienSay(ctx, who, text, seconds);
    }
    t += seconds;
  }
  return t; // total length
}

// ---- Black hole (he comes back through one after a hit) ----
function openHole(ctx, at) {
  injectStyles();
  if (!holeEl) {
    holeEl = document.createElement('div');
    holeEl.className = 'alien-hole';
    const frames = document.createElement('div');
    frames.className = 'frames';
    for (const src of HOLE_FRAMES) {
      const img = document.createElement('img');
      img.src = src;
      img.alt = '';
      img.draggable = false;
      img.onerror = () => console.warn(`[alien-attack] missing art: ${src}`);
      frames.appendChild(img);
    }
    holeEl.appendChild(frames);
  }
  holeEl.style.left = `${at.x - HOLE_SIZE / 2}px`;
  holeEl.style.top = `${at.y - HOLE_SIZE / 2}px`;
  if (!holeEl.parentNode) {
    if (ctx.petEl.parentNode === ctx.stage) ctx.stage.insertBefore(holeEl, ctx.petEl);
    else ctx.stage.appendChild(holeEl);
  }
  holeEl.classList.remove('open');
  void holeEl.offsetWidth; // so the open animation plays again
  holeEl.classList.add('open');
}
function closeHole() {
  holeEl?.classList.remove('open');
}

// ---- Phases ----
function setPhase(name) {
  run.phase = name;
  run.phaseT = 0;
}

function phaseDuck(ctx, dt, a) {
  const { pet } = ctx;
  if (!run.said.has('duck:spot')) { run.said.add('duck:spot'); ctx.say(LINES.spot(), DUCK_FOR * 1000); }
  moveHimToward(pet, pet.x, a.bottom - pet.size * PEEK_SHOW, 700, dt);
  applyDuckClip(ctx, a);
  if (run.phaseT >= DUCK_FOR) setPhase('rise');
}

function phaseRise(ctx, dt, a) {
  const { pet } = ctx;
  moveHimToward(pet, pet.x, a.bottom - pet.size - 6, 900, dt);
  applyDuckClip(ctx, a);
  if (run.phaseT >= RISE_FOR) {
    clearDuckClip(ctx);
    setFloatersVisible(ctx, true);
    setPhase('ask');
    run.answer = null;
    showMenu(ctx, {
      line: LINES.ask(),
      options: [
        { label: "Let's face them!", onPick: () => { run.answer = 'face'; } },
        { label: 'Hide!', onPick: () => { run.answer = 'hide'; } },
      ],
      onCancel: () => { run.answer = 'hide'; }, // clicked away: he hides
    });
  }
}

function phaseAsk(ctx) {
  const answer = run.answer || (run.phaseT >= ASK_FOR ? 'hide' : null);
  if (!answer) return;
  closeMenu(ctx);
  ctx.log('alien-attack-answer', { answer });
  if (answer === 'face') {
    ctx.pet.faceOverride = 'up';
    setAliens('form');
    setPhase('enter');
  } else {
    ctx.pet.faceOverride = null;
    setAliens('form');
    setPhase('hide');
  }
}

function phaseHide(ctx, dt, a) {
  const { pet } = ctx;
  const t = run.phaseT;
  if (t < HIDE_FOR) moveHimToward(pet, pet.x, a.bottom + 4, 500, dt); // all the way down
  else moveHimToward(pet, pet.x, a.bottom - pet.size - 6, 600, dt); // pop back up
  applyDuckClip(ctx, a);
  if (t >= 1.2 && !run.said.has('hide:search')) { run.said.add('hide:search'); setAliens('search'); }
  if (t >= 2.4 && !run.said.has('hide:where')) { run.said.add('hide:where'); alienSay(ctx, LEADER, LINES.where(), 2); }
  if (t >= 5 && !run.said.has('hide:giveup')) { run.said.add('hide:giveup'); alienSay(ctx, 1, LINES.giveUp(), 1.4); }
  if (t >= 6.4 && !run.said.has('hide:leave')) {
    run.said.add('hide:leave');
    for (const al of run.aliens) { al.mode = 'leave'; al.vy = -rand(80, 240); }
  }
  if (t >= HIDE_FOR + 0.6 && !run.said.has('hide:phew')) {
    run.said.add('hide:phew');
    clearDuckClip(ctx);
    setVisible(ctx, true);
    ctx.pet.hiding = false;
    ctx.say(LINES.phew(), 2600);
  }
  if (t >= HIDE_FOR + 1.6) finish('hid');
}

function phaseEnter(ctx, dt, a) {
  const { pet } = ctx;
  // He floats up off the taskbar a little, looking up at them.
  moveHimToward(pet, pet.x, a.bottom - pet.size - (a.bottom - a.top) * 0.2, 500, dt);
  if (run.phaseT >= ENTER_FOR) {
    setAliens('hover');
    setPhase('taunt');
    alienSay(ctx, LEADER, LINES.taunt(), TAUNT_FOR);
  }
}

// Stuck to the cursor (but never up in the aliens' band, and never past the screen's edges).
function followCursor(ctx, dt, a, maxSpeed = Infinity) {
  const { pet, cursor } = ctx;
  if (!cursorOn(cursor)) return;
  const S = pet.size;
  const b = band(a, run.A);
  const minY = b.bottom + run.A * 0.5 + S * 0.6;
  const cx = clamp(cursor.x, a.left + S / 2, a.right - S / 2);
  const cy = clamp(cursor.y, Math.min(minY, a.bottom - S / 2), a.bottom - S / 2);
  const c = centerOf(pet);
  let nx = c.x + (cx - c.x) * ease(FOLLOW_RATE, dt);
  let ny = c.y + (cy - c.y) * ease(FOLLOW_RATE, dt);
  const step = Math.hypot(nx - c.x, ny - c.y);
  const lim = maxSpeed * dt;
  if (step > lim) { nx = c.x + ((nx - c.x) / step) * lim; ny = c.y + ((ny - c.y) / step) * lim; }
  const vx = (nx - c.x) / Math.max(dt, 1e-3);
  pet.x = nx - S / 2;
  pet.y = ny - S / 2;
  pet.rotation = approach(pet.rotation || 0, clamp(vx / 3000, -0.35, 0.35), dt, 10); // leans into it
  pet.facing = vx > 20 ? 1 : vx < -20 ? -1 : pet.facing;
  pet.bob = 0;
  pet.squash = approach(pet.squash, 1, dt, 10);
}

function phaseTaunt(ctx) {
  if (run.phaseT >= TAUNT_FOR) {
    setPhase('reply');
    ctx.pet.faceOverride = 'playful';
    ctx.say(LINES.reply(), REPLY_FOR * 1000);
  }
}

function phaseReply(ctx, dt, a) {
  followCursor(ctx, dt, a, ATTACH_SPEED); // you already have him: get ready
  if (run.phaseT >= REPLY_FOR) {
    setAliens('scramble');
    setPhase('fight');
    ctx.log('alien-attack-fight', { fireFor: run.fireFor });
  }
}

function phaseFight(ctx, dt, a) {
  followCursor(ctx, dt, a);
  run.fireK = clamp(run.phaseT / run.fireFor, 0, 1);
  updateShooting(ctx, dt);
  const hit = bulletHit(ctx);
  if (hit) return gotHit(ctx, hit);
  if (run.phaseT >= run.fireFor) {
    setAliens('hover'); // out of bullets: they stop and hover
    setPhase('cease');
  }
}

function phaseCease(ctx, dt, a) {
  followCursor(ctx, dt, a);
  // Out of bullets: the ones still flying can't hurt him any more (and keep flying off, see LAST BULLETS).
  if (run.bullets.length === 0 || run.phaseT >= CEASE_MAX) {
    setPhase('won');
    ctx.pet.faceOverride = 'dancing';
    run.danceX = ctx.pet.x;
    ctx.log('alien-attack-end', { result: 'won', shots: run.shots });
  }
}

// He dances (bounce, sway, a spin every few beats) while they realise they're out of bullets.
function dance(ctx, dt) {
  const { pet } = ctx;
  const S = pet.size;
  run.danceT += dt;
  const beat = run.danceT / 0.5;
  const bounce = Math.abs(Math.sin(Math.PI * beat));
  const bar = beat % 8;
  let rotation = Math.sin(Math.PI * beat) * 0.22;
  if (bar >= 6) { const p = (bar - 6) / 2; rotation = (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2) * Math.PI * 2; }
  pet.rotation = rotation;
  pet.bob = -bounce * 0.12 * S;
  pet.squash = approach(pet.squash, 1 + 0.06 * Math.cos(2 * Math.PI * beat), dt, 18);
  pet.x = approach(pet.x, speechSafeX(ctx, run.danceX) + Math.sin((Math.PI * beat) / 2) * S * 0.12, dt, 10); // (room for his bubble)
}

function phaseWon(ctx, dt) {
  dance(ctx, dt);
  const total = script(ctx, OUT_OF_AMMO, run.phaseT);
  if (run.phaseT >= total && !run.said.has('won:pow')) {
    run.said.add('won:pow');
    pow(ctx);
  }
  if (run.phaseT >= total + 0.5 && !run.said.has('won:reward')) {
    run.said.add('won:reward');
    const n = Math.round(rand(...REWARD));
    burstStarbits(ctx, n);
    ctx.say(LINES.win(), 2800);
    ctx.log('alien-attack-reward', { starbits: n });
  }
  if (run.phaseT >= total + 3.4) finishWhenClear(ctx, 'won', run.phaseT - (total + 3.4));
}

// Gone, VERY fast: each one shoots off the top with a POW (impact + dust where it was).
function pow(ctx) {
  hideBubble();
  const A = run.A;
  for (const al of run.aliens) {
    al.mode = 'pow';
    al.vy = -POW_SPEED * rand(0.9, 1.1);
    if (fx && fx.count() < MAX_FX + 10) {
      fx.play('impact', { x: al.x, y: al.y, size: A * 1.2, rotate: -90, life: 0.35, every: 0.05, front: true });
      fx.play('dust', { x: al.x, y: al.y - A * 0.1, size: A * 1.1, rotate: 180, life: 0.55, every: 0.1, drift: { x: 0, y: A * 0.2 }, grow: 0.2 });
    }
  }
  sfx.play('explode', { volume: 0.7 });
}

function gotHit(ctx, bullet) {
  const { pet } = ctx;
  const c = centerOf(pet);
  const angle = Math.atan2(bullet.y - c.y, bullet.x - c.x); // toward where it hit him
  run.bullets.splice(run.bullets.indexOf(bullet), 1);
  for (const al of run.aliens) al.queue.length = 0;
  ctx.log('alien-attack-end', { result: 'hit', shots: run.shots, after: Math.round(run.phaseT * 10) / 10 });
  if (fx) fx.play('impact', { x: c.x, y: c.y, size: pet.size * 1.1, rotate: deg(angle), life: 0.35, every: 0.05, front: true });
  goodbyeBurst(ctx); // the same star burst he leaves in when the app quits
  sfx.play('damage');
  setVisible(ctx, false); // gone, inside the burst
  pet.rotation = 0;
  pet.faceOverride = null;
  setAliens('cheer');
  setPhase('hit');
}

function phaseHit(ctx) {
  const total = script(ctx, CHEER, run.phaseT);
  if (run.phaseT >= total + 0.2) {
    hideBubble();
    for (const al of run.aliens) { al.mode = 'dive'; al.vy = rand(0, 120); al.vx *= 0.3; }
    setPhase('dive');
  }
}

function phaseDive(ctx, a) {
  const offscreen = run.aliens.every((al) => al.y - run.A / 2 > a.bottom);
  if (offscreen || run.phaseT >= 4) {
    for (const al of run.aliens) al.mode = 'gone';
    setPhase('respawn'); // (bullets still in the air keep flying off: they can't hurt him now)
  }
}

function phaseRespawn(ctx, a) {
  const { pet } = ctx;
  const t = run.phaseT;
  if (t >= 0.6 && !run.said.has('respawn:open')) {
    run.said.add('respawn:open');
    run.hole = {
      x: rand(a.left + (a.right - a.left) * 0.3, a.left + (a.right - a.left) * 0.7),
      y: rand(a.top + (a.bottom - a.top) * 0.35, a.top + (a.bottom - a.top) * 0.6),
    };
    openHole(ctx, run.hole);
  }
  if (t >= 0.6 + HOLE_OPEN && !run.said.has('respawn:spit')) {
    run.said.add('respawn:spit');
    pet.x = run.hole.x - pet.size / 2;
    pet.y = run.hole.y - pet.size / 2;
    pet.squash = 1;
    pet.rotation = 0;
    pet.hiding = false;
    setVisible(ctx, true);
    ctx.petEl.style.pointerEvents = '';
    pet.noDialogue = false;
    pet.mode = 'idle'; // (launch() makes him fly)
    const ang = rand(-Math.PI * 0.85, -Math.PI * 0.15); // up and out
    launch(ctx, { vx: Math.cos(ang) * SPIT_SPEED, vy: Math.sin(ang) * SPIT_SPEED, spin: rand(-9, 9) });
    ctx.say(LINES.back(), 3200);
    closeHole();
  }
  if (t >= 0.6 + HOLE_OPEN + 0.7) finishWhenClear(ctx, 'lost', t - (0.6 + HOLE_OPEN + 0.7));
}

// The phases where the event holds him (anything else taking him = interrupted).
const OWNED = ['duck', 'rise', 'ask', 'hide', 'enter', 'taunt', 'reply', 'fight', 'cease', 'won', 'hit', 'dive'];

export default {
  name: 'alien-attack',
  category: 'aliens', // its own: its own rare timer (never in the dialogue, game menus or invites)
  priority: 14, // like the sky events: beats a dance, below hush (15) / focus (16) / the shop (20)

  init(ctx) {
    loadArt();
    fx = createEffects({ stage: ctx.stage, petEl: ctx.petEl });
    fx.preload(['impact', 'dust']);
    if (!readNextAt()) writeNextAt(Date.now() + newGap()); // first ever: about 4 hours from now
    nextCheckAt = CHECK_EVERY;
    if (typeof window !== 'undefined' && window.starby) {
      window.starby.aliens = (fireFor) => {
        fireForOverride = Number.isFinite(fireFor) && fireFor > 0 ? fireFor : null;
        if (ctx.activeEvent()) ctx.stopEvent('dev'); // a dev trigger always works: end whatever's running
        return ctx.startEvent('alien-attack', 'devtools');
      };
      window.starby.nextAliens = () => {
        const at = readNextAt();
        return at === null ? null : Math.max(0, Math.round((at - Date.now()) / 60000));
      };
    }
  },

  canStart(ctx, reason) {
    const { pet, cursor } = ctx;
    if (art.state !== 'ready') {
      if (reason === 'devtools') console.warn(`[alien-attack] art not ready (${art.state}): add the PNGs to assets/events/aliens/`);
      return false;
    }
    if (pet.mode === 'drag' || pet.mode === 'toss' || pet.mode === 'sling') return false;
    if (reason === 'devtools') return true;
    const relaxed = pet.mode === 'idle' || pet.mode === 'walk' || pet.mode === 'follow';
    const goodMood = pet.mood === 'happy' || pet.mood === 'playful';
    return relaxed && goodMood && cursorOn(cursor);
  },

  // Every tick, even when not running: notice you're around, and check the 4-hour timer.
  watch(ctx) {
    const { cursor } = ctx;
    if (cursor.x !== lastCursor.x || cursor.y !== lastCursor.y) {
      lastCursor = { x: cursor.x, y: cursor.y };
      cursorMovedAt = ctx.clock.seconds;
    }
    if (ctx.clock.seconds < nextCheckAt) return;
    nextCheckAt = ctx.clock.seconds + CHECK_EVERY;
    const due = readNextAt();
    if (due === null || Date.now() < due) return;
    if (ctx.activeEvent() || ctx.clock.seconds - cursorMovedAt > USER_AWAY) return; // try next check
    if (ctx.startEvent('alien-attack', 'random')) writeNextAt(Date.now() + newGap());
  },

  watchFrame(ctx, dt) {
    fx?.update(dt); // effects finish playing even after the event ends
  },

  start(ctx, end, reason) {
    const { pet } = ctx;
    endIt = end;
    const a = areaOf(ctx);
    const A = alienSize(ctx, a);
    run = {
      t: 0, phase: 'duck', phaseT: 0, A, aliens: makeAliens(a, A), bullets: [], said: new Set(), bumps: {},
      fireFor: fireForOverride || FIRE_FOR, fireK: 0, shots: 0, answer: null, danceT: 0, danceX: pet.x,
      hole: null, lastBumpSound: -9,
    };
    fireForOverride = null;
    pet.mode = 'aliens';
    pet.hiding = true; // no starbit drops / mood label while this is going on
    pet.noDialogue = true; // no right-click dialogue
    pet.faceOverride = 'grumpy'; // "bruhh... they're back"
    pet.rotation = 0;
    pet.bob = 0;
    ctx.petEl.style.pointerEvents = 'none'; // can't be grabbed or slingshotted mid-attack
    ensureCanvas(ctx);
    ctx.log('alien-attack', { reason });
  },

  onTick(ctx) {
    if (!endIt || !run) return;
    if (OWNED.includes(run.phase) && ctx.pet.mode !== 'aliens') finish(`interrupted:${ctx.pet.mode}`);
  },

  update(ctx, dt) {
    if (!endIt || !run) return;
    dt = Math.min(dt, 0.05);
    run.t += dt;
    run.phaseT += dt;
    const a = areaOf(ctx);
    run.A = alienSize(ctx, a);
    switch (run.phase) {
      case 'duck': phaseDuck(ctx, dt, a); break;
      case 'rise': phaseRise(ctx, dt, a); break;
      case 'ask': phaseAsk(ctx); break;
      case 'hide': phaseHide(ctx, dt, a); break;
      case 'enter': phaseEnter(ctx, dt, a); break;
      case 'taunt': phaseTaunt(ctx); break;
      case 'reply': phaseReply(ctx, dt, a); break;
      case 'fight': phaseFight(ctx, dt, a); break;
      case 'cease': phaseCease(ctx, dt, a); break;
      case 'won': phaseWon(ctx, dt); break;
      case 'hit': phaseHit(ctx); break;
      case 'dive': phaseDive(ctx, a); break;
      case 'respawn': phaseRespawn(ctx, a); break;
      default: break;
    }
    if (!run) return; // (a phase can finish the event)
    moveAliens(ctx, dt, a, run.A);
    updateBullets(dt, a);
    draw(ctx, a);
    placeBubble(ctx, dt);
  },

  stop(ctx) {
    const { pet, petEl } = ctx;
    endIt = null;
    closeMenu(ctx);
    hideBubble();
    hideCanvas();
    closeHole();
    popBullets(ctx); // interrupted mid-fight: the bullets in the air pop rather than vanish
    clearDuckClip(ctx);
    setVisible(ctx, true);
    petEl.style.pointerEvents = '';
    pet.hiding = false;
    pet.noDialogue = false;
    pet.faceOverride = null;
    pet.lookUp = false;
    if (pet.mode === 'aliens') {
      pet.mode = 'idle';
      pet.rotation = 0;
      pet.bob = 0;
      pet.squash = 1;
    }
    if (run && (run.phase === 'won' || run.phase === 'hide')) requestMood(ctx, 'happy', 'aliens gone');
    run = null;
  },
};
