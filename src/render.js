// Canvas work: rendering pages, loading photos, drawing placed items.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { gunzipSync } from 'fflate';
import { toGray, estimateSkew } from './imaging.js';
import { textBaseline } from './pdf-output.js';
import { state, $, el, Friendly } from './state.js';

const cache = new Map();
/** A file the build has embedded in the page. */
function resource(id) {
  if (!cache.has(id)) cache.set(id, gunzipSync(Uint8Array.from(atob($(id).textContent.trim()), (c) => c.charCodeAt(0))));
  return cache.get(id);
}
class EmbeddedFonts {
  async fetch({ filename }) { return resource(`r-font-${filename.replace(/\W/g, '-')}`).slice(); }
}
let worker;
export function openPdf(bytes, password) {
  worker ||= new pdfjs.PDFWorker({ port: new Worker(URL.createObjectURL(new Blob([resource('r-pdfworker')], { type: 'text/javascript' }))) });
  return pdfjs.getDocument({
    data: bytes.slice(), password, worker, isEvalSupported: false, enableXfa: false, verbosity: 0,
    StandardFontDataFactory: EmbeddedFonts, standardFontDataUrl: 'embedded/', useWorkerFetch: false, useSystemFonts: false,
  }).promise;
}

const readable = (canvas) => canvas.getContext('2d', { willReadFrequently: true });
export const imageData = (canvas, x, y, w, h) => readable(canvas).getImageData(x, y, w, h).data;
export const grayOf = (c) => toGray(imageData(c, 0, 0, c.width, c.height), c.width, c.height);
export const encode = (canvas, type) => new Promise((ok, no) => canvas.toBlob(async (blob) => (blob ? ok(new Uint8Array(await blob.arrayBuffer())) : no(new Error('encode'))), type, 0.93));

/** Render a page at `scale` pixels per point. Very large pages are capped to protect phones. */
export async function renderPage(page, scale) {
  const k = Math.min(scale, Math.sqrt(1.4e7 / (page.w * page.h)));
  const canvas = el('canvas', { width: Math.max(1, Math.round(page.w * k)), height: Math.max(1, Math.round(page.h * k)) }), g = readable(canvas);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  if (page.canvas) {
    g.imageSmoothingQuality = 'high';
    g.drawImage(page.canvas, 0, 0, canvas.width, canvas.height);
  } else {
    const source = await page.src.getPage(page.index + 1);
    await source.render({ canvasContext: g, viewport: source.getViewport({ scale: canvas.width / page.w }) }).promise;
  }
  canvas.k = canvas.width / page.w;
  return canvas;
}

export async function loadImage(file, maxSide) {
  let image;
  try { image = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
    const url = URL.createObjectURL(file);
    try {
      image = new Image();
      image.src = url;
      await image.decode();
    } catch {
      const name = (file.name || '').toLowerCase();
      if (/\.(docx?|odt|rtf|pages)$/.test(name)) throw new Friendly('Please save the document as a PDF first, then open the PDF here.');
      if (/\.hei[cf]$/.test(name)) throw new Friendly('This browser cannot open HEIC photos. Save the photo as JPG and try again.');
      throw new Friendly(`“${file.name || 'This file'}” cannot be opened. PDF, JPG and PNG work.`);
    } finally { URL.revokeObjectURL(url); }
  }
  const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height, k = Math.min(1, maxSide / Math.max(w, h));
  const canvas = el('canvas', { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }), g = readable(canvas);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close?.();
  return canvas;
}

export function rotate(src, degrees, fill = '#fff') {
  const swap = Math.abs(degrees % 180) === 90;
  const canvas = el('canvas', { width: swap ? src.height : src.width, height: swap ? src.width : src.height }), g = readable(canvas);
  g.fillStyle = fill;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingQuality = 'high';
  g.translate(canvas.width / 2, canvas.height / 2);
  g.rotate((degrees * Math.PI) / 180);
  g.drawImage(src, -src.width / 2, -src.height / 2);
  return canvas;
}

/** Straighten a slightly tilted photo of a page. */
export function straighten(canvas) {
  const k = Math.min(1, 1100 / Math.max(canvas.width, canvas.height));
  const small = el('canvas', { width: Math.round(canvas.width * k), height: Math.round(canvas.height * k) });
  readable(small).drawImage(canvas, 0, 0, small.width, small.height);
  const gray = grayOf(small), tilt = estimateSkew(gray, small.width, small.height);
  if (Math.abs(tilt) < 0.3) return canvas;
  const edge = [];
  for (let x = 0; x < small.width; x += 7) edge.push(gray[x], gray[(small.height - 1) * small.width + x]);
  const v = edge.sort((a, b) => a - b)[edge.length >> 1];
  return rotate(canvas, -tilt, `rgb(${v},${v},${v})`);
}

export const FONT = 'Helvetica, Arial, "Liberation Sans", sans-serif';
export const INK = '#12121a';
const meter = el('canvas').getContext('2d');
export function measure(text, size) {
  meter.font = `100px ${FONT}`;
  return (meter.measureText(text).width * size) / 100;
}

/** Draw placed items onto a rendered page. */
export function drawItems(canvas, items) {
  const g = canvas.getContext('2d'), k = canvas.k;
  g.imageSmoothingQuality = 'high';
  for (const item of items) {
    if (item.type === 'sig') g.drawImage(state.signature.canvas, item.x * k, item.y * k, item.w * k, item.h * k);
    else {
      g.fillStyle = INK;
      g.font = `${item.size * k}px ${FONT}`;
      g.fillText(item.text, item.x * k, (item.y + textBaseline(item)) * k);
    }
  }
}
