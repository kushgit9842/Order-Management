// Offline support: app shell is cached; API reads fall back to the last saved copy.
// Writes are never queued or cached. The API cache is wiped on sign-out so data never leaks between users.
// Bump SHELL when the shell file list changes; edits to existing files arrive on the next visit.
const SHELL = 'shell-v15';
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

  // Static files: show the saved copy at once and refresh it in the background,
  // so the app opens instantly even on a slow connection. Updates apply on the next open.
  event.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const cached = await cache.match(request);
    const refresh = fetch(request).then(response => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    });
    if (cached) { refresh.catch(() => {}); return cached; }
    try { return await refresh; }
    catch { return (await cache.match('/index.html')) ?? Response.error(); }
  })());
});
