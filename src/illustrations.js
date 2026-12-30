// Draws the illustrations of the about page as SVG. Runs at build time only.
// Everything lies on planes in the same parallel projection: x runs up to the right,
// y runs down to the right, z is the height above the ground.

const SIGNATURES = [
  'M4 34C12 14 22 2 26 4c4 4-10 28-4 29 7 1 13-18 17-17 4 1-4 14 0 15 5 1 9-12 13-11 4 1-2 10 2 10 7 0 12-9 17-8 4 1 0 7 4 7 6 0 13-5 22-8',
  'M2 38C12 17 23-3 29-1c6 5-15 33-7 35 7 1 17-26 21-21 3 5-8 18-2 18 7-1 9-17 14-14 4 3-3 14 3 13 7-1 10-13 15-9 3 4 1 8 6 7 7-2 12-12 25-15',
  'M7 31C16 12 23 4 26 8c3 7-9 21-3 23 6 1 10-12 14-12 5 1-2 10 2 11 4 0 8-10 12-8 3 2-3 8 1 9 5 0 9-7 13-5 3 1 0 5 4 5 8 0 14-3 24-3M20 41c22-6 44-8 68-7',
];

function scene(ox, oy, scale = 1) {
  const f = (n) => Number(n.toFixed(2));
  const at = (x, y, z = 0) => [f(ox + scale * (120 * x + 96 * y)), f(oy + scale * (-38 * x + 58 * y - z))];
  /** Draw on a plane; units inside are sheet widths. */
  const plane = (x, y, z, content) => { const [px, py] = at(x, y, z); return `<g transform="matrix(${f(120 * scale)} ${f(-38 * scale)} ${f(96 * scale)} ${f(58 * scale)} ${px} ${py})">${content}</g>`; };
  const rect = (w, h, cls, r = 0.02) => `<rect class="${cls}" width="${w}" height="${h}" rx="${r}"/>`;
  const line = (x1, x2, y, cls = 'ln') => `<path class="${cls}" d="M${x1} ${y}H${x2}"/>`;
  const sign = (x, y, w, n = 0) => `<path class="sig" transform="translate(${x} ${y}) scale(${w / 100})" d="${SIGNATURES[n]}"/>`;
  const text = (rows, w) => rows.map(([y, share]) => line(0.13, 0.13 + (w - 0.26) * share, y)).join('');
  /** A sheet of paper with a few lines of text. */
  const sheet = (x, y, z, { w = 1, h = 1.28, rows = [[0.16, 0.5], [0.32, 1], [0.43, 1], [0.54, 0.7]], extra = '' } = {}) => plane(x, y, z, rect(w, h, 'paper') + text(rows, w) + extra);
  const box = (x, y, z, w, h, t, cls, r) => { let s = ''; for (let k = 0; k <= t; k++) s += plane(x, y, z + k, rect(w, h, k === t ? `${cls} top` : cls, r)); return s; };
  /** A phone or tablet lying flat. Its screen is at height z + t. */
  const device = (x, y, z, w, h, t = 7) => box(x, y, z, w, h, t, 'dev', 0.09) + plane(x + 0.05, y + 0.05, z + t, rect(w - 0.1, h - 0.1, 'screen', 0.05));
  const drop = (x, y, z1, z2, cls = 'up') => { const a = at(x, y, z1), b = at(x, y, z2); return `<path class="${cls}" d="M${a}L${b}"/>`; };
  return { at, plane, rect, line, sign, sheet, box, device, drop };
}
const svg = (w, h, label, body, cls = '') => `<svg viewBox="0 0 ${w} ${h}" class="${cls}" role="img" aria-label="${label}">${body}</svg>`;

/** Signature, document and device as three layers that belong together. */
function layers() {
  const s = scene(20, 300, 1.34), h = 1.44;
  const label = (x, y, z, words) => { const [px, py] = s.at(x, y, z); return `<path class="lead" d="M${px + 5} ${py}H418"/><text x="426" y="${py + 6}">${words}</text>`; };
  const guides = (corners, z1, z2) => corners.map(([x, y]) => s.drop(x, y, z1, z2)).join('');
  return svg(600, 430, 'Your signature above your document above your device, as three layers',
    s.device(0, 0, 0, 1.16, h, 9)
    + guides([[0.09, 0.08], [1.07, 0.08], [0.09, 1.34], [1.07, 1.34]], 10, 78)
    + s.sheet(0.09, 0.08, 80, { w: 0.98, h: 1.26, rows: [[0.15, 0.5], [0.29, 1], [0.39, 1], [0.49, 1], [0.59, 0.6]], extra: s.line(0.42, 0.88, 1.06, 'rule') })
    + guides([[0.46, 0.8], [0.99, 0.8], [0.46, 1.16], [0.99, 1.16]], 82, 146)
    + s.plane(0.46, 0.8, 148, s.rect(0.53, 0.36, 'lift') + s.sign(0.04, 0.08, 0.45))
    + label(0.99, 1.16, 148, 'Your signature') + label(1.07, 1.34, 80, 'Your document') + label(1.16, h, 6, 'Your device'), 'hero');
}

/** One of three documents, each with a signature written for it. */
function signed(n) {
  const s = scene(12, 78, 1.14);
  return svg(300, 190, `A document with its own handwritten signature, number ${n + 1}`,
    s.sheet(0, 0, 0, { rows: [[[0.16, 0.5], [0.32, 1], [0.43, 1], [0.54, 0.7]], [[0.16, 0.36], [0.32, 1], [0.43, 0.9], [0.54, 1]], [[0.16, 0.62], [0.32, 1], [0.43, 0.5], [0.59, 0.8]]][n], extra: s.line(0.22, 0.9, 1.12, 'rule') + s.sign(0.24, 0.8, 0.66, n) }));
}

function photograph() {
  const s = scene(12, 84, 1.14), c = 0.14;
  const corner = (x, y, dx, dy) => `<path class="find" d="M${x + dx * c} ${y}H${x}V${y + dy * c}"/>`;
  return svg(300, 190, 'A signature on paper inside a camera frame',
    s.plane(0, 0, 0, s.rect(1, 1.28, 'paper') + [0.2, 0.36, 0.52, 0.68, 0.84, 1, 1.16].map((y) => s.line(0.04, 0.96, y, 'ruled')).join('') + s.sign(0.17, 0.5, 0.66))
    + s.plane(0.08, 0.36, 0, corner(0, 0, 1, 1) + corner(0.84, 0, -1, 1) + corner(0, 0.56, 1, -1) + corner(0.84, 0.56, -1, -1)));
}
function tap() {
  const s = scene(12, 84, 1.08);
  return svg(300, 190, 'A phone showing the document, with a tap on the signing line',
    s.device(0, 0, 0, 1.06, 1.36)
    + s.plane(0.1, 0.12, 7, s.rect(0.86, 1.12, 'paper') + [[0.13, 0.5], [0.27, 0.7], [0.37, 0.7], [0.47, 0.4]].map(([y, x]) => s.line(0.1, 0.1 + x * 0.94, y)).join('')
      + '<circle class="ring" cx=".5" cy=".82" r=".27"/>' + s.line(0.2, 0.78, 0.94, 'rule') + s.sign(0.22, 0.68, 0.54)));
}
function send() {
  const s = scene(10, 80, 1.1), [x, y] = s.at(0.98, 0.1, 6);
  return svg(300, 190, 'The finished document with a check mark',
    s.plane(0.07, 0.05, -9, s.rect(1, 1.28, 'paper back')) + s.sheet(0, 0, 0, { extra: s.line(0.22, 0.9, 1.12, 'rule') + s.sign(0.24, 0.8, 0.66) })
    + `<circle class="badge" cx="${x + 6}" cy="${y}" r="17"/><path class="tick" d="M${x - 2} ${y}l6 6 11-12"/>`);
}

/** Files travel to a server and back. */
function cloud() {
  const s = scene(14, 128, 0.62), r = scene(148, 78, 0.62);
  const rack = [0, 26, 52].map((z) => r.box(0, 0, z, 1.1, 1.1, 20, 'srv', 0.05)).join('') + [0, 26, 52].map((z) => { const [x, y] = r.at(0.2, 1.1, z + 9); return `<circle class="led" cx="${x}" cy="${y}" r="2.2"/><circle class="led off" cx="${x + 9}" cy="${y - 2.8}" r="2.2"/>`; }).join('');
  return svg(300, 190, 'A document travelling from a device to a server and back',
    '<path class="way" d="M88 88C98 42 122 24 154 30"/><path class="way head" d="M145 24l10 6-8 8"/><path class="way" d="M196 154c-18 18-44 22-66 12"/><path class="way head" d="M139 175l-10-9 12-5"/>'
    + s.device(0, 0, 0, 1.06, 1.3, 6) + s.sheet(0.12, 0.13, 6, { w: 0.82, h: 1.04, rows: [[0.16, 0.5], [0.32, 1], [0.45, 1]], extra: s.sign(0.28, 0.62, 0.44) })
    + rack + r.sheet(0.16, 0.1, 74, { w: 0.78, h: 0.9, rows: [[0.16, 0.5], [0.32, 1]], extra: r.sign(0.24, 0.48, 0.44) }));
}
/** Everything happens on one device. */
function local() {
  const s = scene(26, 84, 1);
  return svg(300, 190, 'A document and signature staying on one device',
    s.device(0, 0, 0, 1.06, 1.32, 8) + s.sheet(0.11, 0.12, 8, { w: 0.84, h: 1.08, rows: [[0.14, 0.5], [0.28, 1], [0.38, 1], [0.48, 0.6]], extra: s.line(0.18, 0.74, 0.95, 'rule') + s.sign(0.2, 0.68, 0.54) }));
}

export const illustrations = { layers: layers(), signed1: signed(0), signed2: signed(1), signed3: signed(2), photograph: photograph(), tap: tap(), send: send(), cloud: cloud(), local: local() };
