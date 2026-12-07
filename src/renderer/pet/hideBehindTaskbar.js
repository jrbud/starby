// Ducking behind the taskbar: shared by the alien attack (events/alienAttack.js) and the asteroids
// event (events/asteroids.js). Everything of Starby below the usable screen's bottom edge is clipped
// away, so he looks like he's hiding behind the taskbar; floating buddies (balloon, UFO...) hide while
// any of him is tucked behind it.
//
// (Restored from the version that lived in alienAttack.js before it was moved here: this file was
// imported by both events but hadn't been committed, which stopped the pet window from loading.)
import { clamp } from './behaviors/motion.js';

// Floating accessories (balloon + its string, UFO, ...) go with him when he hides.
function setFloatersVisible(ctx, on) {
  for (const el of ctx.stage.querySelectorAll(':scope > .floater, :scope > svg')) el.style.visibility = on ? '' : 'hidden';
}

/** Clip away everything of him below the usable screen's bottom edge (a = ctx.area()). */
export function applyDuckClip(ctx, a) {
  const { pet, petEl } = ctx;
  const cut = clamp(pet.y + pet.size - a.bottom, 0, pet.size);
  petEl.style.clipPath = cut > 0 ? `inset(0px 0px ${cut}px 0px)` : '';
  const gone = cut >= pet.size - 0.5;
  petEl.style.opacity = gone ? '0' : '';
  setFloatersVisible(ctx, cut <= 0);
}

/** Stop clipping him. */
export function clearDuckClip(ctx) {
  ctx.petEl.style.clipPath = '';
}
