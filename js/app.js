// Paperclip: drop files, the file types pick the tools, one download

import { lib, fmtSize, baseName, download, zipOutputs, nextFrame } from './lib.js';
import * as P from './pdf-tools.js';
import * as I from './img-tools.js';

const $ = sel => document.querySelector(sel);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

// ---- tools: what each set of files can do, with at most two options ----

const QUALITY = { key: 'quality', label: 'Quality', type: 'range', min: 10, max: 95, step: 5, value: 70, unit: '%' };

const TOOLS = {
  merge: [
    { id: 'merge', label: 'Merge', hint: 'Drag the files into the order you want. Images become pages.' },
  ],
  pdf: [
    { id: 'organize', label: 'Pages', hint: 'Tap ↻ to turn a page and ✕ to remove it. Drag pages to reorder.' },
    { id: 'split', label: 'Split', options: [
      { key: 'mode', label: 'Split into', type: 'seg', value: 'each', choices: [['each', 'Every page'], ['ranges', 'Ranges']] },
      { key: 'ranges', label: 'Pages', type: 'text', value: '', placeholder: 'e.g. 1-3, 5, 8-', showIf: o => o.mode === 'ranges' },
    ] },
    { id: 'images', label: 'To images', options: [
      { key: 'format', label: 'Format', type: 'seg', value: 'image/jpeg', choices: [['image/jpeg', 'JPG'], ['image/png', 'PNG']] },
      { key: 'dpi', label: 'Sharpness', type: 'seg', value: '150', choices: [['150', 'Normal'], ['300', 'High']] },
    ] },
    { id: 'numbers', label: 'Page numbers', options: [
      { key: 'place', label: 'Where', type: 'seg', value: 'bottom-center', choices: [['bottom-center', 'Bottom'], ['bottom-right', 'Bottom right'], ['top-right', 'Top right']] },
      { key: 'style', label: 'Style', type: 'seg', value: 'n', choices: [['n', '1'], ['of', '1 of 9']] },
    ] },
    { id: 'watermark', label: 'Watermark', options: [
      { key: 'text', label: 'Text', type: 'text', value: 'CONFIDENTIAL', placeholder: 'Watermark text' },
      { key: 'place', label: 'Where', type: 'seg', value: 'center', choices: [['center', 'Across'], ['corner', 'Corner']] },
    ] },
    { id: 'shrink', label: 'Shrink', hint: 'Pages become pictures, so text can’t be selected afterwards. Best for scans and photos.', options: [
      { key: 'level', label: 'Shrink', type: 'seg', value: 'balanced', choices: [['strong', 'Most'], ['balanced', 'Balanced'], ['light', 'Least']] },
    ] },
  ],
  img: [
    { id: 'compress', label: 'Compress', options: [QUALITY] },
    { id: 'resize', label: 'Resize', options: [
      { key: 'by', label: 'By', type: 'seg', value: 'percent', choices: [['percent', 'Percent'], ['px', 'Longest side']] },
      { key: 'value', label: 'Size', type: 'number', value: 50, unitOf: o => (o.by === 'percent' ? '%' : 'px') },
    ] },
    { id: 'convert', label: 'Convert', options: [
      { key: 'format', label: 'To', type: 'seg', value: 'image/jpeg', choices: [['image/jpeg', 'JPG'], ['image/png', 'PNG'], ['image/webp', 'WebP']] },
    ] },
    { id: 'rotate', label: 'Rotate', options: [
      { key: 'turn', label: 'Turn', type: 'seg', value: '90', choices: [['90', '↻ Right'], ['270', '↺ Left'], ['180', '180°'], ['flip', '⇋ Flip']] },
    ] },
    { id: 'crop', label: 'Crop', hint: 'Drag the box or its corners. Tap another image to preview it. Every image is cropped the same way.', options: [
      { key: 'aspect', label: 'Shape', type: 'seg', value: 'free', choices: [['free', 'Free'], ['1', 'Square'], ['0.8', '4:5'], ['1.7778', '16:9']] },
    ] },
    { id: 'watermark', label: 'Watermark', options: [
      { key: 'text', label: 'Text', type: 'text', value: '© ', placeholder: 'Watermark text' },
      { key: 'place', label: 'Where', type: 'seg', value: 'corner', choices: [['corner', 'Corner'], ['center', 'Across'], ['tiled', 'Tiled']] },
    ] },
    { id: 'pdf', label: 'Make PDF', options: [
      { key: 'size', label: 'Page', type: 'seg', value: 'a4', choices: [['a4', 'A4'], ['letter', 'Letter'], ['fit', 'Fit image']] },
      { key: 'margin', label: 'Margin', type: 'seg', value: '0', choices: [['0', 'None'], ['28', 'Small']] },
    ] },
  ],
};

const VERB = {
  merge: 'Merge', organize: 'Save PDF', split: 'Split', images: 'Make images', numbers: 'Add numbers',
  watermark: 'Add watermark', shrink: 'Shrink', compress: 'Compress', resize: 'Resize', convert: 'Convert',
  rotate: 'Rotate', crop: 'Crop', pdf: 'Make PDF',
};

// ---- state ----

let items = [];           // dropped files, in order
let pages = [];           // single PDF: [{ index, rotate, canvas }]
let pageTotal = 0;
let mode = null;          // 'merge' | 'pdf' | 'img'
let toolId = null;
const values = {};        // values[mode:tool][key]
let cropRect = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
let cropItem = null;
let thumbRun = 0;
let busy = false;
let nextId = 1;

const dropzone = $('#drop');
const picker = $('#picker');
const workspace = $('#work');

// ---- adding files ----

function kindOf(file) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return 'pdf';
  if (file.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name)) return 'img';
  return null;
}

function addFiles(list) {
  const skipped = [];
  for (const file of list) {
    const kind = kindOf(file);
    if (!kind) { skipped.push(file.name); continue; }
    let cached;
    items.push({
      id: nextId++, file, kind, name: file.name, size: file.size,
      type: file.type || (/\.hei[cf]$/i.test(file.name) ? 'image/heic' : ''),
      url: kind === 'img' ? URL.createObjectURL(file) : null,
      bytes: () => (cached ??= file.arrayBuffer().then(b => new Uint8Array(b))),
    });
  }
  if (skipped.length) toast(`Skipped ${skipped.join(', ')}: only PDFs and images work here.`);
  refresh();
}

function removeItem(id) {
  const item = items.find(i => i.id === id);
  if (item?.url) URL.revokeObjectURL(item.url);
  items = items.filter(i => i.id !== id);
  refresh();
}

function startOver() {
  items.forEach(i => i.url && URL.revokeObjectURL(i.url));
  items = [];
  refresh();
}

dropzone.addEventListener('click', () => picker.click());
dropzone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); picker.click(); } });
$('#addMore').addEventListener('click', () => picker.click());
$('#clear').addEventListener('click', startOver);
picker.addEventListener('change', () => { addFiles([...picker.files]); picker.value = ''; });

let dragDepth = 0;
window.addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; document.body.classList.add('dragging'); } });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('dragging');
  if (e.dataTransfer?.files.length && !busy) addFiles([...e.dataTransfer.files]);
});

// ---- deciding the mode ----

function refresh() {
  const pdfs = items.filter(i => i.kind === 'pdf').length;
  const newMode = !items.length ? null : pdfs === 1 && items.length === 1 ? 'pdf' : pdfs ? 'merge' : 'img';
  const singlePdf = newMode === 'pdf' ? items[0] : null;
  if (newMode !== mode || (singlePdf && singlePdf.id !== pages.ownerId)) {
    mode = newMode;
    toolId = mode === 'img' && items.length > 1 ? 'pdf' : mode && TOOLS[mode][0].id;
    if (singlePdf) loadPages(singlePdf);
  }
  if (mode === 'img' && !items.includes(cropItem)) cropItem = items[0];
  $('#result').hidden = true;
  document.body.classList.toggle('has-files', !!mode);
  workspace.hidden = !mode;
  if (mode) render();
}

// ---- single PDF: page grid ----

async function loadPages(item) {
  const run = ++thumbRun;
  pages = [];
  pages.ownerId = item.id;
  pageTotal = 0;
  try {
    const bytes = await item.bytes();
    const doc = await P.loadDoc(bytes, item.name);
    if (run !== thumbRun) return;
    pageTotal = doc.getPageCount();
    pages = Array.from({ length: pageTotal }, (_, index) => ({ index, rotate: 0, canvas: null }));
    pages.ownerId = item.id;
    render();
    await P.thumbnails(bytes, 150, (i, canvas) => {
      const p = pages.find(pg => pg.index === i);
      if (!p) return;
      p.canvas = canvas;
      const slot = document.querySelector(`[data-page="${i}"] .thumb`);
      if (slot) { slot.replaceChildren(canvas); canvas.style.transform = `rotate(${p.rotate}deg)`; }
    }, () => run !== thumbRun);
  } catch (e) {
    if (run === thumbRun) { toast(e.message); startOver(); }
  }
}

// ---- rendering ----

function render() {
  renderFiles();
  renderTools();
  renderOptions();
}

let sortable;
async function renderFiles() {
  const grid = $('#files');
  grid.replaceChildren();
  grid.className = 'files ' + mode;
  $('#summary').textContent = summary();

  if (mode === 'pdf') {
    pages.forEach(p => grid.appendChild(pageCard(p)));
  } else {
    items.forEach(item => grid.appendChild(fileCard(item)));
  }
  const Sortable = await lib('sortable').catch(() => null);
  if (!Sortable) return;
  sortable?.destroy();
  sortable = Sortable.create(grid, {
    animation: 160, delay: 180, delayOnTouchOnly: true, filter: 'button', preventOnFilter: false,
    onEnd: ({ oldIndex, newIndex }) => {
      const list = mode === 'pdf' ? pages : items;
      list.splice(newIndex, 0, list.splice(oldIndex, 1)[0]);
      staleResult();
      $('#summary').textContent = summary();
    },
  });
}

function summary() {
  if (mode === 'pdf') {
    const name = items[0].name;
    if (!pageTotal) return `${name} · opening…`;
    const removed = pageTotal - pages.length;
    return `${name} · ${pages.length} page${pages.length === 1 ? '' : 's'}${removed ? ` (${removed} removed)` : ''}`;
  }
  const total = items.reduce((s, i) => s + i.size, 0);
  return `${items.length} file${items.length === 1 ? '' : 's'} · ${fmtSize(total)}`;
}

function iconButton(label, text, onClick) {
  const b = el('button', 'icon', text);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.title = label;
  b.addEventListener('click', e => { e.stopPropagation(); onClick(); });
  return b;
}

function pageCard(p) {
  const card = el('div', 'card page');
  card.dataset.page = p.index;
  const thumb = el('div', 'thumb');
  if (p.canvas) { thumb.appendChild(p.canvas); p.canvas.style.transform = `rotate(${p.rotate}deg)`; }
  else thumb.appendChild(el('span', 'spinner'));
  const bar = el('div', 'bar');
  bar.append(
    el('span', 'label page-no', String(p.index + 1)),
    iconButton(`Turn page ${p.index + 1}`, '↻', () => {
      p.rotate = (p.rotate + 90) % 360;
      staleResult();
      if (p.canvas) p.canvas.style.transform = `rotate(${p.rotate}deg)`;
    }),
    iconButton(`Remove page ${p.index + 1}`, '✕', () => {
      if (pages.length === 1) return toast('A PDF needs at least one page.');
      pages.splice(pages.indexOf(p), 1);
      card.remove();
      staleResult();
      $('#summary').textContent = summary();
    }),
  );
  card.append(thumb, bar);
  return card;
}

function fileCard(item) {
  const card = el('div', 'card file' + (mode === 'img' && toolId === 'crop' && item === cropItem ? ' selected' : ''));
  const thumb = el('div', 'thumb');
  if (item.kind === 'img') {
    const img = el('img');
    img.alt = '';
    img.src = item.url;
    img.onerror = () => {
      toast(`${item.name} can’t be opened in this browser.${/hei[cf]/i.test(item.type) ? ' HEIC photos open in Safari.' : ''}`);
      removeItem(item.id);
    };
    thumb.appendChild(img);
  } else {
    thumb.appendChild(el('span', 'pdf-badge', 'PDF'));
    item.bytes().then(bytes => P.thumbnails(bytes, 150, (i, c) => thumb.replaceChildren(c), (() => { let n = 0; return () => n++ > 0; })()))
      .catch(() => thumb.replaceChildren(el('span', 'pdf-badge locked', 'Locked')));
  }
  const bar = el('div', 'bar');
  const label = el('span', 'label', item.name);
  label.title = item.name;
  bar.append(label, iconButton(`Remove ${item.name}`, '✕', () => removeItem(item.id)));
  card.append(thumb, bar, el('span', 'size', fmtSize(item.size)));
  card.addEventListener('click', () => {
    if (mode === 'img' && toolId === 'crop') { cropItem = item; render(); }
  });
  return card;
}

function renderTools() {
  const row = $('#tools');
  row.replaceChildren();
  for (const t of TOOLS[mode]) {
    const b = el('button', 'chip' + (t.id === toolId ? ' on' : ''), t.label);
    b.type = 'button';
    b.setAttribute('aria-pressed', t.id === toolId);
    b.addEventListener('click', () => { toolId = t.id; render(); });
    row.appendChild(b);
  }
}

function toolValues() {
  const k = mode + ':' + toolId;
  if (!values[k]) {
    values[k] = {};
    for (const o of currentTool().options || []) values[k][o.key] = o.value;
  }
  return values[k];
}

const currentTool = () => TOOLS[mode].find(t => t.id === toolId);

const staleResult = () => { $('#result').hidden = true; };

function renderOptions() {
  staleResult();
  const tool = currentTool();
  const vals = toolValues();
  const box = $('#options');
  box.replaceChildren();
  for (const o of tool.options || []) {
    if (o.showIf && !o.showIf(vals)) continue;
    const row = el('div', 'opt');
    row.appendChild(el('span', 'opt-label', o.label));
    if (o.type === 'seg') {
      const seg = el('div', 'seg');
      for (const [v, text] of o.choices) {
        const b = el('button', v === vals[o.key] ? 'on' : '', text);
        b.type = 'button';
        b.addEventListener('click', () => {
          vals[o.key] = v;
          if (toolId === 'crop') cropRect = fitAspect(v);
          if (toolId === 'resize' && o.key === 'by') vals.value = v === 'percent' ? 50 : 1600;
          renderOptions();
        });
        seg.appendChild(b);
      }
      row.appendChild(seg);
    } else if (o.type === 'range') {
      const wrap = el('div', 'range');
      const input = el('input');
      Object.assign(input, { type: 'range', min: o.min, max: o.max, step: o.step, value: vals[o.key] });
      const out = el('output', '', vals[o.key] + o.unit);
      input.addEventListener('input', () => { vals[o.key] = Number(input.value); out.textContent = input.value + o.unit; staleResult(); });
      wrap.append(input, out);
      row.appendChild(wrap);
    } else {
      const wrap = el('div', 'field');
      const input = el('input');
      input.type = o.type === 'number' ? 'number' : 'text';
      if (o.type === 'number') { input.inputMode = 'numeric'; input.min = 1; }
      input.value = vals[o.key];
      input.placeholder = o.placeholder || '';
      input.setAttribute('aria-label', o.label);
      input.addEventListener('input', () => { vals[o.key] = o.type === 'number' ? Number(input.value) : input.value; staleResult(); });
      input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
      wrap.appendChild(input);
      if (o.unitOf) wrap.appendChild(el('span', 'unit', o.unitOf(vals)));
      row.appendChild(wrap);
    }
    box.appendChild(row);
  }
  $('#hint').textContent = tool.hint || '';
  $('#hint').hidden = !tool.hint;
  renderCrop();
  $('#go').textContent = VERB[toolId] + (mode === 'img' && toolId !== 'pdf' && items.length > 1 ? ` ${items.length} images` : '');
}

// ---- crop box ----

function fitAspect(aspect) {
  if (aspect === 'free' || !cropItem) return { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
  const img = $('#cropStage img');
  const W = img?.naturalWidth || 1, H = img?.naturalHeight || 1;
  const a = Number(aspect);
  let w = 0.9, h = (w * W) / (a * H);
  if (h > 0.9) { h = 0.9; w = (h * a * H) / W; }
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

function renderCrop() {
  const stage = $('#cropStage');
  const show = mode === 'img' && toolId === 'crop' && cropItem;
  stage.hidden = !show;
  if (!show) return;
  const img = stage.querySelector('img');
  if (img.dataset.id !== String(cropItem.id)) {
    img.dataset.id = cropItem.id;
    img.src = cropItem.url;
    img.onload = () => { const a = toolValues().aspect; if (a !== 'free') { cropRect = fitAspect(a); placeCropBox(); } };
  }
  placeCropBox();
}

function placeCropBox() {
  const box = $('#cropBox');
  Object.assign(box.style, {
    left: cropRect.x * 100 + '%', top: cropRect.y * 100 + '%',
    width: cropRect.w * 100 + '%', height: cropRect.h * 100 + '%',
  });
}

(function cropDrag() {
  const box = $('#cropBox');
  let start = null;
  box.addEventListener('pointerdown', e => {
    e.preventDefault();
    box.setPointerCapture(e.pointerId);
    const frame = $('#cropStage .frame').getBoundingClientRect();
    start = { x: e.clientX, y: e.clientY, rect: { ...cropRect }, handle: e.target.dataset.h || 'move', frame };
  });
  box.addEventListener('pointermove', e => {
    if (!start) return;
    const dx = (e.clientX - start.x) / start.frame.width;
    const dy = (e.clientY - start.y) / start.frame.height;
    const r = { ...start.rect };
    const min = 0.04;
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    if (start.handle === 'move') {
      r.x = clamp(r.x + dx, 0, 1 - r.w);
      r.y = clamp(r.y + dy, 0, 1 - r.h);
    } else {
      const left = start.handle.includes('w'), top = start.handle.includes('n');
      let x1 = r.x, y1 = r.y, x2 = r.x + r.w, y2 = r.y + r.h;
      if (left) x1 = clamp(x1 + dx, 0, x2 - min); else x2 = clamp(x2 + dx, x1 + min, 1);
      if (top) y1 = clamp(y1 + dy, 0, y2 - min); else y2 = clamp(y2 + dy, y1 + min, 1);
      const aspect = toolValues().aspect;
      if (aspect !== 'free') {
        // keep the chosen shape: height follows width
        const img = $('#cropStage img');
        let w = x2 - x1, h = (w * img.naturalWidth) / (Number(aspect) * img.naturalHeight);
        const maxH = top ? y2 : 1 - y1;
        if (h > maxH) { h = maxH; w = (h * Number(aspect) * img.naturalHeight) / img.naturalWidth; }
        if (left) x1 = x2 - w; else x2 = x1 + w;
        if (top) y1 = y2 - h; else y2 = y1 + h;
      }
      Object.assign(r, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
    }
    cropRect = r;
    placeCropBox();
    staleResult();
  });
  const end = () => { start = null; };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
})();

// ---- running a tool ----

$('#go').addEventListener('click', run);

function progress(i, n) {
  $('#status').textContent = n > 1 ? `Working… ${i + 1} of ${n}` : 'Working…';
}

async function run() {
  if (busy || !mode) return;
  const vals = { ...toolValues() };
  busy = true;
  document.body.classList.add('busy');
  $('#go').disabled = true;
  progress(0, 1);
  await nextFrame();
  try {
    const inSize = items.reduce((s, i) => s + i.size, 0);
    const outputs = await runTool(vals);
    const result = outputs.length === 1 ? outputs[0] : await zipOutputs(outputs, zipName());
    showResult(outputs, result, inSize);
  } catch (e) {
    console.error(e);
    toast(e.message || 'Something went wrong with that file.');
  } finally {
    busy = false;
    document.body.classList.remove('busy');
    $('#go').disabled = false;
    $('#status').textContent = '';
  }
}

function zipName() {
  const first = baseName(items[0].name);
  return `${items.length > 1 ? 'paperclip' : first}-${toolId}.zip`;
}

async function runTool(vals) {
  if (mode === 'merge') return P.merge(items, progress);

  if (mode === 'pdf') {
    const item = items[0];
    if (!pageTotal) throw new Error('Still opening the PDF. Try again in a moment.');
    const bytes = await P.organize(await item.bytes(), item.name, pages, pageTotal);
    const name = item.name;
    switch (toolId) {
      case 'organize': return [{ name: `${baseName(name)}-edited.pdf`, blob: new Blob([bytes], { type: 'application/pdf' }) }];
      case 'split': return P.split(bytes, name, vals);
      case 'images': return P.toImages(bytes, name, vals, progress);
      case 'numbers': return P.pageNumbers(bytes, name, vals);
      case 'watermark':
        if (!vals.text.trim()) throw new Error('Type the watermark text first.');
        return P.watermark(bytes, name, vals);
      case 'shrink': {
        const out = await P.shrink(bytes, name, vals, progress);
        // pictures of text pages can come out bigger: hand back the original then
        if (out[0].blob.size >= bytes.length) return [{ name, blob: new Blob([bytes], { type: 'application/pdf' }) }];
        return out;
      }
    }
  }

  if (toolId === 'pdf') return P.imagesToPdf(items, vals, progress);
  if (toolId === 'watermark' && !vals.text.trim()) throw new Error('Type the watermark text first.');
  const fn = {
    compress: item => I.compress(item, { quality: vals.quality / 100 }),
    resize: item => I.resize(item, vals),
    convert: item => I.convert(item, vals),
    rotate: item => I.rotate(item, vals),
    crop: item => I.crop(item, { rect: cropRect, aspect: vals.aspect === 'free' ? 0 : Number(vals.aspect) }),
    watermark: item => I.watermark(item, vals),
  }[toolId];
  const outputs = [];
  for (const [i, item] of items.entries()) {
    progress(i, items.length);
    outputs.push(await fn(item));
    await nextFrame();
  }
  return outputs;
}

// ---- result ----

let lastResult = null;

function showResult(outputs, result, inSize) {
  lastResult = result;
  const box = $('#result');
  const outSize = outputs.reduce((s, o) => s + o.blob.size, 0);
  const saved = inSize - outSize;
  $('#resultTitle').textContent = outputs.length === 1 ? 'Ready' : `${outputs.length} files ready`;
  const showSaving = ['compress', 'shrink'].includes(toolId);
  $('#resultMeta').textContent = showSaving
    ? saved > 0
      ? `${fmtSize(inSize)} → ${fmtSize(outSize)} · ${Math.round((saved / inSize) * 100)}% smaller`
      : `${fmtSize(outSize)} · couldn’t make ${outputs.length === 1 ? 'it' : 'these'} any smaller`
    : `${result.name} · ${fmtSize(result.blob.size)}`;
  const list = $('#resultList');
  list.replaceChildren();
  if (outputs.length > 1) {
    for (const o of outputs.slice(0, 50)) {
      const li = el('li');
      li.append(el('span', 'name', o.name), el('span', 'muted', (o.note ? o.note + ' · ' : '') + fmtSize(o.blob.size)));
      li.addEventListener('click', () => download(o));
      li.title = 'Download just this one';
      list.appendChild(li);
    }
    if (outputs.length > 50) list.appendChild(el('li', 'muted', `and ${outputs.length - 50} more in the zip`));
  }
  $('#download').textContent = outputs.length === 1 ? 'Download' : 'Download all (zip)';
  box.hidden = false;
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

$('#download').addEventListener('click', () => lastResult && download(lastResult));
$('#again').addEventListener('click', () => { $('#result').hidden = true; });
$('#restart').addEventListener('click', startOver);

// ---- toast ----

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 5000);
}
$('#toast').addEventListener('click', () => ($('#toast').hidden = true));

// warm up the libraries the first drop will need
window.addEventListener('load', () => setTimeout(() => { lib('pdflib'); lib('pdfjs'); lib('sortable'); }, 800));
