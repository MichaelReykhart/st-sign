// Creates the signed PDF and checks it against the original before it is saved.
import { stampPdf, replaceWithImages } from './pdf-output.js';
import { openPdf, renderPage, drawItems, grayOf, encode } from './render.js';
import { setTool, refresh } from './editor.js';
import { state, $, el, show, toast, report, Friendly } from './state.js';

const SCAN_DPI = 200;
let file = null; // { bytes, name, url }

/** The PDF standard font only knows Western letters. Anything else is written as a sharp image. */
async function withGlyphs(item) {
  if (item.type === 'sig' || /^[\x20-\x7e\xa0-\xff€‚„…–—‘’“”•]*$/.test(item.text)) return { ...item };
  const k = 6, canvas = el('canvas', { width: Math.ceil(item.w * k), height: Math.ceil(item.h * k) });
  canvas.k = k;
  drawItems(canvas, [{ ...item, x: 0, y: 0 }]);
  return { ...item, png: await encode(canvas, 'image/png') };
}

/** Replace the given pages with images that have the signature and text burnt in. */
async function scan(doc, pages, items) {
  const images = new Map();
  for (const page of pages) {
    const canvas = await renderPage(page, page.canvas ? page.canvas.width / page.w : SCAN_DPI / 72);
    drawItems(canvas, items.filter((i) => i.page === page.index));
    images.set(page.index, await encode(canvas, 'image/jpeg'));
    canvas.width = 0;
  }
  return replaceWithImages({ bytes: doc.bytes, images, sizes: doc.pages.map((p) => [p.w, p.h]) });
}

const CELL = 4;
/** Average brightness per cell, and the same averaged over the 3 by 3 cells around it. */
function cells(gray, width, columns, rows) {
  const fine = new Float32Array(columns * rows), wide = new Float32Array(columns * rows);
  for (let y = 0; y < rows * CELL; y++) for (let x = 0; x < columns * CELL; x++) fine[Math.floor(y / CELL) * columns + Math.floor(x / CELL)] += gray[y * width + x] / (CELL * CELL);
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    let sum = 0, n = 0;
    for (let j = Math.max(0, y - 1); j <= Math.min(rows - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(columns - 1, x + 1); i++) { sum += fine[j * columns + i]; n++; }
    wide[y * columns + x] = sum / n;
  }
  return { fine, wide };
}

/**
 * Compare one finished page with the original plus the placed items.
 * Judging cells together with their surroundings forgives differences in edge smoothing
 * between two renderings, but finds missing or shifted content.
 */
async function pageDiffers(page, finished, items, isImage) {
  const canvas = await renderPage(page, 1.6), { width, height, k } = canvas, columns = Math.floor(width / CELL), rows = Math.floor(height / CELL);
  const read = (c) => cells(grayOf(c), width, columns, rows);
  const original = read(canvas);
  drawItems(canvas, items);
  const wanted = read(canvas), result = await renderPage({ index: page.index, w: page.w, h: page.h, src: finished }, 1.6), got = read(result);
  canvas.width = result.width = 0;
  const added = items.map(() => 0), off = items.map(() => 0);
  let bad = 0;
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    const c = y * columns + x, px = ((x + 0.5) * CELL) / k, py = ((y + 0.5) * CELL) / k, error = Math.abs(got.wide[c] - wanted.wide[c]);
    let inside = false;
    items.forEach((it, i) => {
      if (px < it.x - 3 || px > it.x + it.w + 3 || py < it.y - 3 || py > it.y + it.h + 3) return;
      inside = true;
      added[i] += Math.abs(wanted.wide[c] - original.wide[c]);
      off[i] += error;
    });
    if (Math.abs(got.fine[c] - wanted.fine[c]) > (isImage ? 34 : 20) && error > (inside ? 70 : 26)) bad++;
  }
  return bad > Math.max(3, columns * rows * 0.0006) || off.some((v, i) => v > added[i] * 0.45 + 20);
}

/** Open the finished PDF again and look for differences. Returns what differs, or ''. */
async function findProblem(doc, bytes, items, imagePages) {
  const finished = await openPdf(bytes);
  try {
    if (finished.numPages !== doc.pages.length) return 'the number of pages';
    for (const page of doc.pages) {
      const v = (await finished.getPage(page.index + 1)).getViewport({ scale: 1 }), name = `page ${page.index + 1}`;
      if (Math.abs(v.width - page.w) > 1 || Math.abs(v.height - page.h) > 1) return `the size of ${name}`;
      if (await pageDiffers(page, finished, items.filter((i) => i.page === page.index), imagePages.includes(page))) return name;
    }
    return '';
  } finally { finished.destroy(); }
}

/** Try the gentlest way first. A PDF that fails the check falls back to page images. */
async function create(doc, items, format) {
  const touched = doc.pages.filter((p) => items.some((i) => i.page === p.index)), ways = [];
  if (format === 'pdf' && doc.kind === 'pdf' && !doc.locked) {
    ways.push([[], () => stampPdf({ bytes: doc.bytes, png: state.signature?.png, items, viewports: doc.pages.map((p) => p.viewport) })]);
    ways.push([touched, () => scan(doc, touched, items)]);
  }
  ways.push([doc.pages, () => scan(doc, doc.pages, items)]);
  let fallback = null;
  for (const [imagePages, make] of ways) {
    try {
      const bytes = await make(), problem = await findProblem(doc, bytes, items, imagePages);
      if (!problem) return { bytes, imagePages, problem };
      if (imagePages.length) fallback ||= { bytes, imagePages, problem };
    } catch (e) { console.warn(e); }
  }
  if (!fallback) throw new Friendly('The PDF could not be created. Nothing was saved.');
  return fallback;
}

const sizeText = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);

async function save() {
  const { doc } = state, button = $('save'), label = button.textContent, format = document.querySelector('[name=format]:checked').value;
  setTool(null);
  state.saving = true;
  button.textContent = 'Working…';
  refresh();
  await new Promise((r) => setTimeout(r, 30)); // let the button repaint
  try {
    const items = await Promise.all(state.items.filter((i) => i.type === 'sig' || i.text.trim()).map(withGlyphs));
    const { bytes, imagePages, problem } = await create(doc, items, format);
    if (doc !== state.doc) return;
    if (file) URL.revokeObjectURL(file.url);
    const base = doc.name.replace(/\.[a-z0-9]{2,5}$/i, '') || 'Document';
    file = { bytes, name: `${base}_signed.pdf`, url: URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })) };
    present(doc, imagePages, problem, format);
  } catch (e) { report(e, 'The PDF could not be created. Nothing was saved.'); } finally {
    state.saving = false;
    button.textContent = label;
    refresh();
  }
}

function present(doc, imagePages, problem, format) {
  const link = $('link'), scanned = imagePages.length === doc.pages.length, pages = `${doc.pages.length} ${doc.pages.length === 1 ? 'page' : 'pages'}`;
  link.href = file.url;
  link.download = file.name;
  link.textContent = problem ? 'Save anyway' : 'Download again';
  $('outDlg').classList.toggle('unsure', !!problem);
  $('outIcon').querySelector('use').setAttribute('href', problem ? '#i-alert' : '#i-check');
  $('outTitle').textContent = problem ? 'Please review this PDF' : 'Your signed PDF is ready';
  $('outFile').children[0].textContent = file.name;
  $('outFile').children[1].textContent = `${pages}, ${sizeText(file.bytes.length)}${scanned ? ', protected scan' : ''}`;
  let text = 'Verified against the original: apart from your additions, nothing has changed.';
  if (problem) text = `The verification found a difference on ${problem}. This can be a false alarm. Please save the PDF and review it before you send it.`;
  else if (format === 'pdf' && imagePages.length) text += ` This PDF could not be edited directly, so ${imagePages.length === 1 ? `page ${imagePages[0].index + 1} is now an image` : 'the signed pages are now images'}.`;
  $('outText').textContent = text;
  let canShare = false;
  try { canShare = !window.claude && matchMedia('(pointer:coarse)').matches && navigator.canShare({ files: [asFile()] }); } catch { /* sharing not available */ }
  show($('share'), canShare);
  // As a home screen app, the share sheet is the dependable way to save a file on a phone.
  const viaShare = canShare && (matchMedia('(display-mode:standalone)').matches || navigator.standalone === true);
  $('share').textContent = viaShare ? 'Save or share' : 'Share';
  $('share').classList.toggle('primary', viaShare);
  link.classList.toggle('plain', viaShare);
  if (viaShare && !problem) link.textContent = 'Download';
  $('outDlg').showModal();
  if (!problem && !viaShare) link.click();
}
const asFile = () => new File([file.bytes], file.name, { type: 'application/pdf' });

$('save').addEventListener('click', save);
$('share').addEventListener('click', () => navigator.share({ files: [asFile()] }).catch(() => {}));
$('link').addEventListener('click', async (e) => {
  if (!window.claude?.use) return; // on its own page the browser saves the file directly
  e.preventDefault();
  const downloads = await window.claude.use('downloads');
  if (!downloads) { toast('Saving is not available in this view.'); return; }
  try { await downloads.save({ filename: file.name, data: new Blob([file.bytes], { type: 'application/pdf' }) }); } catch { toast('The download was cancelled. You can try again.'); }
});
