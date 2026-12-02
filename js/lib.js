// Shared helpers: lazy library loading, sizes, names, downloads

const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
const LIBS = {
  pdflib: { src: 'pdf-lib/1.17.1/pdf-lib.min.js', global: 'PDFLib' },
  pdfjs: { src: 'pdf.js/3.11.174/pdf.min.js', global: 'pdfjsLib' },
  zip: { src: 'jszip/3.10.1/jszip.min.js', global: 'JSZip' },
  sortable: { src: 'Sortable/1.15.2/Sortable.min.js', global: 'Sortable' },
};
const loading = {};

export function lib(name) {
  const { src, global } = LIBS[name];
  if (window[global]) return Promise.resolve(window[global]);
  loading[name] ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = CDN + src;
    s.onload = () => {
      if (name === 'pdfjs') window.pdfjsLib.GlobalWorkerOptions.workerSrc = CDN + 'pdf.js/3.11.174/pdf.worker.min.js';
      resolve(window[global]);
    };
    s.onerror = () => { delete loading[name]; reject(new Error('Could not load a library. Check your connection and try again.')); };
    document.head.appendChild(s);
  });
  return loading[name];
}

export function fmtSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
  return (bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
}

export function baseName(name) {
  return name.replace(/\.[^.]+$/, '') || 'file';
}

export const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

// Give every output a unique name inside a zip
export function uniqueNames(outputs) {
  const seen = new Map();
  for (const o of outputs) {
    const n = seen.get(o.name) || 0;
    seen.set(o.name, n + 1);
    if (n) o.name = o.name.replace(/(\.[^.]+)?$/, ` (${n + 1})$1`);
  }
  return outputs;
}

export async function zipOutputs(outputs, name) {
  const JSZip = await lib('zip');
  const zip = new JSZip();
  for (const o of uniqueNames(outputs)) zip.file(o.name, o.blob);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  return { name, blob };
}

export function download({ name, blob }) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// lets the page repaint between steps (rAF would stall in a background tab)
export const nextFrame = () => new Promise(r => setTimeout(r, 16));

export function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('This browser could not save the image.'))), type, quality));
}

// iPhones and iPads refuse canvases over ~16.7 million pixels
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const MAX_PIXELS = IOS ? 16_777_216 : 120_000_000;

export function fitPixels(w, h) {
  const s = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));
  return [Math.max(1, Math.floor(w * s)), Math.max(1, Math.floor(h * s))];
}
