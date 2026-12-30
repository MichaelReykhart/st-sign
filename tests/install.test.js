// The website as a home screen app: icons, offline start, and nothing private in the stored copy.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const types = { html: 'text/html; charset=utf-8', js: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json' };
let server, browser, url, served = [];
before(async () => {
  server = createServer(async (req, res) => {
    const path = req.url.split('?')[0].replace(/^\/st-sign\//, '') || 'index.html';
    served.push(path);
    try { const body = await readFile(new URL(`../docs/${path}`, import.meta.url)); res.writeHead(200, { 'content-type': types[path.split('.').pop()] }).end(body); } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}/st-sign/`;
  browser = await chromium.launch();
});
after(async () => { await browser.close(); server.closeAllConnections(); server.close(); });

async function sign(page) {
  await page.click('#sample');
  await page.waitForSelector('.page');
  await page.locator('.page').click({ position: { x: 200, y: 200 } });
  await page.waitForSelector('.item');
  await page.click('#save');
  await page.waitForSelector('#outDlg[open]');
}

test('installable, starts offline and stores only the app', async () => {
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 } }), page = await context.newPage(), problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto(url);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const cdp = await context.newCDPSession(page), manifest = await cdp.send('Page.getAppManifest');
  assert.deepEqual(manifest.errors, []);
  assert.equal(JSON.parse(manifest.data).name, 'St. Sign');
  const errors = (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.filter((e) => e.errorId !== 'in-incognito');
  assert.deepEqual(errors, []);
  assert.equal(await page.locator('link[rel=apple-touch-icon]').evaluate((l) => l.href), `${url}icon-180.png`);

  await context.setOffline(true);
  served = [];
  await page.goto(`${url}#start`);
  await page.reload();
  await sign(page);
  assert.equal(await page.locator('#outTitle').textContent(), 'Your signed PDF is ready');
  assert.deepEqual(served, []);
  const stored = await page.evaluate(async () => { const out = []; for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) out.push(new URL(r.url).pathname.replace('/st-sign/', '')); return out.sort(); });
  assert.deepEqual(stored, ['', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest']);
  assert.deepEqual(problems, []);
});

test('as an app on a phone, saving goes through the share sheet', async () => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })).newPage();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true });
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => { window.shared = [files[0].name, files[0].type, files[0].size > 1000]; };
  });
  await page.goto(url);
  await sign(page);
  assert.equal(await page.locator('#share').textContent(), 'Save or share');
  await page.click('#share');
  assert.deepEqual(await page.evaluate(() => window.shared), ['Sample agreement_signed.pdf', 'application/pdf', true]);
});
