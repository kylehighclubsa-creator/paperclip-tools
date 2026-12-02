// PDF tools: pdf-lib edits and builds, pdf.js draws pages

import { lib, baseName, canvasToBlob, EXT, fitPixels } from './lib.js';
import { forPdf } from './img-tools.js';

export async function loadDoc(bytes, name) {
  const { PDFDocument } = await lib('pdflib');
  try {
    return await PDFDocument.load(bytes, { parseSpeed: Infinity });
  } catch (e) {
    if (/encrypt/i.test(e.message)) throw new Error(`${name} is password protected. Unlock it first, then drop it here again.`);
    throw new Error(`${name} looks damaged and can't be opened.`);
  }
}

export async function openForDrawing(bytes) {
  const pdfjs = await lib('pdfjs');
  return pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
}

// Small page previews, one at a time so phones keep up
export async function thumbnails(bytes, width, onThumb, isCancelled) {
  const doc = await openForDrawing(bytes);
  for (let i = 1; i <= doc.numPages; i++) {
    if (isCancelled()) break;
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: (width * (window.devicePixelRatio || 1)) / base.width });
    const c = document.createElement('canvas');
    c.width = Math.ceil(viewport.width);
    c.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: c.getContext('2d'), viewport }).promise;
    page.cleanup();
    onThumb(i - 1, c);
  }
  doc.destroy();
}

// Apply the page grid: order, turns and removed pages
export async function organize(bytes, name, pages, total) {
  const untouched = pages.length === total && pages.every((p, i) => p.index === i && !p.rotate);
  if (untouched) return bytes;
  const { PDFDocument, degrees } = await lib('pdflib');
  const src = await loadDoc(bytes, name);
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, pages.map(p => p.index));
  copied.forEach((page, i) => {
    const turn = pages[i].rotate;
    if (turn) page.setRotation(degrees((page.getRotation().angle + turn) % 360));
    out.addPage(page);
  });
  return out.save(FAST);
}

// pdf-lib pauses between chunks by default, which crawls in a background tab
const FAST = { objectsPerTick: Infinity };

const PAPER = { a4: [595.28, 841.89], letter: [612, 792] };

async function addImagePage(doc, item, size = 'fit', margin = 0) {
  const { bytes, png, w, h } = await forPdf(item);
  const img = png ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  let pw, ph;
  if (size === 'fit') {
    const s = Math.min(1, 842 / Math.max(w, h));
    [pw, ph] = [w * s + margin * 2, h * s + margin * 2];
  } else {
    [pw, ph] = PAPER[size];
    if (w > h) [pw, ph] = [ph, pw];
  }
  const s = Math.min((pw - margin * 2) / w, (ph - margin * 2) / h);
  const page = doc.addPage([pw, ph]);
  page.drawImage(img, { x: (pw - w * s) / 2, y: (ph - h * s) / 2, width: w * s, height: h * s });
}

export async function merge(items, onProgress) {
  const { PDFDocument } = await lib('pdflib');
  const out = await PDFDocument.create();
  for (const [i, item] of items.entries()) {
    onProgress(i, items.length);
    if (item.kind === 'pdf') {
      const src = await loadDoc(await item.bytes(), item.name);
      for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
    } else {
      await addImagePage(out, item, 'a4', 28);
    }
  }
  return [{ name: `${baseName(items[0].name)}-merged.pdf`, blob: pdfBlob(await out.save(FAST)) }];
}

export async function imagesToPdf(items, { size, margin }, onProgress) {
  const { PDFDocument } = await lib('pdflib');
  const out = await PDFDocument.create();
  for (const [i, item] of items.entries()) {
    onProgress(i, items.length);
    await addImagePage(out, item, size, Number(margin));
  }
  const name = items.length === 1 ? baseName(items[0].name) : 'images';
  return [{ name: `${name}.pdf`, blob: pdfBlob(await out.save(FAST)) }];
}

const pdfBlob = bytes => new Blob([bytes], { type: 'application/pdf' });

// "1-3, 5, 8-" -> [[0,1,2],[4],[7..last]]
export function parseRanges(text, total) {
  const groups = [];
  for (const part of text.split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d*)\s*(?:-|–|to)\s*(\d*)$/) || part.match(/^(\d+)$/);
    if (!m) throw new Error(`"${part}" isn't a page or range. Try something like 1-3, 5, 8-`);
    const a = m[1] ? Number(m[1]) : 1;
    const b = m.length === 2 || m[0] === m[1] ? a : m[2] ? Number(m[2]) : total;
    if (a < 1 || b > total || a > b) throw new Error(`${part} is outside pages 1 to ${total}.`);
    groups.push(Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i));
  }
  if (!groups.length) throw new Error('Type the pages to keep, like 1-3, 5');
  return groups;
}

export async function split(bytes, name, { mode, ranges }) {
  const { PDFDocument } = await lib('pdflib');
  const src = await loadDoc(bytes, name);
  const total = src.getPageCount();
  const groups = mode === 'each' ? src.getPageIndices().map(i => [i]) : parseRanges(ranges, total);
  const outputs = [];
  for (const g of groups) {
    const out = await PDFDocument.create();
    for (const page of await out.copyPages(src, g)) out.addPage(page);
    const label = g.length === 1 ? `p${g[0] + 1}` : `p${g[0] + 1}-${g[g.length - 1] + 1}`;
    outputs.push({ name: `${baseName(name)}-${label}.pdf`, blob: pdfBlob(await out.save(FAST)) });
  }
  return outputs;
}

async function drawPages(bytes, dpi, onPage) {
  const doc = await openForDrawing(bytes);
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const [w, h] = fitPixels(Math.round((base.width * dpi) / 72), Math.round((base.height * dpi) / 72));
      const viewport = page.getViewport({ scale: w / base.width });
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      await page.render({ canvasContext: ctx, viewport }).promise;
      page.cleanup();
      await onPage(c, i, doc.numPages, base);
      c.width = c.height = 0;
    }
  } finally {
    doc.destroy();
  }
}

export async function toImages(bytes, name, { format, dpi }, onProgress) {
  const outputs = [];
  await drawPages(bytes, Number(dpi), async (c, i, n) => {
    onProgress(i - 1, n);
    const blob = await canvasToBlob(c, format, 0.9);
    outputs.push({ name: `${baseName(name)}-page-${String(i).padStart(String(n).length, '0')}.${EXT[blob.type]}`, blob });
  });
  return outputs;
}

const SHRINK = { strong: [72, 0.5], balanced: [110, 0.62], light: [150, 0.78] };

export async function shrink(bytes, name, { level }, onProgress) {
  const { PDFDocument } = await lib('pdflib');
  const [dpi, q] = SHRINK[level];
  const out = await PDFDocument.create();
  await drawPages(bytes, dpi, async (c, i, n, base) => {
    onProgress(i - 1, n);
    const jpg = await out.embedJpg(new Uint8Array(await (await canvasToBlob(c, 'image/jpeg', q)).arrayBuffer()));
    out.addPage([base.width, base.height]).drawImage(jpg, { x: 0, y: 0, width: base.width, height: base.height });
  });
  return [{ name: `${baseName(name)}-small.pdf`, blob: pdfBlob(await out.save(FAST)) }];
}

// Work in the page as it looks on screen, whatever its rotation
function visual(page) {
  const { x: bx, y: by, width: w, height: h } = page.getCropBox();
  const r = ((page.getRotation().angle % 360) + 360) % 360;
  const map = (vx, vy) =>
    r === 90 ? [bx + w - vy, by + vx] : r === 180 ? [bx + w - vx, by + h - vy] : r === 270 ? [bx + vy, by + h - vx] : [bx + vx, by + vy];
  return { W: r % 180 ? h : w, H: r % 180 ? w : h, r, map };
}

function latinOnly(font, text) {
  try {
    font.encodeText(text);
  } catch {
    throw new Error('PDF text can only use plain Latin letters, numbers and punctuation.');
  }
}

export async function pageNumbers(bytes, name, { place, style }) {
  const { StandardFonts, rgb, degrees } = await lib('pdflib');
  const doc = await loadDoc(bytes, name);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  pages.forEach((page, i) => {
    const text = style === 'of' ? `${i + 1} of ${pages.length}` : String(i + 1);
    const { W, H, r, map } = visual(page);
    const size = Math.max(8, Math.min(W, H) / 55);
    const tw = font.widthOfTextAtSize(text, size);
    const margin = size * 2;
    const vx = place === 'bottom-center' ? (W - tw) / 2 : W - margin - tw;
    const vy = place === 'top-right' ? H - margin : margin - size * 0.6;
    const [x, y] = map(vx, vy);
    page.drawText(text, { x, y, size, font, color: rgb(0.2, 0.2, 0.2), rotate: degrees(r) });
  });
  return [{ name: `${baseName(name)}-numbered.pdf`, blob: pdfBlob(await doc.save(FAST)) }];
}

export async function watermark(bytes, name, { text, place }) {
  const { StandardFonts, rgb, degrees } = await lib('pdflib');
  const doc = await loadDoc(bytes, name);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  latinOnly(font, text);
  for (const page of doc.getPages()) {
    const { W, H, r, map } = visual(page);
    if (place === 'corner') {
      const size = Math.min(W, H) / 40;
      const tw = font.widthOfTextAtSize(text, size);
      const [x, y] = map(W - size * 2 - tw, size * 2);
      page.drawText(text, { x, y, size, font, color: rgb(0.4, 0.4, 0.4), opacity: 0.6, rotate: degrees(r) });
    } else {
      const angle = Math.atan2(H, W);
      const size = Math.min(Math.min(W, H) / 6, (Math.hypot(W, H) * 0.7) / Math.max(1, font.widthOfTextAtSize(text, 1)));
      const tw = font.widthOfTextAtSize(text, size);
      const capH = size * 0.7;
      // start the baseline so the text's middle sits on the page's middle
      const vx = W / 2 - (Math.cos(angle) * tw) / 2 + (Math.sin(angle) * capH) / 2;
      const vy = H / 2 - (Math.sin(angle) * tw) / 2 - (Math.cos(angle) * capH) / 2;
      const [x, y] = map(vx, vy);
      page.drawText(text, { x, y, size, font, color: rgb(0.85, 0.2, 0.15), opacity: 0.22, rotate: degrees(r + (angle * 180) / Math.PI) });
    }
  }
  return [{ name: `${baseName(name)}-watermarked.pdf`, blob: pdfBlob(await doc.save(FAST)) }];
}
