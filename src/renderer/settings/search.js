// SETTINGS SEARCH: the box at the top of Settings. Typing filters the page down to the settings
// whose text contains what you typed (any case), opening the sections they're in:
//
//   - a section whose TITLE matches (e.g. "sounds") shows whole; so does one whose data-keywords
//     (index.html: extra words people might search for, e.g. "volume" for Sounds) match;
//   - otherwise only its matching rows show: each switch row (games, events, app...), each stat
//     row, each other setting block (a slider, the emotions tiles...). A stats subgroup whose
//     subtitle matches (e.g. "starbits" under Stats) shows whole;
//   - sections with nothing matching are hidden, and "no settings match" shows if nothing does.
//   - A section switched off by its header box still shows its matches while searching (dimmed),
//     so you can find a setting even when its section is off.
// Clearing the box (or Esc) puts everything back, with the sections open/closed as before.
// It reads the page as it is when you type, so rows settings.js builds later (game / event
// toggles, sound categories, stats) are searched too. Only hides things; never changes a setting.

const input = document.getElementById('settings-search');
const content = document.querySelector('.settings-content');
const noMatch = document.getElementById('settings-search-empty');
const HIDDEN = 'search-hidden';

let savedOpen = null; // each section's open state before the search started

const textOf = (el) => (el?.textContent || '').replace(/\s+/g, ' ').toLowerCase();
const show = (el, on) => el.classList.toggle(HIDDEN, !on);

// The rows that can be shown or hidden on their own inside one section's body.
function blocksOf(body) {
  return [...body.querySelectorAll('section.setting')].map((section) => {
    const multi = section.matches('.switches') ? '.switch-row' : section.matches('.stats-list') ? '.label-row' : null;
    return { section, rows: multi ? [...section.querySelectorAll(multi)] : [] };
  });
}

function clear() {
  for (const el of content.querySelectorAll(`.${HIDDEN}`)) el.classList.remove(HIDDEN);
  content.classList.remove('searching');
  noMatch.hidden = true;
  if (savedOpen) for (const [group, open] of savedOpen) group.open = open;
  savedOpen = null;
}

function filter() {
  const q = input.value.trim().toLowerCase();
  if (!q) { clear(); return; }
  const groups = [...content.querySelectorAll('details.group')];
  if (!savedOpen) savedOpen = new Map(groups.map((g) => [g, g.open]));
  content.classList.add('searching');
  let any = false;

  for (const group of groups) {
    const titleHit = textOf(group.querySelector(':scope > summary')).includes(q)
      || (group.dataset.keywords || '').toLowerCase().includes(q);
    let hits = 0;
    for (const { section, rows } of blocksOf(group.querySelector(':scope > .group-body'))) {
      // A stats subgroup's subtitle matching shows the whole list.
      const headHit = textOf(section.querySelector('.stats-subtitle')).includes(q);
      if (rows.length) {
        let rowHits = 0;
        for (const row of rows) {
          const on = titleHit || headHit || textOf(row).includes(q);
          show(row, on);
          if (on) rowHits++;
        }
        show(section, rowHits > 0);
        hits += rowHits;
      } else {
        const on = titleHit || textOf(section).includes(q);
        show(section, on);
        if (on) hits++;
      }
    }
    show(group, hits > 0 || titleHit);
    if (hits > 0 || titleHit) { group.open = true; any = true; }
  }

  // The Restore default / Reset progress buttons: only if they match.
  const reset = content.querySelector('.reset-row');
  if (reset) {
    const on = textOf(reset).includes(q);
    show(reset, on);
    if (on) any = true;
  }
  noMatch.hidden = any;
}

if (input && content && noMatch) {
  input.addEventListener('input', filter);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); input.value = ''; clear(); }
  });
}
