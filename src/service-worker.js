const scope = self.registration.scope;
const indexUrl = new URL('index.html', scope).href;
const cachePrefix = 'frame-room:' + scope + ':';
const cacheName = cachePrefix + cacheVersion;
const assetUrls = new Set(assets.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  // Updates wait until open editor tabs close, so active work keeps its original assets.
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...assetUrls].map(url => new Request(url, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function fromCache(request, url) {
  try {
    const cached = await caches.match(url, { cacheName });
    if (cached) return cached;
  } catch {
    // A storage error should not prevent an online visit.
  }
  return fetch(request);
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  if (request.mode === 'navigate') {
    const url = new URL(request.url);
    url.search = '';
    url.hash = '';
    if (url.href === scope || url.href === indexUrl) event.respondWith(fromCache(request, scope));
    return;
  }

  // Only the resources emitted by the build belong in the offline cache.
  if (assetUrls.has(request.url)) event.respondWith(fromCache(request, request.url));
});
