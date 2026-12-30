// Drives the built page in a real browser, offline, and inspects the PDFs it produces.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PDFDocument, PDFName } from 'pdf-lib';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), F = (f) => at(`./fixtures/${f}`), url = new URL('../docs/index.html', import.meta.url).href;
let browser; before(async () => { browser = await chromium.launch(); }); after(() => browser.close());

async function open(options = {}, script) {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 }, locale: 'de-DE', offline: true, acceptDownloads: true, ...options })).newPage();
  page.problems = []; page.on('pageerror', (e) => page.problems.push(e.message)); page.on('console', (m) => m.type() === 'error' && page.problems.push(m.text()));
  page.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) page.problems.push(`request to ${r.url()}`); });
  if (script) await page.addInitScript(script[0], script[1]);
  page.setDefaultTimeout(12000); await page.goto(url); return page;
}
async function load(page, doc, sig = 'sig_normal.jpg') {
  await page.setInputFiles('#fileSig', F(sig)); await page.waitForSelector('#sheet.sig');
  await page.setInputFiles('#fileDoc', [doc].flat().map(F)); await page.waitForSelector('.page');
  if (await page.locator('[value=pdf]').isEnabled()) await page.check('[value=pdf]');
}
/** Click a point given in PDF points from the top left of page n. */
async function click(page, x, y, n = 0) {
  const node = page.locator('.page').nth(n), scale = await node.evaluate((e, y) => { const [w] = e.style.aspectRatio.split('/').map(Number), k = e.clientWidth / w, stage = document.getElementById('stage'); stage.scrollTop = e.offsetTop + y * k - stage.clientHeight / 2; return k; }, y);
  const b = await node.boundingBox(); await page.mouse.click(b.x + x * scale, b.y + y * scale);
}
const boxes = (page) => page.evaluate(() => [...document.querySelectorAll('.item:not(.ghost)')].map((n) => { const p = n.closest('.page'), [W, H] = p.style.aspectRatio.split('/').map(Number), f = (k) => parseFloat(n.style[k]) / 100; return { page: Number(p.dataset.i), text: n.textContent, x: f('left') * W, y: f('top') * H, w: f('width') * W, h: f('height') * H }; }));
async function save(page) {
  const wait = page.waitForEvent('download'); await page.click('#save'); const d = await wait; await page.waitForSelector('#outDlg[open]');
  const bytes = readFileSync(await d.path()), result = { name: d.suggestedFilename(), bytes, title: await page.locator('#outTitle').textContent(), text: await page.locator('#outText').textContent(), file: await page.locator('#outFile').textContent() };
  await page.click('#outDlg [data-close]'); return result;
}
const clean = (page) => assert.deepEqual(page.problems, []);

describe('app', { concurrency: 3 }, () => {
test('sign and date a contract', async () => {
  const p = await open(); await load(p, 'contract.pdf');
  await click(p, 433, 592, 1); await p.click('[data-tool=date]'); await click(p, 433, 512, 1);
  const [s, d] = await boxes(p);
  assert.ok(Math.abs(s.x + s.w / 2 - 433) < 1 && s.y + s.h > 590 && s.y + s.h < 596, 'the signature stands on the line, centred');
  assert.match(d.text, /^\d\d\.\d\d\.\d{4}$/); assert.equal(d.page, 1);
  const out = await save(p);
  assert.equal(out.name, 'contract_signed.pdf'); assert.equal(out.title, 'Your signed PDF is ready'); assert.doesNotMatch(out.text, /image/);
  assert.equal((await PDFDocument.load(out.bytes)).getPageCount(), 2); clean(p);
});

for (const [file, images, n = 0] of [['rotated.pdf', false], ['form.pdf', false], ['table.pdf', false], ['cyrillic.pdf', false], ['broken-state.pdf', true, 1], ['locked.pdf', false], ['photo.jpg', false]]) {
  test(`signed copy matches the preview: ${file}`, async () => {
    const p = await open(); await load(p, file); await click(p, 330, 180, n);
    await p.click('[data-tool=text]'); await click(p, 200, 250, n); await p.fill('#text', 'Köln, ok'); await p.keyboard.press('Enter');
    const out = await save(p); assert.equal(out.title, 'Your signed PDF is ready', out.text); assert.equal(/image/.test(out.text), images, out.text); clean(p);
  });
}

test('several photos become several pages', async () => { const p = await open(); await load(p, ['photo.jpg', 'sig_grid.jpg']); assert.equal(await p.locator('.page').count(), 2); await click(p, 300, 300, 1); assert.equal((await PDFDocument.load((await save(p)).bytes)).getPageCount(), 2); });

test('password protected PDF', async () => {
  const p = await open(); await p.setInputFiles('#fileSig', F('sig_normal.jpg')); await p.waitForSelector('#sheet.sig'); await p.setInputFiles('#fileDoc', F('password.pdf'));
  await p.waitForSelector('#pwDlg[open]'); await p.fill('#pw', 'wrong'); await p.keyboard.press('Enter'); await p.waitForSelector('#pwNote:not([hidden])');
  await p.fill('#pw', 'geheim'); await p.keyboard.press('Enter'); await p.waitForSelector('.page'); await click(p, 300, 400); assert.equal((await save(p)).title, 'Your signed PDF is ready'); clean(p);
});

test('letters outside the Western alphabet are written', async () => {
  const p = await open(); await load(p, 'cyrillic.pdf'); await p.click('[data-tool=text]'); await click(p, 300, 150); await p.fill('#text', 'Москва'); await p.keyboard.press('Enter');
  const out = await save(p); assert.equal(out.title, 'Your signed PDF is ready'); assert.doesNotMatch(out.text, /image/); clean(p);
});

test('signature is cut out of difficult photos', async () => {
  const p = await open();
  for (const [n, want] of Object.entries({ normal: 2.77, shadow: 2.77, grid: 2.77, line: 2.77, table: 2.77, specks: 2.77, thin: 2.8 })) {
    await p.setInputFiles('#fileSig', F(`sig_${n}.jpg`)); await p.waitForFunction(() => document.getElementById('sheet').classList.contains('sig'));
    await p.waitForTimeout(600); const r = await p.evaluate(() => { const v = document.getElementById('sigView'); return (v.width - 24) / (v.height - 24); }); assert.ok(Math.abs(r / want - 1) < 0.05, `${n}: ${r}`);
  }
  await p.setInputFiles('#fileSig', F('sig_blank.jpg')); await p.waitForSelector('#sigDlg[open]'); assert.match(await p.locator('#sigNote').textContent(), /No signature found/); clean(p);
});

test('move, resize, undo, delete, keyboard', async () => {
  const p = await open(); await load(p, 'contract.pdf'); await click(p, 300, 300);
  const [a] = await boxes(p), b = await p.locator('.item').boundingBox(), drag = async (x, y, dx, dy) => { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps: 4 }); await p.mouse.up(); };
  await drag(b.x + 30, b.y + 20, 80, -40); const [m] = await boxes(p); assert.ok(m.x > a.x + 40 && m.y < a.y - 20);
  const s = await p.locator('.item .se').boundingBox(); await drag(s.x + 5, s.y + 5, 60, 20); const [r] = await boxes(p); assert.ok(r.w > m.w + 15 && Math.abs(r.w / r.h - m.w / m.h) < 0.01 && Math.abs(r.x - m.x) < 0.1);
  await p.keyboard.press('ArrowLeft'); assert.ok((await boxes(p))[0].x < r.x);
  await p.keyboard.press('Delete'); assert.equal((await boxes(p)).length, 0); assert.ok(await p.locator('#save').isDisabled());
  for (let i = 0; i < 4; i++) await p.click('#undo'); assert.ok(Math.abs((await boxes(p))[0].x - a.x) < 0.1);
  await p.click('#undo'); assert.equal((await boxes(p)).length, 0); await p.click('#redo'); assert.equal((await boxes(p)).length, 1); clean(p);
});

test('protected scan: only page images, the signature cannot be lifted out', async () => {
  const p = await open(); await load(p, 'contract.pdf'); await click(p, 300, 300); assert.match((await save(p)).bytes.toString('latin1'), /\/SMask/);
  await p.check('[value=scan]'); const out = await save(p), doc = await PDFDocument.load(out.bytes);
  assert.match(out.file, /2 pages.*protected scan/); assert.equal(doc.getPageCount(), 2); assert.doesNotMatch(out.bytes.toString('latin1'), /\/SMask/);
  for (const page of doc.getPages()) { const res = page.node.Resources(); assert.equal(res.lookup(PDFName.of('XObject')).keys().length, 1); assert.equal(res.lookup(PDFName.of('Font'))?.keys().length || 0, 0); }
  clean(p);
});

test('zoom, thumbnails, shortcuts and the size slider', async () => {
  const p = await open({ viewport: { width: 1400, height: 900 } }); await load(p, 'contract.pdf'); const width = () => p.locator('.page').first().evaluate((e) => e.clientWidth), w = await width();
  await p.click('#zoomIn'); assert.ok(await width() > w * 1.2); await click(p, 300, 300); const [a] = await boxes(p); assert.ok(Math.abs(a.x + a.w / 2 - 300) < 1, 'placing works while zoomed'); await p.click('#zoomFit'); assert.equal(await width(), w);
  await p.locator('#rail button').nth(1).click(); await p.waitForSelector('#rail button:nth-child(2)[aria-current]');
  await p.keyboard.press('Escape'); await p.keyboard.press('t'); assert.equal(await p.locator('[data-tool=text]').getAttribute('aria-pressed'), 'true');
  await click(p, 200, 500, 1); await p.fill('#text', 'std'); assert.equal((await boxes(p))[1].text, 'std');
  await p.locator('#size').fill('22'); assert.ok(Math.abs((await boxes(p))[1].h - 26.4) < 0.1);
  await p.locator('.item.on .bar button').first().click(); assert.equal((await boxes(p)).length, 3); clean(p);
});

test('protected scan is the default and carries no hidden data', async () => {
  const p = await open(); await p.setInputFiles('#fileSig', F('sig_normal.jpg')); await p.waitForSelector('#sheet.sig'); await p.setInputFiles('#fileDoc', F('contract.pdf')); await p.waitForSelector('.page');
  assert.ok(await p.locator('[value=scan]').isChecked()); await click(p, 300, 300); const doc = await PDFDocument.load((await save(p)).bytes, { updateMetadata: false });
  for (const v of [doc.getAuthor(), doc.getTitle(), doc.getCreator()]) assert.equal(v, undefined); clean(p);
});

test('about page opens, has an address and leads back', async () => {
  const p = await open(); await p.click('a[href="#about"]'); await p.waitForSelector('#about:not([hidden])'); assert.ok(await p.locator('#start').isHidden());
  await p.reload(); assert.ok(await p.locator('#about').isVisible()); await p.locator('#about a.primary').click(); await p.waitForSelector('#start:not([hidden])');
  await p.setViewportSize({ width: 360, height: 740 }); for (const h of ['#about', '#start']) { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForSelector(`${h}:not([hidden])`); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 360, h); } clean(p);
});

test('closing clears everything, nothing is stored', async () => {
  const p = await open(); await load(p, 'contract.pdf'); await p.click('#reset'); await p.waitForSelector('#start:not([hidden])');
  assert.equal(await p.locator('.page').count(), 0); assert.equal(await p.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length), 0); clean(p);
});

test('files that cannot be used are explained', async () => {
  const p = await open(), says = (re) => p.waitForFunction((s) => new RegExp(s).test(document.getElementById('toast').textContent), re.source);
  await p.setInputFiles('#fileDoc', { name: 'a.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK') }); await says(/as a PDF first/);
  await p.setInputFiles('#fileDoc', { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 no') }); await says(/damaged/);
  await p.setInputFiles('#fileSig', { name: 'a.heic', mimeType: 'image/heic', buffer: Buffer.from('x') }); await says(/HEIC/); clean(p);
});

test('the browser blocks connections, even online', async () => {
  const p = await (await browser.newContext()).newPage(); await p.goto(url);
  assert.equal(await p.evaluate(() => fetch('https://example.com').then(() => 'open', () => 'blocked')), 'blocked');
  assert.equal(await p.evaluate(() => new Promise((r) => { document.addEventListener('securitypolicyviolation', (e) => r(e.effectiveDirective)); new Image().src = 'https://example.com/x.png'; setTimeout(() => r('open'), 1500); })), 'img-src');
});

// A browser that draws edges a little differently every time, or `max` pixels off
const shaky = (max) => {
  const P = CanvasRenderingContext2D.prototype, m = new WeakMap(); let n = 0; const off = (c) => { if (!m.has(c)) m.set(c, ((n++ % 3) - 1) * max); return m.get(c); };
  for (const f of ['fillText', 'fill']) { const o = P[f]; P[f] = function (...a) { this.save(); const t = this.getTransform(), d = off(this); this.setTransform(t.a, t.b, t.c, t.d, t.e + d, t.f + d); const r = o.apply(this, a); this.restore(); return r; }; }
};
test('uneven edge drawing raises no false alarm', async () => { for (const s of ['sig_loops.png', 'sig_transparent.png']) { const p = await open({}, [shaky, 0.6]); await load(p, 'cyrillic.pdf', s); await click(p, 200, 150); const out = await save(p); assert.equal(out.title, 'Your signed PDF is ready', out.text); } });
test('a real difference is reported and can be saved anyway', async () => {
  const p = await open({}, [shaky, 25]); await load(p, 'cyrillic.pdf'); await click(p, 200, 150); await p.click('#save'); await p.waitForSelector('#outDlg[open]');
  assert.equal(await p.locator('#link').textContent(), 'Save anyway'); const [d] = await Promise.all([p.waitForEvent('download'), p.click('#link')]); assert.equal(readFileSync(await d.path()).subarray(0, 5).toString(), '%PDF-');
});

test('phone: no sideways scrolling, tap to place', async () => {
  const p = await open({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }); await p.click('#sample'); await p.waitForSelector('.page');
  assert.match(await p.locator('#hint').textContent(), /^Tap/); const b = await p.locator('.page').boundingBox(); await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 3); await p.waitForSelector('.item');
  assert.equal((await boxes(p)).length, 1); for (const q of ['html', 'aside', '#editor > header']) assert.ok(await p.locator(q).evaluate((e) => e.scrollWidth <= 360), q); clean(p);
});
});
