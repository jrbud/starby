// Settings → Events: the things Starby does on his own, unprompted (not games you play when asked).
// eventsEnabled (the section's own box: 0 = none of them) and eventsOff (names switched OFF) from
// settingsStore, followed live. An off event never starts (events/index.js), and the sky timer
// skips it (events/happenings.js) so the other sky events keep their usual pace.
// To add one: give it a label in EVENT_LABELS in renderer/settings/settings.js and its name here.
export const TOGGLEABLE_EVENTS = new Set([
  'copycat', 'alien-attack', 'asteroids', 'friend', 'shooting-star', 'star-shower', 'black-hole', 'secret',
]);
// Starts that always go, even with the event switched off: things YOU asked for in his chat
// (dialogue/tree.js answers that whisper a secret use the secret event with reason 'chat').
const ALWAYS_ALLOWED_REASONS = new Set(['chat']);

let eventsOff = new Set();
let eventsOn = true;
const isOn = (v) => v === undefined || Number(v) !== 0; // missing = on (older settings files)
function apply(s) {
  eventsOff = new Set(Array.isArray(s?.eventsOff) ? s.eventsOff : []);
  eventsOn = isOn(s?.eventsEnabled);
}
if (typeof window !== 'undefined' && window.sprite) {
  window.sprite.getSettings?.().then(apply).catch(() => {});
  window.sprite.onSettingsChanged?.(apply);
}

/** Is this event allowed by Settings → Events? (Events not listed there are always allowed.) */
export const eventEnabled = (name, reason) =>
  !TOGGLEABLE_EVENTS.has(name) || ALWAYS_ALLOWED_REASONS.has(reason) || (eventsOn && !eventsOff.has(name));
