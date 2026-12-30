// Bundles src/ into one self-contained HTML file.
import { build } from 'esbuild';
import { illustrations } from './src/illustrations.js';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url));
const lib = (path) => read(`./node_modules/${path}`);
const bundle = async (entry) => (await build({ entryPoints: [entry], bundle: true, minify: true, format: 'iife', target: ['es2021', 'safari15'], write: false, legalComments: 'none', charset: 'ascii', external: ['module'], logOverride: { 'empty-import-meta': 'silent' } })).outputFiles[0].text;

const app = (await bundle('src/main.js')).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const embed = (id, data) => `<script type="text/plain" id="${id}">${gzipSync(data, { level: 9 }).toString('base64')}</script>`;
const fontDir = 'pdfjs-dist/standard_fonts';
const data = [embed('r-pdfworker', await bundle('node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs')),
  ...readdirSync(new URL(`./node_modules/${fontDir}`, import.meta.url)).filter((f) => /\.(pfb|ttf)$/.test(f)).map((f) => embed(`r-font-${f.replace(/\W/g, '-')}`, lib(`${fontDir}/${f}`)))].join('\n');

const ranges = { latin: 'U+0000-00FF,U+2000-206F,U+20AC,U+2122', 'latin-ext': 'U+0100-02FF,U+1E00-1EFF', cyrillic: 'U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116' };
const fonts = Object.entries(ranges).map(([set, range]) => `@font-face{font-family:"Geist Variable";font-weight:100 900;src:url(data:font/woff2;base64,${lib(`@fontsource-variable/geist/files/geist-${set}-wght-normal.woff2`).toString('base64')}) format("woff2");unicode-range:${range}}`).join('');
const css = read('./src/style.css').toString().replace('/*FONTS*/', () => fonts).replace(/\/\*.*?\*\//g, '').replace(/\n/g, '');

const logo = (name) => `<div class="logo">${read(`./assets/${name}.svg`)}</div>`;
function page(slots) {
  let html = read('./src/index.html').toString();
  const all = { '/*CSS*/': css, '/*ICON*/': read('./assets/icon.svg').toString('base64'), '<!--LOGO-->': logo('logo'), '<!--LOGO-LIGHT-->': logo('logo-light'), '<!--DATA-->': data, '<!--JS-->': `<script>${app}</script>`, ...slots };
  for (const [slot, value] of Object.entries(all)) { if (!html.includes(slot)) throw new Error(`Missing slot ${slot}`); html = html.replaceAll(slot, () => value); }
  return html.replace(/<!--ART:(\w+)-->/g, (_, name) => { if (!illustrations[name]) throw new Error(`Missing illustration ${name}`); return illustrations[name]; });
}

// This policy makes the browser block every connection to the outside.
const hash = createHash('sha256').update(app).digest('base64');
const csp = `default-src 'none'; script-src 'sha256-${hash}' 'wasm-unsafe-eval'; worker-src blob: 'self'; child-src blob:; style-src 'unsafe-inline'; img-src blob: data: 'self'; manifest-src 'self'; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'`;
const appHead = [
  '<meta name="application-name" content="St. Sign">', '<meta name="apple-mobile-web-app-title" content="St. Sign">',
  '<meta name="apple-mobile-web-app-capable" content="yes">', '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="theme-color" content="#0a5f41">', '<link rel="apple-touch-icon" href="icon-180.png">'].join('\n');
mkdirSync(new URL('./docs', import.meta.url), { recursive: true });
const html = page({ '<!--CSP-->': `<meta http-equiv="Content-Security-Policy" content="${csp}">`, '<!--SEARCH-->': '', '<!--NETWORK-->': 'In addition, a security policy built into the page blocks connections to other servers. Your browser keeps a copy of the app itself so that St.&nbsp;Sign also works offline, but never your documents or your signature.', '<!--APP-->': appHead, '<!--INSTALL-->': '<p>You can also keep St.&nbsp;Sign on your phone like an app. On an iPhone, open the website in Safari, tap Share and choose “Add to Home Screen”.</p>' });
writeFileSync(new URL('./docs/index.html', import.meta.url), html);
// The service worker keeps a copy of the app for offline use. Its version changes with the content.
const files = ['./', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
const version = createHash('sha256').update(html).update(read('./docs/manifest.webmanifest')).digest('hex').slice(0, 12);
writeFileSync(new URL('./docs/sw.js', import.meta.url), read('./src/sw.js').toString().replace("'/*VERSION*/'", `'st-sign-${version}'`).replace("['/*FILES*/']", JSON.stringify(files)));
console.log(`docs/index.html ${(html.length / 1048576).toFixed(2)} MB`);

// Optional second build for hosts that set their own content policy.
if (process.argv[2]) writeFileSync(process.argv[2], page({ '<!--CSP-->': '', '<!--NETWORK-->': 'Nothing is ever uploaded.', '<!--APP-->': '', '<!--INSTALL-->': '', '<!--SEARCH-->': '<meta name="claude:search" content="St. Sign is a tool for signing PDFs in the browser. You pick a document and a photo of your signature, click where it goes, add a date or text and download the PDF. Street sign green beside a sheet of white paper, then an editor with a side panel. Also: PDF signer, e-sign tool.">' }));
