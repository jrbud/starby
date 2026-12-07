// Loads the team's big PNGs (2048×2048 sprites/accessories, an 8138×4096 space background) as
// SMALL in-memory copies, sized for where they're drawn. The files themselves are never changed.
//
// WHY: drawing a 2048×2048 PNG at icon size still makes Chromium decode all 16 MB of it and
// upload it to the GPU, ~40 times for the shop's icons. That stalled the GPU process, which the
// pet window shares, so Starby's animation dropped frames while the shop opened. Here each file
// is decoded once (img.decode(), off the main thread), shrunk with createImageBitmap, and the
// full-size copy is let go. At most QUEUE_LIMIT run at once, with a pause between them, so no
// single frame gets all the work.

const QUEUE_LIMIT = 2;
let running = 0;
const waiting = [];

const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function inQueue(job) {
  if (running >= QUEUE_LIMIT) await new Promise((resolve) => waiting.push(resolve));
  running++;
  try {
    return await job();
  } finally {
    running--;
    await nextTick(); // let a frame through between jobs
    waiting.shift()?.();
  }
}

async function decodeFull(url) {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}

const release = (img) => { img.src = ''; }; // drop the full-size decode

/**
 * `url` shrunk so its longer side is at most `maxSide` px (never enlarged).
 * Optional `crop` { sx, sy, sw, sh } in the file's own pixels. Resolves to an ImageBitmap, or
 * null if the file is missing/broken.
 */
export function loadSmall(url, maxSide, crop = null) {
  return inQueue(async () => {
    let img;
    try {
      img = await decodeFull(url);
      const c = crop || { sx: 0, sy: 0, sw: img.naturalWidth, sh: img.naturalHeight };
      const k = Math.min(1, maxSide / Math.max(c.sw, c.sh));
      return await createImageBitmap(img, c.sx, c.sy, c.sw, c.sh, {
        resizeWidth: Math.max(1, Math.round(c.sw * k)),
        resizeHeight: Math.max(1, Math.round(c.sh * k)),
        resizeQuality: 'high',
      });
    } catch {
      return null;
    } finally {
      if (img) release(img);
    }
  });
}

/**
 * For art drawn somewhere on a big transparent canvas (the accessories): finds the drawn part
 * (its non-transparent bounds, measured on a `measure`px copy) and returns just that part, shrunk
 * so its longer side is at most `maxSide`. One decode for both steps. Resolves to an ImageBitmap,
 * or null (missing file or nothing drawn).
 */
export function loadSmallCropped(url, maxSide, measure = 256) {
  return inQueue(async () => {
    let img;
    try {
      img = await decodeFull(url);
      const small = await createImageBitmap(img, { resizeWidth: measure, resizeHeight: measure, resizeQuality: 'medium' });
      const c = document.createElement('canvas');
      c.width = measure;
      c.height = measure;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(small, 0, 0);
      small.close();
      const { data } = g.getImageData(0, 0, measure, measure);
      let minX = measure, minY = measure, maxX = -1, maxY = -1;
      for (let y = 0; y < measure; y++) {
        for (let x = 0; x < measure; x++) {
          if (data[(y * measure + x) * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX < 0) return null;
      const kx = img.naturalWidth / measure;
      const ky = img.naturalHeight / measure;
      const sx = minX * kx, sy = minY * ky, sw = (maxX - minX + 1) * kx, sh = (maxY - minY + 1) * ky;
      const k = Math.min(1, maxSide / Math.max(sw, sh));
      return await createImageBitmap(img, sx, sy, sw, sh, {
        resizeWidth: Math.max(1, Math.round(sw * k)),
        resizeHeight: Math.max(1, Math.round(sh * k)),
        resizeQuality: 'high',
      });
    } catch {
      return null;
    } finally {
      if (img) release(img);
    }
  });
}

/** Decodes `url` at full size (for CSS art the page shows as-is), in the same queue. */
export function preloadFull(url) {
  return inQueue(() => decodeFull(url).then(() => {}, () => {}));
}
