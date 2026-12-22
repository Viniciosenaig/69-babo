const CACHE='69-babo-v28';
const ASSETS=['/theme.css','/premium-ui.css','/babo-refined.css','/discovery-refined.css','/live-chat-refined.css','/creator-refined.css','/account-refined.css','/home-brand.css','/babo-header-logo-v2.svg','/launch-splash.js','/Logo%20neon%20%E2%80%9C69%20BABO%E2%80%9D%20com%20coroa%20e%20LIVE.png','/babo-art.css','/social-ui.css','/mobile-entry.css','/app-install.js','/manifest.webmanifest','/icon.svg','/icon-180.png','/icon-192.png','/icon-512.png','/favicon.ico'];
const cacheable=response=>response.ok&&!response.redirected&&!/\b(private|no-store)\b/i.test(response.headers.get('Cache-Control')||'');

self.addEventListener('install', event => {
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    // Cache Storage does not enforce HTTP Cache-Control. Apply the same policy during installation.
    await Promise.all(ASSETS.map(async path=>{
      const key=new URL(path,self.location.origin).href;
      const response=await fetch(key,{cache:'reload'});
      if(!response.ok)throw new Error('Required static asset unavailable');
      if(cacheable(response))await cache.put(key,response);
    }));
    await self.skipWaiting();
  })());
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
  // Numeric version variants are separate: never return an older version under a new version URL.
  if (url.search && !/^\?v=\d+$/.test(url.search)) return;
  const cacheKey = url.href;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    let response;
    try { response=await fetch(request); }
    catch {
      const saved = await cache.match(cacheKey);
      return saved || Response.error();
    }
    try {
      if (cacheable(response)) await cache.put(cacheKey, response.clone());
      else await cache.delete(cacheKey);
    } catch { /* Storage failure must not replace a real network response. */ }
    return response;
  })());
});
