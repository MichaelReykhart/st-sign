// The document view: pages, tools, placed items, history and zoom.
import { renderPage, measure, FONT, INK } from './render.js';
import { textBaseline } from './pdf-output.js';
import { state, $, el, icon, show } from './state.js';

const stage = $('stage'), MAX_WIDTH = 860;
const press = matchMedia('(pointer:coarse)').matches ? 'Tap' : 'Click';
const HINTS = { sig: 'the line where you want to sign', date: 'where today’s date goes', text: 'where the text goes' };
let zoom = 1, watcher, current = 0;
let past = [], future = [], lastSize = { sig: 0, text: 11 }, ids = 0;

const selected = () => state.items.find((i) => i.id === state.selected);
const pageOf = (item) => state.doc.pages[item.page];

// ---------- pages ----------
export function buildPages() {
  watcher?.disconnect();
  past = []; future = []; zoom = 1; current = 0;
  const { doc } = state, many = doc.pages.length > 1;
  $('title').children[0].textContent = doc.name;
  $('title').children[1].textContent = many ? `${doc.pages.length} pages` : '1 page';
  show($('turn'), doc.kind === 'photos');
  const notes = [];
  if (doc.signed) notes.push('This PDF already carries a digital signature. Any change makes that signature invalid.');
  if (doc.locked) notes.push('This PDF is locked against changes. The signed copy will be saved as a scan.');
  $('notice').textContent = notes.join(' ');
  show($('notice'), !!notes.length);
  document.querySelector('[name=format][value=pdf]').disabled = doc.locked || doc.kind === 'photos';
  if (doc.locked || doc.kind === 'photos') document.querySelector('[name=format][value=scan]').checked = true;

  $('pages').replaceChildren(...doc.pages.map(pageNode));
  show($('rail'), many);
  $('rail').replaceChildren(...(many ? doc.pages.map(railButton) : []));
  layout();
  stage.scrollTo(0, 0);
  watcher = new IntersectionObserver((entries) => entries.forEach((e) => {
    const page = state.doc?.pages[e.target.dataset.i];
    if (!page) return;
    page.near = e.isIntersecting;
    if (page.near) paint(page); else { page.view.width = 0; page.painted = 0; }
  }), { root: stage, rootMargin: '900px 0px' });
  doc.pages.forEach((p) => watcher.observe(p.node));
  if (many && matchMedia('(min-width:1081px)').matches) paintRail(doc);
  drawItems();
}

function pageNode(page) {
  page.view = el('canvas');
  page.layer = el('div');
  page.painted = 0;
  const node = page.node = el('div', { className: 'page' }, page.view, page.layer);
  node.dataset.i = page.index;
  node.style.aspectRatio = `${page.w} / ${page.h}`;
  node.setAttribute('aria-label', `Page ${page.index + 1}`);
  node.addEventListener('click', (e) => place(e, page));
  node.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') moveGhost(e, page); });
  node.addEventListener('pointerleave', dropGhost);
  return node;
}

async function paint(page) {
  const width = page.node.clientWidth, want = Math.min(width * Math.min(2.5, devicePixelRatio || 1), 2600);
  if (!width || Math.abs(page.painted - want) < 30 || page.painting) return;
  page.painting = true;
  try {
    const c = await renderPage(page, want / page.w);
    if (page.near) {
      page.view.width = c.width;
      page.view.height = c.height;
      page.view.getContext('2d').drawImage(c, 0, 0);
      page.painted = want;
    }
    c.width = 0;
  } catch (e) { console.error(e); } finally { page.painting = false; }
  if (page.near && Math.abs(page.node.clientWidth - width) > 1) paint(page); // zoomed meanwhile
}

/** Size the pages for the current zoom and keep the middle of the view in place. */
function layout() {
  const middle = (stage.scrollTop + stage.clientHeight / 2) / (stage.scrollHeight || 1), across = (stage.scrollLeft + stage.clientWidth / 2) / (stage.scrollWidth || 1);
  const width = Math.max(200, Math.min(MAX_WIDTH, stage.clientWidth - (stage.clientWidth < 700 ? 24 : 72))) * zoom;
  for (const p of state.doc.pages) p.node.style.width = `${width}px`;
  stage.scrollTo(across * stage.scrollWidth - stage.clientWidth / 2, middle * stage.scrollHeight - stage.clientHeight / 2);
  $('zoomFit').textContent = `${Math.round(zoom * 100)}%`;
  $('zoomOut').disabled = zoom <= 0.5;
  $('zoomIn').disabled = zoom >= 4;
  state.doc.pages.forEach((p) => p.near && paint(p));
}
function setZoom(value) { zoom = Math.max(0.5, Math.min(4, value)); layout(); }

// ---------- page thumbnails ----------
function railButton(page) {
  page.thumb = el('canvas', { width: 156, height: Math.round((156 * page.h) / page.w) });
  page.label = el('span', { textContent: page.index + 1 });
  const button = el('button', { type: 'button' }, page.thumb, page.label);
  button.setAttribute('aria-label', `Go to page ${page.index + 1}`);
  button.addEventListener('click', () => stage.scrollTo({ top: page.node.offsetTop - 28, behavior: 'smooth' }));
  return button;
}
async function paintRail(doc) {
  for (const p of doc.pages) {
    if (state.doc !== doc) return;
    const c = await renderPage(p, 156 / p.w);
    p.thumb.getContext('2d').drawImage(c, 0, 0, p.thumb.width, p.thumb.height);
  }
}
function markCurrent() {
  if (!state.doc || state.doc.pages.length < 2) return;
  const line = stage.scrollTop + stage.clientHeight * 0.4;
  current = Math.max(0, state.doc.pages.findLastIndex((p) => p.node.offsetTop <= line));
  [...$('rail').children].forEach((b, i) => {
    if (i !== current) b.removeAttribute('aria-current');
    else if (!b.hasAttribute('aria-current')) { b.setAttribute('aria-current', 'page'); b.scrollIntoView({ block: 'nearest' }); }
  });
}

// ---------- history ----------
const snapshot = () => state.items.map((i) => ({ ...i }));
function remember() { past.push(snapshot()); future = []; if (past.length > 80) past.shift(); }
function step(back, forward) {
  if (!back.length) return;
  forward.push(snapshot());
  state.items = back.pop();
  state.selected = null;
  drawItems();
}
const undo = () => step(past, future), redo = () => step(future, past);

// ---------- items ----------
const today = () => new Date().toLocaleDateString(navigator.language, { day: '2-digit', month: '2-digit', year: 'numeric' });
function clamp(item) {
  const p = pageOf(item);
  item.x = Math.max(0, Math.min(p.w - item.w, item.x));
  item.y = Math.max(0, Math.min(p.h - item.h, item.y));
}
/** Text grows to the right, its left edge stays. */
function fitText(item) {
  item.w = Math.max(item.size * 0.6, measure(item.text, item.size));
  item.h = item.size * 1.2;
}
/** A new item for the tool in hand. It stands on the clicked point, the way ink stands on a line. */
function makeItem(kind, x, y, page) {
  const item = { page: page.index };
  if (kind === 'sig') {
    const { aspect } = state.signature;
    item.type = 'sig';
    item.h = lastSize.sig || Math.min(46, 170 / aspect, page.h * 0.3);
    item.w = item.h * aspect;
    item.y = y - item.h * 0.96;
  } else {
    Object.assign(item, { type: 'text', text: kind === 'date' ? today() : 'Text', size: lastSize.text });
    fitText(item);
    item.y = y - 2 - textBaseline(item);
  }
  item.x = x - item.w / 2;
  clamp(item);
  return item;
}
function pointOn(e, page) {
  const r = page.node.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * page.w, ((e.clientY - r.top) / r.height) * page.h];
}
const canPlace = () => state.tool && (state.tool !== 'sig' || state.signature);

export function setTool(tool) {
  state.tool = tool;
  dropGhost();
  stage.classList.toggle('armed', !!tool);
  document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === tool));
  if (tool) select(null); else refresh();
}
function dropGhost() { document.querySelector('.ghost')?.remove(); }
function moveGhost(e, page) {
  if (!canPlace()) return;
  const item = makeItem(state.tool, ...pointOn(e, page), page);
  let node = page.layer.querySelector('.ghost');
  if (!node) {
    dropGhost();
    node = el('div', { className: 'item ghost' }, face(item));
    page.layer.append(node);
  }
  position(node, item);
}
function add(item) {
  remember();
  item.id = ++ids;
  state.items.push(item);
  state.selected = item.id;
}
function place(e, page) {
  if (!canPlace()) return;
  const kind = state.tool;
  add(makeItem(kind, ...pointOn(e, page), page));
  setTool(null);
  drawItems();
  if (kind === 'text') { $('text').focus(); $('text').select(); }
}
function duplicate(item) {
  const copy = { ...item, x: item.x + 14, y: item.y + 14 };
  clamp(copy);
  add(copy);
  drawItems();
}
function remove(item) {
  remember();
  state.items = state.items.filter((i) => i !== item);
  state.selected = null;
  drawItems();
}
/** Scale an item around the corner opposite to the one being dragged. */
function resize(item, factor, from = item, corner = 'se') {
  const p = pageOf(item), base = { ...from }, least = item.type === 'sig' ? 12 : 5;
  const f = Math.max(least / base.h, Math.min(p.w / base.w, p.h / base.h, factor));
  item.w = base.w * f;
  item.h = base.h * f;
  if (corner.includes('w')) item.x = base.x + base.w - item.w;
  if (corner.includes('n')) item.y = base.y + base.h - item.h;
  if (item.type === 'text') item.size = lastSize.text = base.size * f; else lastSize.sig = item.h;
}

function position(node, item) {
  const p = pageOf(item), pc = (v, of) => `${(v / of) * 100}%`;
  Object.assign(node.style, { left: pc(item.x, p.w), top: pc(item.y, p.h), width: pc(item.w, p.w), height: pc(item.h, p.h) });
  node.classList.toggle('high', item.y * (p.node.clientWidth / p.w) < 50); // no room above for the action bar
}
function face(item) {
  if (item.type === 'sig') return el('img', { src: state.signature.url, alt: '', draggable: false });
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), text = document.createElementNS(ns, 'text');
  svg.setAttribute('viewBox', `0 0 ${item.w} ${item.h}`);
  for (const [k, v] of Object.entries({ y: textBaseline(item), 'font-size': item.size, 'font-family': FONT, fill: INK })) text.setAttribute(k, v);
  text.textContent = item.text;
  svg.append(text);
  return svg;
}
function action(name, label, fn) {
  const b = el('button', { type: 'button', title: label, tabIndex: -1 }, icon(name));
  b.setAttribute('aria-label', label);
  b.addEventListener('click', fn);
  return b;
}
function itemNode(item) {
  const bar = el('div', { className: 'bar' }, action('copy', 'Duplicate', () => duplicate(item)), action('trash', 'Remove', () => remove(item)));
  const grips = ['nw', 'ne', 'sw', 'se'].map((corner) => { const g = el('span', { className: `grip ${corner}` }); g.dataset.corner = corner; return g; });
  const node = el('div', { className: item.type === 'text' ? 'item text' : 'item', tabIndex: 0 }, face(item), ...grips, bar);
  node.dataset.id = item.id;
  node.classList.toggle('on', state.selected === item.id);
  node.setAttribute('role', 'group');
  node.setAttribute('aria-label', `${item.type === 'sig' ? 'Signature' : item.text}. Arrow keys move it, plus and minus resize it, Delete removes it.`);
  node.addEventListener('click', (e) => e.stopPropagation());
  node.addEventListener('focus', () => state.selected !== item.id && select(item));
  node.addEventListener('keydown', (e) => itemKey(e, item, node));
  draggable(node, item);
  position(node, item);
  return node;
}
export function drawItems() {
  document.querySelectorAll('.item').forEach((n) => n.remove());
  for (const item of state.items) if (item.type === 'text' || state.signature) pageOf(item).layer.append(itemNode(item));
  refresh();
}
function draggable(node, item) {
  let drag = null;
  node.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.closest('.bar')) return;
    e.preventDefault();
    node.focus({ preventScroll: true });
    select(item);
    node.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, k: pageOf(item).w / pageOf(item).node.clientWidth, from: { ...item }, corner: e.target.dataset.corner, moved: false };
  });
  node.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
      drag.moved = true;
      remember();
      node.classList.add('moving');
    }
    const { from, corner } = drag, dx = (e.clientX - drag.x) * drag.k, dy = (e.clientY - drag.y) * drag.k;
    if (corner) {
      const sx = corner.includes('w') ? -1 : 1, sy = corner.includes('n') ? -1 : 1;
      resize(item, ((from.w + sx * dx) / from.w + (from.h + sy * dy) / from.h) / 2, from, corner);
    } else { item.x = from.x + dx; item.y = from.y + dy; }
    clamp(item);
    position(node, item);
  });
  const end = () => { const moved = drag?.moved; drag = null; node.classList.remove('moving'); if (moved) refresh(); };
  node.addEventListener('pointerup', end);
  node.addEventListener('pointercancel', end);
}
function itemKey(e, item, node) {
  if (e.ctrlKey || e.metaKey) return;
  const n = e.shiftKey ? 8 : 1;
  const move = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key], scale = { '+': 1.06, '=': 1.06, '-': 1 / 1.06 }[e.key];
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(item); return; }
  if (!move && !scale) return;
  e.preventDefault();
  remember();
  if (move) { item.x += move[0]; item.y += move[1]; } else resize(item, scale);
  clamp(item);
  position(node, item);
  refresh();
}
function select(item) {
  state.selected = item?.id || null;
  document.querySelectorAll('.item').forEach((n) => n.classList.toggle('on', n.dataset.id === String(state.selected)));
  refresh();
}

/** The signature was changed: placed copies keep their height and centre. */
export function adoptSignature() {
  if (state.signature) {
    $('sigThumb').src = state.signature.url;
    for (const i of state.items) if (i.type === 'sig') { const middle = i.x + i.w / 2; i.w = i.h * state.signature.aspect; i.x = middle - i.w / 2; }
  }
  drawItems();
}

export function refresh() {
  if (!state.doc) return;
  const item = selected();
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
  $('save').disabled = state.saving || !state.items.some((i) => (i.type === 'sig' ? state.signature : i.text.trim()));
  $('hint').textContent = state.tool ? `${press} ${HINTS[state.tool]}` : '';
  show($('selected'), !!item);
  if (item) {
    const text = item.type === 'text', size = $('size');
    $('selTitle').textContent = text ? 'Selected text' : 'Selected signature';
    show($('text'), text);
    if (text && $('text').value !== item.text) $('text').value = item.text;
    size.min = text ? 6 : 12; size.max = text ? 48 : 160;
    size.value = text ? item.size : item.h;
  }
  state.doc.pages.forEach((p) => p.label?.replaceChildren(String(p.index + 1), ...(state.items.some((i) => i.page === p.index) ? [el('i')] : [])));
}

// ---------- wiring ----------
/** Typing or sliding is one step in the history, not one per keystroke. */
function editSelected(input, change) {
  let touched = null;
  for (const t of ['focus', 'pointerdown']) input.addEventListener(t, () => { touched = null; });
  input.addEventListener('input', () => {
    const item = selected();
    if (!item) return;
    if (touched !== item.id) { remember(); touched = item.id; }
    change(item);
    clamp(item);
    drawItems();
  });
}
editSelected($('text'), (item) => { item.text = $('text').value; fitText(item); });
editSelected($('size'), (item) => {
  const x = item.x + item.w / 2, bottom = item.y + item.h;
  resize(item, Number($('size').value) / (item.type === 'text' ? item.size : item.h));
  item.x = x - item.w / 2;
  item.y = bottom - item.h;
});
$('text').addEventListener('keydown', (e) => { if (e.key === 'Enter') { $('text').blur(); select(null); } });

document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(state.tool === b.dataset.tool ? null : b.dataset.tool)));
$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
$('zoomIn').addEventListener('click', () => setZoom(zoom * 1.25));
$('zoomOut').addEventListener('click', () => setZoom(zoom / 1.25));
$('zoomFit').addEventListener('click', () => setZoom(1));
stage.addEventListener('scroll', markCurrent, { passive: true });
stage.addEventListener('pointerdown', (e) => { if (!e.target.closest('.item')) select(null); });
stage.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); setZoom(zoom * Math.exp(-e.deltaY / 300)); }, { passive: false });
new ResizeObserver(() => { if (state.doc && !$('editor').hidden) { layout(); markCurrent(); } }).observe(stage);

addEventListener('keydown', (e) => {
  if ($('editor').hidden || document.querySelector('dialog[open]')) return;
  const key = e.key.toLowerCase(), typing = e.target === $('text');
  if ((e.ctrlKey || e.metaKey) && !typing && (key === 'z' || key === 'y')) { e.preventDefault(); if (key === 'y' || e.shiftKey) redo(); else undo(); return; }
  if (e.key === 'Escape') { setTool(null); select(null); return; }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  const tool = { s: 'sig', d: 'date', t: 'text' }[key];
  if (tool) { e.preventDefault(); setTool(tool); }
});
