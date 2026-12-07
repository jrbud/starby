// Shop UI (layout: the team's buy.png mockup). Buy and equip cosmetic items with starbits.
//
//   - Left: wallet (top-left), the display box Starby stands in, and one Buy / Equip button
//     that acts on the selected item.
//   - Right: a grid of category boxes (Colors, Head, Hand, Shoes, Buddies, Trails), icon only
//     (the name is the box's tooltip). Clicking one opens that category's page: a Back button and
//     the category name, then a grid of item boxes (art, name, and the price on items you don't
//     own yet). Clicking an item selects it (Starby tries it on); the Buy / Equip button acts on it.
//   - Starby talks for the shop: picking an item you don't own, or pressing a grey Buy button
//     (not enough starbits), makes him say something (window.sprite.shopSay → pet window).
//
// Buying/equipping goes through the main process, which saves and broadcasts 'state:changed',
// so the on-screen star changes right away.
//
// The display box's position is sent to the main process (setShopDisplayRect) so Starby can
// run into it: see src/main/windows/shopWindow.js and src/renderer/pet/events/shop.js.
import { accessoryDef } from '../pet/accessories.js';
import { loadSmall, loadSmallCropped, preloadFull } from './smallImages.js';
import { spaceReady } from './spaceParallax.js';

const api = window.sprite;

const ASSETS = '../../../assets'; // relative to src/renderer/shop/index.html
// Small copies of the art for the shop (scripts/make-shop-images.js). Icons fall back to the
// original file when a copy is missing (new art added without re-running the script).
const SMALL = `${ASSETS}/shop-small`;
// Category boxes, in order. Accessories are split by their `category` (src/shared/shopCatalog.js).
// A new category = one line here plus `category: '<key>'` on its items.
// icon: what its box shows, always existing team art (never a drawn stand-in):
//   { sprite: '<set>' } = that skin's idle-1.png; { accessory: '<value>' } = that accessory's PNG.
const SECTIONS = [
  { key: 'color', title: 'Colors', icon: { sprite: 'sunny' }, match: (i) => i.slot === 'color' },
  ...[
    ['head', 'Head', 'tophat'],
    ['hand', 'Hand', 'lollipop'],
    ['shoes', 'Shoes', 'sneakers'],
    ['buddies', 'Buddies', 'ufo'],
    // rainbow, neon, motion blur (pet/behaviors/trail.js) + flag ribbons (ribbon.js). Drawn by code,
    // no PNG, so no icon yet: its box shows the name (categoryBox).
    ['trails', 'Trails', null],
  ].map(([cat, title, icon]) => ({
    key: `accessory-${cat}`,
    title,
    icon: icon ? { accessory: icon } : null,
    match: (i) => i.slot === 'accessory' && i.category === cat,
  })),
];

let catalog = [];
let state = null;
let selectedId = null;
let openCategory = null; // key of the category page being shown, or null = the category boxes

const $ = (id) => document.getElementById(id);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// ---- What Starby says ----
const LINES = {
  browse: (item) => pick([
    `ooh, ${item.name}! that's ${item.price} starbits`,
    `${item.name}? i'd look so cute in that!`,
    `${item.name}... ${item.price} starbits. pretty please?`,
  ]),
  browseShort: (item, need) => pick([
    `${item.name}! we need ${need} more starbits for that`,
    `ooh, ${item.name}... ${need} more starbits to go!`,
  ]),
  cantAfford: (need) => pick([
    `we need ${need} more starbits!`,
    `not enough starbits... ${need} more!`,
    `hmm, ${need} starbits short. go catch some!`,
  ]),
  bought: (item) => pick([`yay! ${item.name} is ours!`, `thank you!! i love ${item.name}!`]),
  equipped: () => pick(['how do i look?', 'ta-da!', 'so fancy!']),
  takenOff: (item) => pick([`bye bye, ${item.name}!`, `${item.name} off!`, 'ahh, much lighter']),
};

// Item-specific lines (by accessory `value`): `tryOn` when you pick it and he tries it on (owned
// or affordable; when you're short he says how many starbits are missing instead), `bought` when
// you buy it. Items without an entry use the general LINES above. Lowercase, no emojis, ≤120 chars.
const ITEM_LINES = {
  tophat: {
    tryOn: ['how stylish!', 'i look so fancy!', 'i feel magical in this'],
    bought: ['i love it! thank you!', 'ta-da!', 'i\'m gonna look so great!'],
  },
  propeller: {
    tryOn: ['this reminds me of when i was a baby star', 'i feel so joyful!', 'this makes me want a lollipop really bad', 'this makes me happy :)'],
    bought: ['yay!!! thank you!', 'i\'ll try not to fly away!', 'thank you thank you!'],
  },
  bow: {
    tryOn: ['i look so pretty!', 'i\'m the cutest star ever', 'so cute!'],
    bought: ['i love it!', 'yay :3', 'now i\'m the cutest star ever! thank you!'],
  },
  halo: {
    tryOn: ['i feel so graceful', 'i\'ll bless your desktop', 'how angelic!', 'it kinda reminds me of saturn'],
    bought: ['so cute! thank you!', 'i\'ve always wanted one of these, thanks!'],
  },
  antenna: {
    tryOn: ['beep boop. i can hear space now', 'the aliens will think i\'m one of them', 'take me to your leader... oh wait, that\'s me'],
    bought: ['beep boop! thank you!', 'my antennae! i can hear the stars humming'],
  },
  beret: {
    tryOn: ['oui oui, very artsy', 'i feel like painting a sunset', 'do i look like a painter?'],
    bought: ['merci!! i love it', 'i\'m a real artist now!'],
  },
  glasses: {
    tryOn: ['whoa... i can see everything', 'these are huge. i love them', 'do i look smart? i feel smart'],
    bought: ['now i can read the tiny stars!', 'my eyes fit perfectly! thank you!'],
  },
  paperhat: {
    tryOn: ['a paper hat! is it a party?', 'i\'m the captain of this desktop', 'fold me a boat next?'],
    bought: ['party hat forever!', 'yay! i promise to keep it dry'],
  },
  flowercrown: {
    tryOn: ['i\'m flower royalty!', 'it smells like spring', 'do the flowers suit me?'],
    bought: ['i feel so pretty!', 'thank you! i\'ll water it every day'],
  },
  tie: {
    tryOn: ['so professional!', 'business, business, business', 'executive starby!', ],
    bought: ['thank you!', 'now i\'m ready for all my meetings!'],
  },
  lollipop: {
    tryOn: ['can i lick it just once?', 'ooh yummy!', 'i need it!'],
    bought: ['mine! all mine! thank you!', 'i\'m gonna try it right now!'],
  },
  balloon: {
    tryOn: ['wow a balloon!', 'i hope i don\'t float away with this', 'so fun!'],
    bought: ['yay! thank you!', 'i\' hold on to it extra tight!'],
  },
  startail: {
    tryOn: ['i feel like a constellation!', 'they\'re like a bunch of little friends!', 'oh my stars!'],
    bought: ['i\'m extra sparkly now, thank you!', 'thank you thank you!'],
  },
  swirlpop: {
    tryOn: ['ooh, a rainbow swirl!', 'can i lick it just once?', 'it\'s almost as big as my eye!'],
    bought: ['mine! all mine! thank you!', 'it tastes like every color'],
  },
  zapgun: {
    tryOn: ['pew pew! take that, aliens!', 'it\'s only a toy... probably', 'i\'ll protect the desktop!'],
    bought: ['the aliens better watch out now!', 'pew pew pew! thank you!'],
  },
  rose: {
    tryOn: ['a rose for you... just kidding, it\'s mine', 'how romantic', 'i feel so fancy holding this'],
    bought: ['my very own rose!', 'thank you! i\'ll take good care of it'],
  },
  boba: {
    tryOn: ['boba! my favorite!', 'can we get extra pearls?', 'slurrrp... i mean, just looking'],
    bought: ['boba time! thank you!', 'the pearls are the best part'],
  },
  wings: {
    tryOn: ['look! i\'m an angel!', 'flap flap flap', 'do you think i can fly higher now?'],
    bought: ['my wings! i feel so light!', 'thank you! i\'ll be your little angel'],
  },
  sneakers: {
    tryOn: ['i\'m gonna run extra fast in these', 'will these make us better at hoop shot?', 'they\'re so comfy!'],
    bought: ['i look so cool! thank you!', 'nice!! thanks!'],
  },
  boots: {
    tryOn: ['these are definitely for walking', 'i\'m ready for work!', 'they\'re so cool!', '*stomp stomp*', 'they\'re kinda heavy, but they\'re cool!'],
    bought: ['thank you very much!', 'boots!!'],
  },
  heels: {
    tryOn: ['click clack click clack', 'i\'m so tall now!', 'how does anyone walk in these?'],
    bought: ['i\'m gonna strut all over your screen', 'fancy feet! thank you!'],
  },
  danceshoes: {
    tryOn: ['these make me wanna dance!', 'tap tap tap!', 'put on a song, let\'s go!'],
    bought: ['dance party! thank you!', 'my feet won\'t stop moving now'],
  },
  starling: {
    tryOn: ['aww, a baby star! hi little one', 'shh... it\'s busy with its pacifier', 'can we keep it? pleeease?'],
    bought: ['welcome to the family, little one!', 'i\'ll take such good care of you!'],
  },
  ufo: {
    tryOn: ['i wonder who\'s driving it...', 'woah! watch where you\'re flying!', 'a new friend! hello!', 'let\'s fly to a new galaxy!'],
    bought: ['now i have someone to float with! thank you!', 'let\'s see who\'s faster!', 'woah...'],
  },
  comet: {
    tryOn: ['a pet comet! it\'s so floaty', 'careful, it spins when it\'s happy', 'who\'s a good comet? you are!'],
    bought: ['my very own comet! thank you!', 'it\'s spinning! that means it likes me'],
  },
  paul: {
    tryOn: ['oh, that\'s paul. he\'s really fast', 'paul! slow down, buddy!', 'blink and you\'ll miss him'],
    bought: ['paul\'s coming with us! try to keep up', 'welcome aboard, paul! zoom zoom'],
  },

};
const itemLine = (item, kind) => {
  const lines = item.slot === 'accessory' ? ITEM_LINES[item.value]?.[kind] : null;
  return lines ? pick(lines) : null;
};

const say = (text) => api.shopSay?.(text);

// ---- Item state ----
const isOwned = (item) => state.owned.includes(item.id);
// Accessories: one worn per category (state.equipped.accessories = { head: id, ... }).
const isEquipped = (item) => (item.slot === 'color'
  ? state.equipped.color === item.id
  : state.equipped.accessories?.[item.category] === item.id);
const missing = (item) => Math.max(0, item.price - state.starbits);
const selectedItem = () => catalog.find((i) => i.id === selectedId) || null;

function starbitIcon() {
  const img = document.createElement('img');
  img.className = 'starbit-icon';
  img.src = `${SMALL}/starbits/cluster.png`;
  img.alt = '';
  return img;
}

// ---- Item icons ----
// The art files are big (2048×2048), so icons are drawn from small copies made once per file
// (smallImages.js: decoded, shrunk, the full-size copy let go). That keeps opening the shop
// smooth. Accessory PNGs have the item somewhere on a big transparent canvas, so their copy is
// just the drawn part. The art itself is never changed.
// Icon art resolution (CSS px, drawn at 2x). Its on-screen size comes from shop.css: icons fill
// the art area of their box, so they always fit inside it.
const ICON_CSS = 64;
const ICON_BITMAP = 256; // longest side of the small copies (2x the biggest icon, with room)
const accessoryCrops = new Map(); // file → Promise<ImageBitmap | null>
const spriteFrames = new Map(); // set → Promise<ImageBitmap | null>

function loadAccessoryCrop(file) {
  if (!accessoryCrops.has(file)) {
    accessoryCrops.set(file, loadSmallCropped(`${SMALL}/accessories/${file}.png`, ICON_BITMAP)
      .then((b) => b || loadSmallCropped(`${ASSETS}/accessories/${file}.png`, ICON_BITMAP)));
  }
  return accessoryCrops.get(file);
}

function loadSpriteFrame(set) {
  if (!spriteFrames.has(set)) {
    spriteFrames.set(set, loadSmall(`${SMALL}/sprite/${set}/idle-1.png`, ICON_BITMAP)
      .then((b) => b || loadSmall(`${ASSETS}/sprite/${set}/idle-1.png`, ICON_BITMAP)));
  }
  return spriteFrames.get(set);
}

// A size×size icon canvas showing `bitmapPromise`'s picture, fitted and centered.
function bitmapIcon(bitmapPromise, size) {
  const c = document.createElement('canvas');
  c.className = 'item-icon';
  c.width = size * 2; // 2x for sharpness
  c.height = size * 2;
  bitmapPromise.then((bmp) => {
    if (!bmp) { c.style.visibility = 'hidden'; return; } // no art: no icon (never a stand-in)
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    const fit = Math.min(c.width / bmp.width, c.height / bmp.height);
    const w = bmp.width * fit;
    const h = bmp.height * fit;
    g.drawImage(bmp, (c.width - w) / 2, (c.height - h) / 2, w, h);
  });
  return c;
}

// An accessory's art (by its `value`), cropped to the drawn part and fitted into a size×size icon.
function accessoryIcon(value, size = ICON_CSS) {
  const def = accessoryDef(value);
  if (!def) {
    const c = document.createElement('canvas');
    c.className = 'item-icon';
    c.style.visibility = 'hidden'; // "None", or no art yet: no icon (never a stand-in)
    return c;
  }
  return bitmapIcon(loadAccessoryCrop(def.file), size);
}

// A skin's standing frame (assets/sprite/<set>/idle-1.png, the team's art) as an icon.
function spriteIcon(set, size = ICON_CSS) {
  return bitmapIcon(loadSpriteFrame(set), size);
}

// The skin folder a color item uses (same rule as pet.js: its `set`, else the id minus "color-").
const colorSet = (item) => item.set || item.id.replace(/^color-/, '');

// Item box icon: a color shows its skin's idle frame; an accessory shows its own art.
function itemIcon(item) {
  return item.slot === 'color' ? spriteIcon(colorSet(item)) : accessoryIcon(item.value);
}

// ---- Category boxes (the first page) ----
const CATEGORY_ICON = 64;
function categoryBox(section) {
  const box = document.createElement('button');
  box.className = 'category-box';
  box.title = section.title; // icon only: the name is the tooltip (and the next page's heading)
  box.setAttribute('aria-label', section.title);
  const { sprite, accessory } = section.icon || {};
  if (sprite) box.append(spriteIcon(sprite, CATEGORY_ICON));
  else if (accessory && accessoryDef(accessory)) box.append(accessoryIcon(accessory, CATEGORY_ICON));
  else {
    // No icon art for this category yet (trails are drawn by code, so they have no PNG): show
    // its name in the box until the team draws one. Never a drawn stand-in.
    const label = document.createElement('span');
    label.className = 'category-label';
    label.textContent = section.title;
    box.append(label);
  }
  box.onclick = () => {
    openCategory = section.key;
    $('lists').scrollTop = 0;
    renderLists();
  };
  return box;
}

// ---- A category's page: Back, its name, then a box per item ----
function itemBox(item) {
  const hasArt = item.slot === 'color' || !!accessoryDef(item.value);
  const box = document.createElement('button');
  // Box colour says where you stand (shop.css): white = not owned yet, yellow = owned,
  // green = wearing. No price on the box: it shows under Buy when you pick it.
  // No art (trails): a wide box with the name (shop.css .item.wide).
  const status = isEquipped(item) ? ' wearing' : isOwned(item) ? '' : ' locked';
  box.className = `item${hasArt ? '' : ' wide'}${item.id === selectedId ? ' selected' : ''}${status}`;
  // No name on the box, just its art: the name is in the tooltip (and Starby says it when picked).
  box.title = `${item.name}: ${isEquipped(item) ? 'wearing' : isOwned(item) ? 'owned' : `${item.price} starbits`}`;
  box.setAttribute('aria-label', item.name);

  if (hasArt) {
    box.append(itemIcon(item));
  } else {
    // No art for this item (trails are drawn by code): show its name instead of an empty box.
    const name = document.createElement('span');
    name.className = 'item-name';
    name.textContent = item.name;
    box.append(name);
  }

  box.onclick = () => select(item);
  // Each box sits in a cell; the selected one is drawn a little bigger (shop.css .item-cell.selected).
  const cell = document.createElement('div');
  cell.className = `item-cell${hasArt ? '' : ' wide'}${item.id === selectedId ? ' selected' : ''}`;
  cell.append(box);
  return cell;
}

function categoryPage(section) {
  const header = document.createElement('div');
  header.className = 'category-header';
  const back = document.createElement('button');
  back.className = 'back-button';
  back.textContent = 'Back';
  back.onclick = () => {
    // Back: nothing selected (nothing under Starby) and any try-on comes off, so he shows what
    // he really has equipped.
    openCategory = null;
    selectedId = null;
    updateTryOn();
    $('lists').scrollTop = 0;
    render();
  };
  const title = document.createElement('h2');
  title.className = 'category-title';
  title.textContent = section.title;
  header.append(back, title);

  const grid = document.createElement('div');
  const list = catalog.filter(section.match);
  // A category whose items have no art (trails) lists them one per row instead of two per row.
  const noArt = list.length && list.every((i) => i.slot !== 'color' && !accessoryDef(i.value));
  grid.className = `item-grid${noArt ? ' rows' : ''}`;
  list.forEach((item) => grid.appendChild(itemBox(item)));
  if (!list.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'Nothing here yet!';
    grid.appendChild(empty);
  }
  return [header, grid];
}

// ---- Rendering ----
function renderLists() {
  const lists = $('lists');
  const scroll = lists.scrollTop; // keep the scroll position across re-renders (buying, equipping)
  const section = SECTIONS.find((s) => s.key === openCategory);
  if (section) {
    lists.replaceChildren(...categoryPage(section));
  } else {
    const grid = document.createElement('div');
    grid.className = 'category-grid';
    grid.append(...SECTIONS.map(categoryBox));
    lists.replaceChildren(grid);
  }
  lists.scrollTop = scroll;
  fitNames();
  fitTitle();
}

// Item names are always shown in full: long ones ("Rainbow Ribbon") wrap between words onto more
// lines, and the row grows taller (shop.css .item-name). Only when a single WORD is too wide for
// the row ("Sandevistan" next to a price, at a big Font size) is that name made smaller, a step at
// a time, until every word fits. Still too wide at the smallest size: break inside the word
// (.break) rather than hide any of it.
// Sizes follow Settings → UI → Font size (--font-scale, set by ../shared/menuZoom.js), and
// everything is re-fitted when it changes.
const NAME_PX = 13; // fallback start size (× font scale); the CSS size is used when there is one
const NAME_MIN_PX = 7; // smallest it shrinks to (× font scale)
function fitNames() {
  const fs = Number(getComputedStyle(document.documentElement).getPropertyValue('--font-scale')) || 1;
  for (const name of document.querySelectorAll('.item-name')) {
    name.classList.remove('break');
    name.style.fontSize = ''; // start from the CSS size
    let px = parseFloat(getComputedStyle(name).fontSize) || NAME_PX * fs;
    // Fits = no word wider than the box (wrapping never splits words), and the whole name stays in
    // the art row: inside the box's drawn border, above the price row.
    const box = name.closest('.item');
    const fits = () => {
      if (name.scrollWidth > name.clientWidth) return false;
      if (!box || box.classList.contains('wide')) return true; // wide boxes grow taller with the name
      const r = name.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const priceTop = box.querySelector('.price')?.getBoundingClientRect().top ?? b.bottom;
      return r.top >= b.top + b.height * 0.1 && r.bottom <= priceTop;
    };
    while (!fits() && px > NAME_MIN_PX * fs) {
      px -= 0.5;
      name.style.fontSize = `${px}px`;
    }
    if (name.scrollWidth > name.clientWidth) name.classList.add('break');
  }
}
window.addEventListener('fontscale', fitNames);

// The category page's title stays on ONE line (shop.css .category-title: no wrapping, so never
// "Buddie / s"). If it's wider than the space beside Back (a long name at a big Font size), it's
// made smaller, a step at a time, just until it fits, but not below TITLE_MIN of its normal size.
const TITLE_MIN = 0.55;
function fitTitle() {
  const title = document.querySelector('.category-title');
  if (!title) return;
  title.style.fontSize = ''; // start from the CSS size (26px × Font size)
  const full = parseFloat(getComputedStyle(title).fontSize);
  let px = full;
  while (title.scrollWidth > title.clientWidth + 0.5 && px > full * TITLE_MIN) {
    px -= 0.5;
    title.style.fontSize = `${px}px`;
  }
}
window.addEventListener('fontscale', fitTitle);

function renderAction() {
  const btn = $('action');
  const item = selectedItem();
  // Name, then its price when not owned yet: "Boots ✦25" (the ✦ is the starbit art).
  const nameEl = $('selected-name');
  if (!item) nameEl.replaceChildren();
  else if (isOwned(item)) nameEl.replaceChildren(document.createTextNode(item.name));
  else {
    const cost = document.createElement('span');
    cost.className = 'name-price price';
    cost.append(starbitIcon(), document.createTextNode(String(item.price)));
    nameEl.replaceChildren(document.createTextNode(`${item.name} `), cost);
  }
  btn.className = 'action-button';
  btn.disabled = false;
  // Nothing selected (a freshly opened shop): no name and no button under Starby. Hidden, not
  // removed, so the layout (and where Starby stands) doesn't move when something is picked.
  btn.style.visibility = item ? '' : 'hidden';
  if (!item) {
    btn.textContent = 'Buy';
    btn.classList.add('done');
    btn.disabled = true;
  } else if (isEquipped(item) && item.slot === 'accessory') {
    btn.textContent = 'Take off'; // empties that category
    btn.classList.add('equip'); // white button art
  } else if (isEquipped(item)) {
    btn.textContent = 'Equipped';
    btn.classList.add('done');
    btn.disabled = true;
  } else if (isOwned(item)) {
    btn.textContent = 'Equip';
    btn.classList.add('equip'); // white button art
  } else if (missing(item) > 0) {
    // Not enough starbits: "Not Enough" + the starbit icon, white art, still clickable (Starby explains).
    btn.replaceChildren(document.createTextNode('Not Enough'), starbitIcon());
    btn.classList.add('grey');
  } else {
    btn.textContent = 'Buy';
    btn.classList.add('buy'); // enough starbits: green button art
  }
}

function render() {
  $('balance').textContent = state.starbits;
  renderLists();
  renderAction();
}

// ---- Try-on ----
// Selecting an accessory or a color (colorway/skin) shows it on Starby right away (not saved).
// A tried-on accessory only swaps out the one worn in ITS category; the others stay on (pet.js).
// Selecting anything else, or what he already has on, shows what he really has on. Closing or
// minimizing the shop takes a try-on off again (main process → events/shop.js); only
// Buy/Equip keep it.
function updateTryOn() {
  const item = selectedItem();
  const trying = item && !isEquipped(item);
  api.previewAccessory?.(trying && item.slot === 'accessory' ? item.value : null);
  api.previewColor?.(trying && item.slot === 'color' ? item.id : null);
}

// ---- Actions ----
function select(item) {
  if (item.id === selectedId) return;
  selectedId = item.id;
  render();
  updateTryOn();
  // Clicking through new items you don't own: Starby comments. Items with their own lines
  // (ITEM_LINES) also get one when you try on one you own but aren't wearing.
  const need = missing(item);
  if (!isOwned(item)) {
    say(need > 0 ? LINES.browseShort(item, need) : itemLine(item, 'tryOn') || LINES.browse(item));
  } else if (!isEquipped(item)) {
    const line = itemLine(item, 'tryOn');
    if (line) say(line);
  }
}

async function onAction() {
  const item = selectedItem();
  if (!item) return;
  if (isEquipped(item)) {
    if (item.slot !== 'accessory') return;
    const res = await api.unequip?.(item.id);
    if (res?.ok) say(LINES.takenOff(item));
    return;
  }
  if (isOwned(item)) {
    const res = await api.equip(item.id);
    if (res.ok) {
      updateTryOn(); // now really worn: drop the try-on
      say(LINES.equipped());
    }
    return;
  }
  const need = missing(item);
  if (need > 0) {
    say(LINES.cantAfford(need));
    return;
  }
  const res = await api.buy(item.id);
  if (!res.ok) {
    say(LINES.cantAfford(missing(item)));
    return;
  }
  // Whatever you just bought (color or accessory, while trying it on) stays on: equip it too.
  await api.equip(item.id);
  updateTryOn(); // now really worn: drop the try-on
  say(itemLine(item, 'bought') || LINES.bought(item));
  // UI refresh happens via onStateChanged.
}

// Tell the main process where the display box is (in this page's CSS px), so Starby can run
// into it. The window is a fixed size, so this only changes if fonts/layout shift.
function reportDisplayBox() {
  const r = $('display').getBoundingClientRect();
  api.setShopDisplayRect?.({ x: r.left, y: r.top, width: r.width, height: r.height });
}

async function boot() {
  $('close').onclick = () => api.closeShop?.();
  $('action').onclick = onAction;

  catalog = await api.getCatalog();
  state = await api.getState();
  // Start with nothing selected: nothing shows under Starby until you pick an item.
  selectedId = null;
  api.previewAccessory?.(null); // fresh shop: no try-on left over
  api.previewColor?.(null);
  api.onStateChanged((s) => { state = s; render(); });
  render();

  // Show the whole shop at once, after every picture is ready (see loadEverything), then send
  // Starby into the display box.
  await loadEverything();
  document.documentElement.classList.remove('loading');
  requestAnimationFrame(reportDisplayBox);
  window.addEventListener('resize', reportDisplayBox);
}

// ---- Loading everything before showing anything ----
// The page starts hidden (<html class="loading">, shop.css) so pictures don't pop in one at a
// time. This waits for: every image the CSS uses (frame, space, button/box art, hover states),
// every item and category icon (skin frames, and the accessory crops, cached so the icons draw
// at once), the starbit icon and the fonts. Never waits longer than LOAD_TIMEOUT_MS.
const LOAD_TIMEOUT_MS = 6000;

function cssImageUrls() {
  const urls = new Set();
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    const base = sheet.href || location.href;
    for (const rule of rules) {
      for (const m of rule.cssText.matchAll(/url\(["']?([^"')]+\.png)["']?\)/g)) {
        urls.add(new URL(m[1], base).href);
      }
    }
  }
  return [...urls];
}

function loadEverything() {
  const jobs = cssImageUrls().map(preloadFull);
  jobs.push(preloadFull(`${SMALL}/starbits/cluster.png`));
  for (const item of catalog) {
    if (item.slot === 'color') jobs.push(loadSpriteFrame(colorSet(item)));
    else {
      const def = accessoryDef(item.value);
      if (def) jobs.push(loadAccessoryCrop(def.file));
    }
  }
  for (const section of SECTIONS) {
    if (section.icon?.sprite) jobs.push(loadSpriteFrame(section.icon.sprite));
    const def = section.icon?.accessory && accessoryDef(section.icon.accessory);
    if (def) jobs.push(loadAccessoryCrop(def.file));
  }
  jobs.push(spaceReady);
  if (document.fonts) jobs.push(document.fonts.ready);
  const timeout = new Promise((resolve) => setTimeout(resolve, LOAD_TIMEOUT_MS));
  return Promise.race([Promise.all(jobs), timeout]);
}

boot();
