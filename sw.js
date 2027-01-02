const CACHE_NAME = 'favorable-web-v62';
// CacheStorage is shared across Pages projects on this origin. Only retire
// these exact cache names from earlier Favorable Pages releases.
const RETIRED_CACHES = ['favorable-web-v56', 'favorable-web-v57', 'favorable-web-v58', 'favorable-web-v59', 'favorable-web-v60', 'favorable-web-v61'];
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/favicon.ico'
];

self.addEventListener('install', event => {
  // Refresh the shell when its cache version changes, even for unchanged icon URLs.
  event.waitUntil(caches.open(CACHE_NAME).then(cache =>
    cache.addAll(APP_SHELL.map(url => new Request(url, { cache: 'reload' })))
  ));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    Promise.all(RETIRED_CACHES.map(name => caches.delete(name)))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    const scope = new URL(self.registration.scope);
    const entry = new URL('index.html', scope);
    if (url.pathname !== scope.pathname && url.pathname !== entry.pathname) return;

    // Only installation populates the fallback. A navigation can be an error,
    // unrelated document, or newer release whose worker is not active yet.
    const offlineShell = () => caches.match(entry.href, { cacheName: CACHE_NAME });
    event.respondWith(
      fetch(event.request).then(
        async response => response.ok ? response : (await offlineShell()) || response,
        async error => {
          const cached = await offlineShell();
          if (cached) return cached;
          throw error;
        }
      )
    );
    return;
  }

  event.respondWith(
    caches.match(event.request, { cacheName: CACHE_NAME }).then(cached => cached || fetch(event.request))
  );
});
