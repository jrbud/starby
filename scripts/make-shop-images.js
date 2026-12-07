// Makes SMALL COPIES of the art the shop shows, in assets/shop-small/ (same sub-folders and file
// names). The originals are never touched; the copies are only shrunk (and the space background
// cut to the centered square the shop shows). Nothing else about the art changes.
// Team-approved exception to the "Claude never edits art" rule (see CLAUDE.md).
//
// Why: the shop draws 2048×2048 PNGs at ~64px; loading the full files made Starby drop frames.
//
// Run again whenever the art changes:   npx electron scripts/make-shop-images.js
// (Runs in Electron for its built-in PNG resizer, nativeImage; no extra packages needed.)
const { app, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'assets');
const OUT = path.join(ROOT, 'shop-small');

// [source (relative to assets/), longest side of the copy in px, centered square crop?]
const jobs = [];
const add = (rel, maxSide, square = false) => jobs.push({ rel, maxSide, square });

// Item icons (drawn at 64px, 2x, inside a zoomed window): 512 is plenty.
for (const f of fs.readdirSync(path.join(ROOT, 'accessories'))) {
  if (f.toLowerCase().endsWith('.png')) add(`accessories/${f}`, 512);
}
for (const skin of fs.readdirSync(path.join(ROOT, 'sprite'))) {
  if (fs.existsSync(path.join(ROOT, 'sprite', skin, 'idle-1.png'))) add(`sprite/${skin}/idle-1.png`, 512);
}
// Window frame and the space seen through it.
add('backgrounds/shop.png', 1300);
add('backgrounds/newbackground.png', 1600, true);
// Buttons (up to ~220px wide on screen), item boxes (~100px), close X (already small).
for (const f of [
  'button-green-hover', 'button-green-idle', 'button-tan-hover', 'button-tan-idle',
  'button-white-dark', 'button-white-light', 'x-hover', 'x-idle',
]) add(`menuIcons/${f}.png`, 600);
for (const f of [
  'unchecked-box-hover', 'unchecked-box-idle', 'white-square-hover', 'white-square-idle',
  'yellow-square-hover', 'yellow-square-idle',
]) add(`menuIcons/${f}.png`, 320);
add('starbits/cluster.png', 256);

app.whenReady().then(() => {
  let before = 0;
  let after = 0;
  for (const { rel, maxSide, square } of jobs) {
    const src = path.join(ROOT, rel);
    let img = nativeImage.createFromPath(src);
    if (img.isEmpty()) {
      console.warn(`skip (can't read): ${rel}`);
      continue;
    }
    let { width, height } = img.getSize();
    if (square && width !== height) {
      const side = Math.min(width, height);
      img = img.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side });
      ({ width, height } = img.getSize());
    }
    const k = Math.min(1, maxSide / Math.max(width, height));
    if (k < 1) img = img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'best' });
    const dest = path.join(OUT, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, img.toPNG());
    const a = fs.statSync(src).size;
    const b = fs.statSync(dest).size;
    before += a;
    after += b;
    const s = img.getSize();
    console.log(`${rel}  ${width}x${height} -> ${s.width}x${s.height}  ${Math.round(a / 1024)}k -> ${Math.round(b / 1024)}k`);
  }
  console.log(`\n${jobs.length} files: ${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB`);
  app.quit();
});
