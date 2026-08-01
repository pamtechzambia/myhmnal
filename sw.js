const CACHE_NAME = 'myhymal-v1.3.0';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/presentation-enhancements.css',
  '/app.js',
  '/js/core.js',
  '/js/ui.js',
  '/js/presentation-enhancements.js',
  '/js/admin.js',
  '/js/start.js',
  '/presenter.html',
  '/owner.html',
  '/owner.css',
  '/owner.js',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/maskable.svg',
  '/data/official.json',
  '/data/official.manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, fallback) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return (await caches.match(request)) || (fallback ? await caches.match(fallback) : Response.error());
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) {
    const cache = await caches.open(CACHE_NAME);
    cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname === '/data/official.json' || url.pathname === '/data/official.manifest.json') {
    event.respondWith(networkFirst(event.request, url.pathname));
    return;
  }

  if (event.request.mode === 'navigate') {
    event.respondWith(networkFirst(event.request, '/index.html'));
    return;
  }

  event.respondWith(cacheFirst(event.request));
});
