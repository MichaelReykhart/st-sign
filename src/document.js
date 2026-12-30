// Opens PDFs and photos of pages.
import { openPdf, loadImage, straighten, rotate } from './render.js';
import { state, $, show, emit, report, Friendly } from './state.js';

let job = 0, waiting = null; // files that still need a password

function photoPage(canvas, index) {
  const w = canvas.width > canvas.height ? 841.89 : 595.28; // assume A4
  return { index, canvas, w, h: (w * canvas.height) / canvas.width };
}

function contains(bytes, text) {
  const first = text.charCodeAt(0);
  for (let i = bytes.indexOf(first); i >= 0; i = bytes.indexOf(first, i + 1)) {
    let k = 1;
    while (k < text.length && bytes[i + k] === text.charCodeAt(k)) k++;
    if (k === text.length) return true;
  }
  return false;
}

async function isPdf(file) {
  return new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer()).includes('%PDF-');
}

function askPassword(files, again) {
  waiting = files;
  show($('pwNote'), again);
  $('pw').value = '';
  if (!$('pwDlg').open) $('pwDlg').showModal();
  $('pw').focus();
}

/** Returns null when the PDF needs a password first. */
async function readPdf(file, password) {
  const doc = { kind: 'pdf', name: file.name || 'Document.pdf', bytes: new Uint8Array(await file.arrayBuffer()), pages: [] };
  try { doc.pdf = await openPdf(doc.bytes, password); } catch (e) {
    if (e?.name === 'PasswordException') return null;
    throw new Friendly('This PDF is damaged and cannot be opened.');
  }
  doc.signed = contains(doc.bytes, '/ByteRange');
  doc.locked = !!(await doc.pdf.getMetadata().catch(() => null))?.info?.EncryptFilterName;
  for (let i = 0; i < doc.pdf.numPages; i++) {
    const viewport = (await doc.pdf.getPage(i + 1)).getViewport({ scale: 1 });
    doc.pages.push({ index: i, w: viewport.width, h: viewport.height, src: doc.pdf, viewport });
  }
  return doc;
}

export async function openDocument(files, password) {
  const mine = ++job;
  try {
    let doc;
    if ((await Promise.all(files.map(isPdf))).some(Boolean)) {
      if (files.length > 1) throw new Friendly('Please pick one PDF at a time, or several photos.');
      doc = await readPdf(files[0], password);
      if (mine !== job) { doc?.pdf.destroy(); return; }
      if (!doc) { askPassword(files, password !== undefined); return; }
    } else {
      doc = { kind: 'photos', name: files[0].name || 'Document', pages: [] };
      for (const file of files) doc.pages.push(photoPage(straighten(await loadImage(file, 3200)), doc.pages.length));
      if (mine !== job) return;
    }
    if ($('pwDlg').open) $('pwDlg').close();
    state.doc?.pdf?.destroy();
    Object.assign(state, { doc, items: [], selected: null });
    emit('document');
  } catch (e) { if (mine === job) report(e, 'Something went wrong while opening the file.'); }
}

export function rotatePages() {
  state.doc.pages = state.doc.pages.map((p, i) => photoPage(rotate(p.canvas, 90), i));
  Object.assign(state, { items: [], selected: null });
  emit('document');
}

$('pwDlg').addEventListener('close', () => { waiting = null; });
$('pwForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (waiting) openDocument(waiting, $('pw').value);
});
