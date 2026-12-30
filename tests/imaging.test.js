import test from 'node:test';
import assert from 'node:assert/strict';
import { extractSignature, estimateSkew } from '../src/imaging.js';

const sheet = (w, h, v = 240) => { const a = new Uint8ClampedArray(w * h * 4).fill(v); return { a, w, h, dot(x, y, r = 3) { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const p = (Math.round(y + j) * w + Math.round(x + i)) * 4; a[p] = a[p + 1] = a[p + 2] = 20; } } }; };

test('blank paper holds no signature', () => { const s = sheet(300, 200); assert.equal(extractSignature(s.a, 300, 200), null); });

test('loops of equal height are not mistaken for a paper line', () => {
  const s = sheet(1200, 400, 255);
  for (let i = 0; i < 160000; i++) { const t = i / 100; s.dot(160 + t * 0.45 + 110 * Math.cos(t / 18), 200 + 110 * Math.sin(t / 18) * (1 - t / 2200) - t * 0.03); }
  assert.equal(extractSignature(s.a, 1200, 400).area, extractSignature(s.a, 1200, 400, { removeLines: false }).area);
});

test('a signing line under the signature is removed', () => {
  const s = sheet(1200, 400, 250);
  for (let x = 20; x < 1180; x++) s.dot(x, 330, 1);
  for (let i = 0; i < 4000; i++) s.dot(400 + i / 10, 180 + 80 * Math.sin(i / 120));
  const r = extractSignature(s.a, 1200, 400);
  assert.ok(r.w < 430 && r.y + r.h < 300, `${r.w} x ${r.h}`);
});

test('tilt of a page is measured', () => {
  for (const deg of [0, 2, -3]) {
    const g = new Uint8Array(900 * 1200).fill(235), t = Math.tan((deg * Math.PI) / 180);
    for (let l = 0; l < 30; l++) for (let x = 100; x < 800; x++) if (x % 9 < 6) for (let k = 0; k < 7; k++) g[Math.round(150 + l * 30 + (x - 450) * t + k) * 900 + x] = 30;
    assert.ok(Math.abs(estimateSkew(g, 900, 1200) - deg) <= 0.3);
  }
});
