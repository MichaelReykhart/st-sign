/** All state lives here and nowhere else. Nothing is written to disk or browser storage. */
export const state = {
  doc: null, // { kind, name, bytes, pdf, pages, signed, locked }
  photo: null, // { src, crop }
  signature: null, // { canvas, url, png, aspect }
  items: [], // placed signatures and texts, in points from the top left of their page
  selected: null, // id of the selected item
  tool: null, // 'sig', 'date', 'text' or null
  saving: false,
};

export const $ = (id) => document.getElementById(id);
export const show = (node, on) => { node.hidden = !on; };
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

const bus = new EventTarget();
/** Events: 'document', 'signature', 'items'. */
export const on = (name, fn) => bus.addEventListener(name, fn);
export const emit = (name) => bus.dispatchEvent(new Event(name));

/** An error whose message is written for the person using the app. */
export class Friendly extends Error {}
let timer;
export function toast(message) {
  $('toast').textContent = message;
  show($('toast'), true);
  clearTimeout(timer);
  timer = setTimeout(() => show($('toast'), false), 8000);
}
export function report(error, fallback) {
  toast(error instanceof Friendly ? error.message : fallback);
  if (!(error instanceof Friendly)) console.error(error);
}
