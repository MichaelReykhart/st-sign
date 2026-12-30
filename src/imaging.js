// Pure image processing without the DOM. Everything works on plain arrays,
// so it can be tested without a browser.

/** RGBA to brightness. The darkest channel counts too, so blue ink stays strong. */
export function toGray(rgba, w, h) {
  const out = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
    out[i] = (lum + min) * 0.5;
  }
  return out;
}

/**
 * Estimate the brightness of the paper: a coarse maximum, smoothed and scaled
 * back up. This cancels shadows and uneven light in a photo.
 */
export function estimateBackground(gray, w, h, radiusFrac = 0.06) {
  const cell = Math.max(4, Math.round(Math.max(w, h) / 160));
  const cw = Math.ceil(w / cell), ch = Math.ceil(h / cell);
  let grid = new Float32Array(cw * ch);
  const hist = new Uint32Array(256);
  for (let cy = 0; cy < ch; cy++) {
    for (let cx = 0; cx < cw; cx++) {
      hist.fill(0);
      let n = 0;
      const y1 = Math.min(h, (cy + 1) * cell), x1 = Math.min(w, (cx + 1) * cell);
      for (let y = cy * cell; y < y1; y++) for (let x = cx * cell; x < x1; x++) { hist[gray[y * w + x]]++; n++; }
      let need = Math.max(1, Math.floor(n * 0.15)), v = 255;
      for (; v > 0; v--) { need -= hist[v]; if (need <= 0) break; }
      grid[cy * cw + cx] = v;
    }
  }
  const r = Math.max(1, Math.round((Math.max(w, h) * radiusFrac) / cell));
  const pass = (src, fn) => {
    const tmp = new Float32Array(cw * ch), out = new Float32Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) tmp[y * cw + x] = fn(src, x, y, 1, 0, cw, x);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) out[y * cw + x] = fn(tmp, x, y, 0, 1, ch, y);
    return out;
  };
  const maxF = (a, x, y, dx, dy, n, pos) => {
    let m = 0;
    for (let k = Math.max(0, pos - r); k <= Math.min(n - 1, pos + r); k++) {
      const v = dx ? a[y * cw + k] : a[k * cw + x];
      if (v > m) m = v;
    }
    return m;
  };
  const minF = (a, x, y, dx, dy, n, pos) => {
    let m = 1e9;
    for (let k = Math.max(0, pos - r); k <= Math.min(n - 1, pos + r); k++) {
      const v = dx ? a[y * cw + k] : a[k * cw + x];
      if (v < m) m = v;
    }
    return m;
  };
  const avgF = (a, x, y, dx, dy, n, pos) => {
    let s = 0, c = 0;
    for (let k = Math.max(0, pos - 1); k <= Math.min(n - 1, pos + 1); k++) { s += dx ? a[y * cw + k] : a[k * cw + x]; c++; }
    return s / c;
  };
  // Closing (maximum, then minimum) fills in the writing without widening shadow edges.
  grid = pass(grid, maxF);
  grid = pass(grid, minF);
  grid = pass(grid, avgF);
  const bg = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(ch - 1, Math.max(0, (y + 0.5) / cell - 0.5)), y0 = Math.floor(fy), y1 = Math.min(ch - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(cw - 1, Math.max(0, (x + 0.5) / cell - 0.5)), x0 = Math.floor(fx), x1 = Math.min(cw - 1, x0 + 1), tx = fx - x0;
      const a = grid[y0 * cw + x0] * (1 - tx) + grid[y0 * cw + x1] * tx;
      const b = grid[y1 * cw + x0] * (1 - tx) + grid[y1 * cw + x1] * tx;
      bg[y * w + x] = a * (1 - ty) + b * ty;
    }
  }
  return bg;
}

/** Otsu threshold of a histogram (index = darkness 0..255). */
export function otsu(hist) {
  let total = 0, sum = 0;
  for (let i = 0; i < hist.length; i++) { total += hist[i]; sum += i * hist[i]; }
  let wB = 0, sB = 0, best = 0, thr = 0;
  for (let i = 0; i < hist.length; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sB += i * hist[i];
    const d = sB / wB - (sum - sB) / wF, v = wB * wF * d * d;
    if (v > best) { best = v; thr = i; }
  }
  return thr;
}

/** Connected areas of a mask, including diagonal neighbours. */
export function components(mask, w, h) {
  const label = new Int32Array(w * h), list = [null], stack = new Int32Array(w * h);
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    const id = list.length;
    const c = { id, area: 0, x0: w, y0: h, x1: 0, y1: 0, seeds: 0 };
    let sp = 0;
    stack[sp++] = s; label[s] = id;
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p - x) / w;
      c.area++;
      if (mask[p] === 2) c.seeds++;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const q = ny * w + nx;
          if (mask[q] && !label[q]) { label[q] = id; stack[sp++] = q; }
        }
      }
    }
    list.push(c);
  }
  return { label, list };
}

/**
 * Remove long straight strokes (a signing line, squared or ruled paper) from the mask.
 * Ink that crosses the line stays: only spots with no ink above and below are cleared.
 */
function removeRules(mask, w, h, horizontal) {
  const at = horizontal ? (u, v) => v * w + u : (u, v) => u * w + v;
  const U = horizontal ? w : h, V = horizontal ? h : w;
  const segs = [], minRun = Math.max(18, U * 0.03);
  for (let v = 0; v < V; v++) {
    let start = -1, gap = 0;
    for (let u = 0; u <= U; u++) {
      if (u < U && mask[at(u, v)]) { if (start < 0) start = u; gap = 0; } else if (start >= 0 && (++gap > 2 || u === U)) {
        const end = u - gap;
        if (end - start + 1 >= minRun) segs.push({ a: start, b: end, v });
        start = -1; gap = 0;
      }
    }
  }
  const groups = chainRuns(segs, Math.max(12, U * 0.05), 2);
  let removed = 0;
  for (const g of groups) {
    const len = g.b - g.a;
    if (len < U * 0.55) continue;
    // A paper line has almost no gaps. Loops of equal height in a signature do.
    const col = new Uint8Array(len + 1);
    for (const q of g.segs) col.fill(1, q.a - g.a, q.b - g.a + 1);
    if (col.reduce((t, v) => t + v, 0) < 0.85 * (len + 1)) continue;
    // Thickness: average number of rows per column
    const cover = g.segs.reduce((s, q) => s + q.b - q.a + 1, 0);
    const thick = cover / Math.max(1, len);
    if (thick > Math.max(9, V * 0.03)) continue;
    const t = Math.ceil(thick) + 1;
    // Dense loops can look like a line. A paper line crosses the whole image or extends
    // beyond the signature, where its columns hold no other ink.
    if (len < U * 0.9) {
      const lo = new Int32Array(len + 1).fill(V), hi = new Int32Array(len + 1).fill(-1);
      for (const q of g.segs) for (let u = q.a; u <= q.b; u++) { const i = u - g.a; if (q.v < lo[i]) lo[i] = q.v; if (q.v > hi[i]) hi[i] = q.v; }
      let alone = 0;
      for (let i = 0; i <= len; i++) {
        if (hi[i] < 0) continue;
        let free = true;
        for (let v = 0; v < V && free; v++) if ((v < lo[i] - t || v > hi[i] + t) && mask[at(g.a + i, v)] === 2) free = false;
        if (free) alone++;
      }
      if (alone < 0.06 * len) continue;
    }
    const kill = [];
    for (const q of g.segs) {
      for (let u = q.a; u <= q.b; u++) {
        let up = 0, dn = 0;
        while (up <= t && q.v - up >= 0 && mask[at(u, q.v - up)]) up++;
        while (dn <= t && q.v + dn < V && mask[at(u, q.v + dn)]) dn++;
        if (up + dn - 1 <= t) for (let k = -up + 1; k < dn; k++) kill.push(at(u, q.v + k));
      }
    }
    for (const p of kill) if (mask[p]) { mask[p] = 0; removed++; }
  }
  return removed;
}

/** Chain horizontal runs in neighbouring rows into lines. */
function chainRuns(segs, gapX, dv) {
  const groups = [];
  let active = [];
  for (const s of segs) {
    active = active.filter((r) => s.v - r.v <= dv);
    const hits = new Set();
    for (const r of active) {
      if (s.a <= r.b + gapX && s.b >= r.a - gapX) { let g = r.g; while (g.into) g = g.into; hits.add(g); }
    }
    let g;
    if (!hits.size) { g = { segs: [], a: s.a, b: s.b }; groups.push(g); } else {
      [g] = hits;
      for (const o of hits) if (o !== g) { o.into = g; g.segs.push(...o.segs); g.a = Math.min(g.a, o.a); g.b = Math.max(g.b, o.b); }
    }
    g.segs.push(s); g.a = Math.min(g.a, s.a); g.b = Math.max(g.b, s.b);
    active.push({ a: s.a, b: s.b, v: s.v, g });
  }
  return groups.filter((x) => !x.into);
}

/**
 * Cut the signature out of a photo.
 * Returns its bounding box, an opacity (0..255) per pixel and the typical ink colour.
 */
export function extractSignature(rgba, w, h, { sensitivity = 0, removeLines = true } = {}) {
  const gray = toGray(rgba, w, h);
  const bg = estimateBackground(gray, w, h, 0.09);
  const dark = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0; i < dark.length; i++) {
    const b = Math.max(40, bg[i]);
    const d = gray[i] >= b ? 0 : ((b - gray[i]) * 255) / b;
    dark[i] = d;
    hist[dark[i]]++;
  }
  // Ignore paper grain, it would pull the threshold down.
  const h2 = hist.slice();
  for (let i = 0; i < 14; i++) h2[i] = 0;
  let count = 0;
  for (let i = 14; i < 256; i++) count += h2[i];
  if (count < 40) return null;
  let thr = Math.max(30, otsu(h2));
  // typical darkness of the ink: 80th percentile above the threshold
  let above = 0;
  for (let i = thr; i < 256; i++) above += hist[i];
  let need = above * 0.2, ink = 255;
  for (; ink > thr; ink--) { need -= hist[ink]; if (need <= 0) break; }
  if (ink < 38) return null;
  const f = Math.pow(1.6, -sensitivity); // slider -1..1: fewer or more faint strokes
  thr = Math.min(ink * 0.85, Math.max(ink * 0.42, thr * 0.8)) * f;
  thr = Math.max(16, Math.min(ink * 0.92, thr));
  const low = Math.max(12, thr * 0.62);

  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = dark[i] >= thr ? 2 : dark[i] >= low ? 1 : 0;
  if (removeLines) { removeRules(mask, w, h, true); removeRules(mask, w, h, false); }

  const { label, list } = components(mask, w, h);
  const L = Math.max(w, h), minArea = Math.max(6, (w * h) / 160000);
  let keep = [];
  for (let i = 1; i < list.length; i++) {
    const c = list[i], cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1;
    if (c.area < minArea || c.seeds < Math.max(2, c.area * 0.04)) continue;
    const touches = (c.x0 <= 1) + (c.y0 <= 1) + (c.x1 >= w - 2) + (c.y1 >= h - 2);
    const fill = c.area / (cw * ch);
    // Paper edges, shadows and the table touch the border and are large or solid.
    if (touches && (fill > 0.45 || cw > w * 0.75 || ch > h * 0.75 || Math.min(cw, ch) < L * 0.02)) continue;
    if (fill > 0.75 && c.area > w * h * 0.02) continue;
    keep.push(c);
  }
  if (!keep.length) return null;

  // Dust and specks: clearly smaller than a dot made with the same pen.
  const big = keep.reduce((a, b) => (b.area > a.area ? b : a));
  let rim = 0;
  for (let y = big.y0; y <= big.y1; y++) for (let x = big.x0; x <= big.x1; x++) {
    const p = y * w + x;
    if (label[p] === big.id && (x === 0 || x === w - 1 || y === 0 || y === h - 1 || label[p - 1] !== big.id || label[p + 1] !== big.id || label[p - w] !== big.id || label[p + w] !== big.id)) rim++;
  }
  const pen = (2 * big.area) / Math.max(1, rim);
  keep = keep.filter((c) => c === big || c.area >= 0.4 * pen * pen);

  // Group strokes that belong together and drop distant marks.
  const near = L * 0.09, group = keep.map((_, i) => i);
  const find = (i) => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; };
  if (keep.length > 900) keep = keep.sort((a, b) => b.area - a.area).slice(0, 900);
  for (let i = 0; i < keep.length; i++) for (let j = i + 1; j < keep.length; j++) {
    const a = keep[i], b = keep[j];
    const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1), dy = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
    if (dx <= near && dy <= near * 0.7) group[find(i)] = find(j);
  }
  const sums = new Map();
  keep.forEach((c, i) => { const g = find(i); sums.set(g, (sums.get(g) || 0) + c.area); });
  const main = [...sums].sort((a, b) => b[1] - a[1])[0][0];
  const sel = new Uint8Array(list.length);
  let x0 = w, y0 = h, x1 = 0, y1 = 0, area = 0;
  keep.forEach((c, i) => {
    if (find(i) !== main) return;
    sel[c.id] = 1; area += c.area;
    x0 = Math.min(x0, c.x0); y0 = Math.min(y0, c.y0); x1 = Math.max(x1, c.x1); y1 = Math.max(y1, c.y1);
  });
  if (area < 40) return null;
  const pad = 2;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const sw = x1 - x0 + 1, sh = y1 - y0 + 1;
  const alpha = new Uint8Array(sw * sh);
  const base = low * 0.55, span = Math.max(20, ink * 0.88 - base);
  const cr = [], cg = [], cb = [];
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const p = (y + y0) * w + x + x0;
    let inside = sel[label[p]];
    if (!inside) { // one pixel of margin for soft edges
      for (const q of [p - 1, p + 1, p - w, p + w]) if (q >= 0 && q < label.length && sel[label[q]]) { inside = 1; break; }
      if (!inside) continue;
    }
    const a = Math.max(0, Math.min(1, (dark[p] - base) / span));
    alpha[y * sw + x] = Math.round(a * 255);
    if (dark[p] >= ink * 0.85) { const k = 255 / Math.max(40, bg[p]); cr.push(rgba[p * 4] * k); cg.push(rgba[p * 4 + 1] * k); cb.push(rgba[p * 4 + 2] * k); }
  }
  const med = (a) => (a.length ? a.sort((m, n) => m - n)[a.length >> 1] : 20);
  const color = [med(cr), med(cg), med(cb)].map((v) => Math.max(0, Math.min(255, Math.round(v * 0.9))));
  return { x: x0, y: y0, w: sw, h: sh, alpha, color, contrast: ink / 255, area };
}

/** Tilt of a photographed page in degrees (positive = clockwise). */
export function estimateSkew(gray, w, h) {
  const bg = estimateBackground(gray, w, h, 0.03);
  const xs = [], ys = [];
  const mx = w * 0.06, my = h * 0.05, step = Math.max(1, Math.round((w * h) / 1.5e6));
  for (let y = Math.round(my); y < h - my; y++) for (let x = Math.round(mx) + (y % step); x < w - mx; x += step) {
    const i = y * w + x;
    if (bg[i] - gray[i] > bg[i] * 0.28) { xs.push(x - w / 2); ys.push(y); }
  }
  if (xs.length < 400) return 0;
  const every = Math.max(1, Math.floor(xs.length / 60000));
  const pad = Math.ceil(w * 0.12), bins = new Float64Array(h + 2 * pad);
  const score = (deg) => {
    const t = Math.tan((deg * Math.PI) / 180);
    bins.fill(0);
    for (let i = 0; i < xs.length; i += every) { const b = Math.round(ys[i] - xs[i] * t) + pad; if (b >= 0 && b < bins.length) bins[b]++; }
    let s = 0;
    for (let i = 1; i < bins.length; i++) { const d = bins[i] - bins[i - 1]; s += d * d; }
    return s;
  };
  const zero = score(0);
  let best = 0, bs = zero;
  for (let a = -8; a <= 8; a += 0.5) { const s = score(a); if (s > bs) { bs = s; best = a; } }
  for (let a = best - 0.5; a <= best + 0.5; a += 0.1) { const s = score(a); if (s > bs) { bs = s; best = a; } }
  if (bs < zero * 1.12) return 0;
  return Math.round(best * 10) / 10;
}
