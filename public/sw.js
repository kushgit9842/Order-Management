// Offline support: app shell is cached; API reads fall back to the last saved copy.
// Writes are never queued or cached. The API cache is wiped on sign-out so data never leaks between users.
const SHELL = 'shell-v5';
const DATA = 'data-v1';
const FILES = ['/', '/index.html', '/style.css', '/js/main.js', '/js/util.js', '/js/messages.js', '/manifest.webmanifest', '/icons/icon-192.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== SHELL && k !== DATA).map(k => caches.delete(k))))
      .then(() => self.clients.claim()));
});

self.addEventListener('message', event => {
  if (event.data === 'clear-api-cache') event.waitUntil(caches.delete(DATA));
});

const cacheable = url => /^\/api\/(summary|orders|services|clients)(\/|$|\?)/.test(url.pathname + url.search);

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    if (!cacheable(url)) return;
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) (await caches.open(DATA)).put(request, response.clone());
        return response;
      } catch {
        const cached = await caches.match(request, { cacheName: DATA });
        if (cached) return cached;
        return Response.json({ error: 'You are offline.' }, { status: 503 });
      }
    })());
    return;
  }

  // Static files: network first (so updates arrive immediately), cache as fallback.
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok) (await caches.open(SHELL)).put(request, response.clone());
      return response;
    } catch {
      return (await caches.match(request)) ?? (await caches.match('/index.html')) ?? Response.error();
    }
  })());
});
