export function shellCacheName(buildId: string): string {
  const safe = buildId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'local';
  return `homebook-shell-${safe}`;
}

/**
 * Service worker source engineered for zero-stale-shell delivery on iOS Home Screen,
 * Android Home Screen, and desktop browsers (GitHub Pages serves max-age=600).
 * - Never caches sw.js or version.json.
 * - Always revalidates HTML navigations from the network with cache: 'no-store'.
 * - Uses the cached shell only when that network navigation fails.
 * - Revalidates unhashed assets with cache: 'no-cache'; caches hashed /assets/* for offline fallback.
 * - Drops all older caches on activate and supports SKIP_WAITING / CLEAR_CACHES messages.
 */
export function serviceWorkerSource(base: string, buildId: string): string {
  const cache = shellCacheName(buildId);
  const shell = [
    base,
    `${base}index.html`,
    `${base}manifest.webmanifest`,
    `${base}favicon.svg`,
    `${base}apple-touch-icon.png`,
    `${base}icon-192.png`,
    `${base}icon-512.png`,
  ];
  return `const CACHE = ${JSON.stringify(cache)};
const BUILD = ${JSON.stringify(cache.slice('homebook-shell-'.length))};
const BASE = ${JSON.stringify(base)};
const ASSETS_PREFIX = BASE + 'assets/';
const SHELL = ${JSON.stringify(shell)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await Promise.all(
        SHELL.map((url) =>
          fetch(new Request(url, { cache: 'reload', credentials: 'same-origin' }))
            .then((response) => (response.ok ? cache.put(url, response) : undefined))
            .catch(() => undefined),
        ),
      );
    }).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))),
    );
  } else if (type === 'SET_BADGE') {
    const count = Math.max(0, Math.floor(Number(event.data && event.data.count) || 0));
    const nav = self.navigator;
    if (nav) {
      if (count > 0 && typeof nav.setAppBadge === 'function') {
        event.waitUntil(nav.setAppBadge(count).catch(() => undefined));
      } else if (count === 0 && typeof nav.clearAppBadge === 'function') {
        event.waitUntil(nav.clearAppBadge().catch(() => undefined));
      }
    }
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  if (!url.pathname.startsWith(BASE)) return;

  // Never intercept or cache version.json or sw.js — always go straight to the network.
  if (url.pathname === BASE + 'version.json' || url.pathname === BASE + 'sw.js') {
    event.respondWith(fetch(event.request, { cache: 'no-store', credentials: 'same-origin' }));
    return;
  }

  // HTML navigation: always ask the network for the current shell.
  // /?signin=1 is a different HTTP cache key from the signed-in app URL, and
  // GitHub Pages keeps that document for 10 minutes. cache: 'no-store' skips it.
  // The cached shell is only the offline fallback.
  if (event.request.mode === 'navigate') {
    const fresh = new URL(event.request.url);
    fresh.searchParams.set('__hb', BUILD + '-' + Date.now());
    const legalPage = url.pathname === BASE + 'privacy.html' || url.pathname === BASE + 'terms.html';
    const loadShell = () => fetch(fresh.toString(), { cache: 'no-store', credentials: 'same-origin' });
    event.respondWith(
      loadShell()
        .catch(() => loadShell())
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(legalPage ? event.request : BASE, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(async () => {
          if (legalPage) {
            return (await caches.match(event.request)) || new Response('Homebook is offline.', { status: 504, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
          }
          return (await caches.match(BASE)) || (await caches.match(BASE + 'index.html')) || new Response('Homebook is offline.', { status: 504, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
        }),
    );
    return;
  }

  // Hashed Vite assets under /assets/ are immutable; unhashed files must revalidate.
  const isHashedAsset = url.pathname.startsWith(ASSETS_PREFIX);
  const fetchOptions = isHashedAsset
    ? { credentials: 'same-origin' }
    : { cache: 'no-cache', credentials: 'same-origin' };

  event.respondWith(
    fetch(event.request, isHashedAsset ? { cache: 'reload', credentials: 'same-origin' } : fetchOptions)
      .then(async (response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => undefined);
          return response;
        }
        if (isHashedAsset && (response.status === 404 || response.status === 503)) {
          const cached = await caches.match(event.request);
          if (cached) return cached;
        }
        return response;
      })
      .catch(async () => (await caches.match(event.request)) || new Response('', { status: 504, statusText: 'Offline' })),
  );
});
`;
}
