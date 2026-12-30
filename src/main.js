// Entry point: the start page, and the switch to the editor once both files are there.
import { openDocument, rotatePages } from './document.js';
import { openSignature } from './signature.js';
import { buildPages, adoptSignature, setTool } from './editor.js';
import { renderPage } from './render.js';
import { sampleFiles } from './sample.js';
import { state, $, show, on } from './state.js';
import './export.js';

async function drawSheet() {
  const { doc, signature, photo } = state;
  $('sheet').classList.toggle('doc', !!doc);
  $('sheet').classList.toggle('sig', !!signature);
  show($('sigCard'), !!signature);
  show($('adjust'), !!photo);
  $('sigInfo').textContent = signature ? 'Click it to use another photo.' : 'Dark ink on white paper, in good, even light.';
  show($('docChip'), !!doc);
  show($('docCard'), !!doc);
  if (!doc) return;
  $('docName').textContent = doc.name;
  $('docInfo').textContent = doc.pages.length === 1 ? '1 page' : `${doc.pages.length} pages`;
  const page = await renderPage(doc.pages[0], 820 / doc.pages[0].w), card = $('docCard');
  card.width = page.width;
  card.height = page.height;
  card.getContext('2d').drawImage(page, 0, 0);
}

/** Both files are there: show the document and hand over the signature. */
function enterEditor() {
  if (!state.doc || !state.signature || $('sigDlg').open) return false;
  if (!$('editor').hidden) return true;
  show($('start'), false);
  show($('editor'), true);
  buildPages();
  adoptSignature();
  setTool('sig');
  return true;
}

on('document', () => {
  if ($('editor').hidden) { if (!enterEditor()) drawSheet(); return; }
  buildPages();
  setTool('sig');
});
on('signature', () => {
  if ($('editor').hidden) { if (!enterEditor()) drawSheet(); return; }
  adoptSignature();
});

// ---------- files ----------
function pick(input, open) {
  $(input).addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) open(files); });
}
const openPhoto = (files) => openSignature(files[0]);
pick('fileDoc', openDocument);
pick('fileSig', openPhoto);
for (const [id, open] of [['dropDoc', openDocument], ['dropSig', openPhoto]]) {
  const zone = $(id);
  zone.addEventListener('dragover', () => zone.classList.add('over'));
  for (const t of ['dragleave', 'drop']) zone.addEventListener(t, () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); const files = [...e.dataTransfer.files]; if (files.length) open(files); });
}
// Dropped anywhere else: the first missing file. The editor ignores stray files, so no work gets lost.
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.length || $('start').hidden) return;
  if (state.doc && files[0].type.startsWith('image/')) openPhoto(files); else openDocument(files);
});

$('sample').addEventListener('click', async () => {
  $('sample').disabled = true;
  try {
    const files = await sampleFiles();
    await openSignature(files.signature);
    await openDocument([files.document]);
  } finally { $('sample').disabled = false; }
});

// ---------- about page ----------
/** The address decides: #about shows the about page, anything else the start page. */
function route() {
  if (!$('editor').hidden) return;
  const about = location.hash === '#about';
  if ($('about').hidden !== about) return;
  show($('about'), about);
  show($('start'), !about);
  scrollTo(0, 0);
  if (about) $('about').querySelector('h1').focus({ preventScroll: true });
}
addEventListener('hashchange', route);
route();

// ---------- home screen app ----------
// Only on the website. A downloaded copy opened as a file needs none of this.
if (document.querySelector('meta[name=application-name]') && location.protocol.startsWith('http')) {
  document.head.append(Object.assign(document.createElement('link'), { rel: 'manifest', href: 'manifest.webmanifest' }));
  navigator.serviceWorker?.register('sw.js').catch(() => { /* the app still works, just not offline */ });
}

// ---------- dialogs and leaving ----------
for (const id of ['settings', 'adjust']) $(id).addEventListener('click', () => $('sigDlg').showModal());
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
$('turn').addEventListener('click', rotatePages);
$('reset').addEventListener('click', () => {
  state.doc?.bytes?.fill(0);
  state.signature?.png.fill(0);
  document.querySelectorAll('canvas').forEach((c) => { c.width = 0; });
  document.querySelectorAll('input[type=text],input[type=password]').forEach((i) => { i.value = ''; });
  location.reload();
});
