const CACHE_NAME = 'trailarc-pwa-v3';
const TILE_CACHE_NAME = 'trailarc-tiles-v1';
const RACE_TILE_CACHE_NAME = 'trailarc-race-tiles-v1';
const MAX_TILE_ENTRIES = 150;

const APP_SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.png',
  '/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/brand/trailarc-logo.png',
  '/data/races.json',
  '/data/gpx-profiles.json',
  '/data/funding.json',
];

const MAP_TILE_HOST_RE = /(^|\.)(opentopomap\.org|openstreetmap\.org)$/i;

function canonicalTileKey(requestUrl) {
  return requestUrl.replace(/^https:\/\/[abc]\.tile\.opentopomap\.org\//i, 'https://a.tile.opentopomap.org/');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          APP_SHELL_URLS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                (key.startsWith('trailarc-pwa-') && key !== CACHE_NAME) ||
                (key.startsWith('trailarc-tiles-') && key !== TILE_CACHE_NAME) ||
                (key.startsWith('trailarc-race-tiles-') && key !== RACE_TILE_CACHE_NAME),
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const excess = keys.length - maxEntries;
  await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
}

async function boundedTileCache(request) {
  const canonicalUrl = canonicalTileKey(request.url);
  const raceCache = await caches.open(RACE_TILE_CACHE_NAME);
  const raceHit = (await raceCache.match(canonicalUrl)) || (await raceCache.match(request));
  if (raceHit) return raceHit;

  const cache = await caches.open(TILE_CACHE_NAME);
  const cached = (await cache.match(canonicalUrl)) || (await cache.match(request));
  if (cached) return cached;

  const response = await fetch(request);
  if (response && (response.ok || response.type === 'opaque')) {
    cache
      .put(canonicalUrl, response.clone())
      .then(() => trimCache(TILE_CACHE_NAME, MAX_TILE_ENTRIES))
      .catch(() => undefined);
  }
  return response;
}

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      cache.put(request, response.clone()).catch(() => undefined);
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (fallbackUrl) {
      const fallback = await cache.match(fallbackUrl);
      if (fallback) return fallback;
    }
    throw new Error('Offline and not cached');
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const networkPromise = fetch(request)
    .then((response) => {
      if (response && response.ok && response.type === 'basic') {
        cache.put(request, response.clone()).catch(() => undefined);
      }
      return response;
    })
    .catch(() => cached);

  return cached || networkPromise;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Bounded runtime cache for viewed map tiles (avoids Safari ~50MB quota eviction)
  if (url.origin !== self.location.origin) {
    if (MAP_TILE_HOST_RE.test(url.hostname)) {
      event.respondWith(boundedTileCache(request));
    }
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, '/index.html'));
    return;
  }

  if (url.pathname.startsWith('/data/') && url.pathname.endsWith('.json')) {
    event.respondWith(networkFirst(request));
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (
    url.pathname.startsWith('/gpx/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/brand/')
  ) {
    event.respondWith(staleWhileRevalidate(request));
  }
});
