// Turns a photo into a clean signature, and runs the dialog that adjusts it.
import { extractSignature } from './imaging.js';
import { loadImage, rotate, imageData, encode } from './render.js';
import { state, $, el, show, emit, report } from './state.js';

const INKS = { blue: [27, 48, 150], black: [16, 16, 20] };
const view = $('sigView');
let cut = null; // result of extractSignature
let cropping = false;

export async function openSignature(file) {
  try {
    state.photo = { src: await loadImage(file, 1800), crop: null };
    $('faint').value = 0;
    setCropping(false);
    await extract();
    if (!state.signature && !$('sigDlg').open) $('sigDlg').showModal();
  } catch (e) { report(e, 'This photo cannot be opened.'); }
}

function setNote(text, warn = false) {
  $('sigNote').textContent = text;
  $('sigNote').classList.toggle('warn', warn);
  show($('sigNote'), !!text);
}

async function extract() {
  const { src, crop } = state.photo, r = crop || { x: 0, y: 0, w: src.width, h: src.height };
  cut = extractSignature(imageData(src, r.x, r.y, r.w, r.h), r.w, r.h, { sensitivity: Number($('faint').value) });
  if (!cut) setNote('No signature found. Use a dark pen on white paper, take the photo in good, even light, or crop to the signature.', true);
  else if (cut.contrast < 0.3) setNote('The ink is very faint. A darker pen and good, even light give a clearer result.');
  else setNote(cut.h > cut.w * 1.35 ? 'If the signature is sideways, use Rotate.' : '');
  await colour();
}

async function colour() {
  if (state.signature) URL.revokeObjectURL(state.signature.url);
  state.signature = null;
  if (!cut) { view.width = view.height = 1; emit('signature'); return; }
  const { w, h, alpha } = cut, [r, g, b] = INKS[document.querySelector('[name=ink]:checked').value] || cut.color;
  const canvas = el('canvas', { width: w, height: h }), ctx = canvas.getContext('2d'), pixels = ctx.createImageData(w, h);
  for (let i = 0; i < alpha.length; i++) pixels.data.set([r, g, b, alpha[i]], i * 4);
  ctx.putImageData(pixels, 0, 0);
  for (const target of [view, $('sigCard')]) preview(target, canvas);
  const png = await encode(canvas, 'image/png');
  state.signature = { canvas, png, url: URL.createObjectURL(new Blob([png], { type: 'image/png' })), aspect: w / h };
  emit('signature');
}

function preview(target, canvas) {
  const k = Math.min(1, 700 / canvas.width, 270 / canvas.height), margin = 12;
  target.width = Math.round(canvas.width * k) + 2 * margin;
  target.height = Math.round(canvas.height * k) + 2 * margin;
  const g = target.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, margin, margin, target.width - 2 * margin, target.height - 2 * margin);
}

// ---------- crop ----------
const cropScale = () => Math.min(1, 900 / state.photo.src.width);

function setCropping(on) {
  cropping = on;
  $('crop').setAttribute('aria-pressed', on);
  $('sigPaper').classList.toggle('crop', on);
  if (!on) return;
  drawCrop();
  setNote('Drag a box around the signature. Tap once to use the whole photo.');
}

function drawCrop(r) {
  const { src } = state.photo, k = cropScale();
  view.width = src.width * k;
  view.height = src.height * k;
  const g = view.getContext('2d');
  g.drawImage(src, 0, 0, view.width, view.height);
  if (!r) return;
  g.fillStyle = '#0a140fa6';
  g.fillRect(0, 0, view.width, view.height);
  if (r.w > 1 && r.h > 1) g.drawImage(src, r.x / k, r.y / k, r.w / k, r.h / k, r.x, r.y, r.w, r.h);
  g.strokeStyle = '#52c99a';
  g.lineWidth = 3;
  g.strokeRect(r.x, r.y, r.w, r.h);
}

let from = null, box = null;
function pointIn(e) {
  const b = view.getBoundingClientRect(), at = (p, start, size, max) => Math.max(0, Math.min(max, ((p - start) / size) * max));
  return [at(e.clientX, b.left, b.width, view.width), at(e.clientY, b.top, b.height, view.height)];
}
view.addEventListener('pointerdown', (e) => {
  if (!cropping) return;
  e.preventDefault();
  view.setPointerCapture(e.pointerId);
  from = pointIn(e);
  box = null;
});
view.addEventListener('pointermove', (e) => {
  if (!from) return;
  const [x, y] = pointIn(e);
  box = { x: Math.min(from[0], x), y: Math.min(from[1], y), w: Math.abs(from[0] - x), h: Math.abs(from[1] - y) };
  drawCrop(box);
});
view.addEventListener('pointercancel', () => { from = null; });
view.addEventListener('pointerup', () => {
  if (!from) return;
  from = null;
  const { src } = state.photo, k = cropScale();
  state.photo.crop = null;
  if (box && box.w > 25 && box.h > 15) {
    const x = Math.round(box.x / k), y = Math.round(box.y / k);
    state.photo.crop = { x, y, w: Math.min(src.width - x, Math.round(box.w / k)), h: Math.min(src.height - y, Math.round(box.h / k)) };
  }
  setCropping(false);
  extract();
});

// ---------- dialog ----------
let pending;
$('faint').addEventListener('input', () => { clearTimeout(pending); pending = setTimeout(() => { setCropping(false); extract(); }, 120); });
$('rotate').addEventListener('click', () => { Object.assign(state.photo, { src: rotate(state.photo.src, 90), crop: null }); setCropping(false); extract(); });
$('crop').addEventListener('click', () => { if (cropping) { setCropping(false); extract(); } else setCropping(true); });
$('replace').addEventListener('click', () => $('fileSig').click());
$('sigDlg').addEventListener('close', () => { if (cropping) { setCropping(false); extract(); } else emit('signature'); });
document.querySelectorAll('[name=ink]').forEach((r) => r.addEventListener('change', () => cut && colour()));
