// Keeps a copy of the app, and nothing else, so that it starts without internet.
const CACHE = 'st-sign-29be4ef653c9';
const FILES = ["./","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png"];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('st-sign-') && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

// Answer from the copy. A new version is fetched in the background and used at the next start.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const own = event.request.mode === 'navigate' && new URL(event.request.url).pathname.replace(/index\.html$/, '') === new URL('./', self.location).pathname;
    return (await cache.match(own ? './' : event.request)) || fetch(event.request);
  })());
});
