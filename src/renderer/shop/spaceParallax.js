// Makes the space behind the shop (.space-image, see shop.css) drift with the mouse, so the
// window looks like a 3D box you're peeking into. Only moves the image; never touches the art.
//
// Follows the mouse ANYWHERE on the monitor: the main process sends where the cursor is on its
// screen as -1..1 ('shop:cursor', main/windows/shopWindow.js). Without that bridge (the page
// opened in a plain browser) it falls back to the mouse inside this window.

import { loadSmall } from './smallImages.js';

const image = document.getElementById('space-image');

// The space art (8138×4096) is drawn into a canvas from a small copy (smallImages.js): just the
// centered square the box shows (like CSS background-size: cover), at the box's real pixel size.
// Using the full file as a CSS background made Chromium hold and upload all ~130 MB of it.
// shop.js waits for this before showing the shop.
// The small copy (scripts/make-shop-images.js: already the centered square, 1600px).
const SPACE_URL = '../../../assets/shop-small/backgrounds/newbackground.png';
const SPACE_MAX_PX = 1600;
export const spaceReady = (async () => {
  if (!image) return;
  const probe = new Image();
  probe.src = SPACE_URL;
  // Only the size is needed here (no full decode): wait for the header.
  await new Promise((resolve) => {
    if (probe.naturalWidth) return resolve();
    const check = () => (probe.naturalWidth || probe.complete ? resolve() : requestAnimationFrame(check));
    probe.onerror = resolve;
    check();
  });
  const w = probe.naturalWidth;
  const h = probe.naturalHeight;
  probe.src = '';
  if (!w || !h) return;
  const side = Math.min(w, h);
  const box = image.getBoundingClientRect();
  const px = Math.min(SPACE_MAX_PX, Math.ceil(Math.max(box.width, box.height) * (window.devicePixelRatio || 1)));
  const bmp = await loadSmall(SPACE_URL, px, { sx: (w - side) / 2, sy: (h - side) / 2, sw: side, sh: side });
  if (!bmp) return;
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close();
  image.append(canvas);
})();

// Biggest shift, as a fraction of the image. Keep MAX_SHIFT × 1.12 under shop.css's
// --space-overscan (6%) or the image's edge shows. Positive = moves the same way as the mouse;
// make it negative to move against the mouse instead.
const MAX_SHIFT = 0.05;
const EASE = 0.08; // how fast it catches up each frame (0..1); lower = floatier

let targetX = 0; // -1..1, where the mouse is
let targetY = 0;
let x = 0;
let y = 0;
let running = false;

function tick() {
  x += (targetX - x) * EASE;
  y += (targetY - y) * EASE;
  image.style.transform = `translate(${(x * MAX_SHIFT * 100).toFixed(3)}%, ${(y * MAX_SHIFT * 100).toFixed(3)}%)`;
  if (Math.abs(targetX - x) > 0.0005 || Math.abs(targetY - y) > 0.0005) {
    requestAnimationFrame(tick);
  } else {
    running = false;
  }
}

function moveTo(nx, ny) {
  targetX = Math.max(-1, Math.min(1, Number(nx) || 0));
  targetY = Math.max(-1, Math.min(1, Number(ny) || 0));
  if (!running) {
    running = true;
    requestAnimationFrame(tick);
  }
}

if (image && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const api = window.sprite;
  if (api && api.onShopCursor) {
    api.onShopCursor((p) => moveTo(p && p.x, p && p.y));
  } else {
    window.addEventListener('mousemove', (e) => {
      moveTo((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    });
  }
}
