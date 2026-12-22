const CACHE='69-babo-v26';
const ASSETS=['/theme.css','/premium-ui.css','/babo-refined.css','/discovery-refined.css','/live-chat-refined.css','/creator-refined.css','/account-refined.css','/home-brand.css','/babo-header-logo-v2.svg','/launch-splash.js','/Logo%20neon%20%E2%80%9C69%20BABO%E2%80%9D%20com%20coroa%20e%20LIVE.png','/babo-art.css','/social-ui.css','/mobile-entry.css','/app-install.js','/manifest.webmanifest','/icon.svg','/icon-180.png','/icon-192.png','/icon-512.png','/favicon.ico'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('69-babo-') && key !== CACHE).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  // Never cache or intercept documents, API requests, account data, or private media.
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      request.mode === 'navigate' || request.destination === 'document' ||
      request.headers.has('Authorization') || !ASSETS.includes(url.pathname)) return;
  // Only permit the numeric cache-busting query used by our own static resources.
  if (url.search && !/^\?v=\d+$/.test(url.search)) return;
  const cacheKey = url.origin + url.pathname;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      const directive = response.headers.get('Cache-Control') || '';
      if (response.ok && !response.redirected && !/\b(private|no-store)\b/i.test(directive)) {
        try { await cache.put(cacheKey, response.clone()); } catch { /* Storage may be full. */ }
      }
      return response;
    } catch (error) {
      const saved = await cache.match(cacheKey);
      if (saved) return saved;
      return Response.error();
    }
  })());
});
