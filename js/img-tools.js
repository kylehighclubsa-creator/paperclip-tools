// Image tools: everything is drawn on a canvas in this browser

import { baseName, canvasToBlob, EXT, fitPixels } from './lib.js';

export async function decode(item) {
  const img = new Image();
  img.decoding = 'async';
  img.src = item.url;
  try {
    await img.decode();
  } catch {
    throw new Error(`${item.name} can't be opened in this browser.`);
  }
  return img;
}

const WEBP_OK = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  return c.toDataURL('image/webp').startsWith('data:image/webp');
})();

// Same format where the browser can write it, otherwise JPG
function sameType(item) {
  if (item.type === 'image/webp' && !WEBP_OK) return 'image/jpeg';
  return ['image/jpeg', 'image/png', 'image/webp'].includes(item.type) ? item.type : 'image/jpeg';
}

function hasAlpha(img) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, 128, 128);
  const d = ctx.getImageData(0, 0, 128, 128).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

function brightness(canvas, [x, y, w, h]) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, x, y, w, h, 0, 0, 32, 32);
  const d = ctx.getImageData(0, 0, 32, 32).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return sum / (d.length / 4);
}

// Draw (part of) an image, scaled, turned and flipped, onto a fresh canvas
function render(img, { crop, scale = 1, rotate = 0, flip = false, fill } = {}) {
  const W = img.naturalWidth, H = img.naturalHeight;
  const [sx, sy, sw, sh] = crop ? [crop.x * W, crop.y * H, crop.w * W, crop.h * H] : [0, 0, W, H];
  const [w, h] = fitPixels(Math.max(1, Math.round(sw * scale)), Math.max(1, Math.round(sh * scale)));
  const turn = rotate % 180 !== 0;
  const c = document.createElement('canvas');
  c.width = turn ? h : w;
  c.height = turn ? w : h;
  const ctx = c.getContext('2d');
  if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return c;
}

async function save(item, img, type, quality, drawOpts, suffix) {
  const fill = type === 'image/jpeg' ? '#fff' : undefined;
  const blob = await canvasToBlob(render(img, { ...drawOpts, fill }), type, quality);
  return { name: `${baseName(item.name)}-${suffix}.${EXT[blob.type] || 'png'}`, blob };
}

export async function compress(item, { quality }) {
  const img = await decode(item);
  let type = item.type === 'image/jpeg' ? 'image/jpeg' : hasAlpha(img) ? (WEBP_OK ? 'image/webp' : 'image/png') : 'image/jpeg';
  const out = await save(item, img, type, quality, {}, 'small');
  if (out.blob.size >= item.file.size) return { name: item.name, blob: item.file, note: 'already as small as it gets' };
  return out;
}

export async function resize(item, { by, value }) {
  const img = await decode(item);
  const long = Math.max(img.naturalWidth, img.naturalHeight);
  const scale = by === 'percent' ? value / 100 : value / long;
  if (!(scale > 0)) throw new Error('Enter a size above zero.');
  const out = await save(item, img, sameType(item), 0.92, { scale }, `${Math.round(img.naturalWidth * scale)}x${Math.round(img.naturalHeight * scale)}`);
  return out;
}

export async function convert(item, { format }) {
  const img = await decode(item);
  return save(item, img, format, 0.92, {}, 'converted');
}

export async function rotate(item, { turn }) {
  const img = await decode(item);
  const opts = turn === 'flip' ? { flip: true } : { rotate: Number(turn) };
  return save(item, img, sameType(item), 0.92, opts, turn === 'flip' ? 'flipped' : 'rotated');
}

export async function crop(item, { rect, aspect }) {
  const img = await decode(item);
  if (aspect) {
    // keep the chosen shape on every image, around the same centre
    const W = img.naturalWidth, H = img.naturalHeight;
    let w = rect.w, h = (w * W) / (aspect * H);
    if (h > 1) { h = 1; w = (h * aspect * H) / W; }
    const clamp = (v, max) => Math.min(Math.max(v, 0), max);
    rect = { x: clamp(rect.x + rect.w / 2 - w / 2, 1 - w), y: clamp(rect.y + rect.h / 2 - h / 2, 1 - h), w, h };
  }
  return save(item, img, sameType(item), 0.92, { crop: rect }, 'cropped');
}

export async function watermark(item, { text, place }) {
  const img = await decode(item);
  const c = render(img);
  const ctx = c.getContext('2d');
  const size = Math.max(12, Math.round(Math.min(c.width, c.height) * (place === 'corner' ? 0.045 : 0.08)));
  ctx.font = `600 ${size}px Inter, system-ui, sans-serif`;
  // dark text on light images, light text on dark ones
  const area = place === 'corner' ? [c.width * 0.5, c.height * 0.85, c.width * 0.5, c.height * 0.15] : [0, 0, c.width, c.height];
  const light = brightness(c, area) > 150;
  ctx.fillStyle = light ? 'rgba(20,12,9,0.5)' : 'rgba(255,255,255,0.6)';
  ctx.strokeStyle = light ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)';
  ctx.lineWidth = Math.max(1, size / 18);
  const stamp = (x, y, angle) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.strokeText(text, 0, 0);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  if (place === 'corner') {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    stamp(c.width - size * 0.8, c.height - size * 0.6, 0);
  } else if (place === 'tiled') {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const stepX = ctx.measureText(text).width + size * 3, stepY = size * 4;
    for (let y = -c.height; y < c.height * 2; y += stepY)
      for (let x = -c.width + ((y / stepY) % 2) * stepX / 2; x < c.width * 2; x += stepX) stamp(x, y, -Math.PI / 6);
  } else {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const diag = Math.hypot(c.width, c.height);
    ctx.font = `600 ${Math.min(size * 2, (diag * 0.7) / Math.max(1, text.length) * 1.6)}px Inter, system-ui, sans-serif`;
    stamp(c.width / 2, c.height / 2, -Math.atan2(c.height, c.width));
  }
  const type = sameType(item);
  const blob = await canvasToBlob(c, type, 0.92);
  return { name: `${baseName(item.name)}-watermarked.${EXT[blob.type] || 'png'}`, blob };
}

// JPG (or PNG when it has see-through parts) bytes for putting into a PDF, upright
export async function forPdf(item) {
  const img = await decode(item);
  const alpha = item.type !== 'image/jpeg' && hasAlpha(img);
  const type = alpha ? 'image/png' : 'image/jpeg';
  // 3000 px on the long side is print quality for a full page
  const scale = Math.min(1, 3000 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = render(img, { scale, fill: alpha ? undefined : '#fff' });
  const blob = await canvasToBlob(c, type, 0.9);
  return { bytes: new Uint8Array(await blob.arrayBuffer()), png: alpha, w: img.naturalWidth, h: img.naturalHeight };
}
