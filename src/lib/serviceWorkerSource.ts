export function shellCacheName(buildId: string): string {
  const safe = buildId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'local';
  return `homebook-shell-${safe}`;
}

/** Service worker source. A new build id changes the file, so an installed app can see the update. */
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
const SHELL = ${JSON.stringify(shell)};
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await Promise.all(SHELL.map((url) => cache.add(url).catch(() => undefined)));
    }).then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  if (!url.pathname.startsWith(BASE)) return;
  if (event.request.mode === 'navigate') {
    const fresh = new URL(event.request.url);
    fresh.searchParams.set('__hb', BUILD);
    event.respondWith(
      fetch(fresh.toString(), { cache: 'reload', credentials: 'same-origin' })
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(BASE, copy)).catch(() => undefined);
          return response;
        })
        .catch(async () => (await caches.match(event.request)) || (await caches.match(BASE)) || (await caches.match(BASE + 'index.html'))),
    );
    return;
  }
  event.respondWith(
    fetch(event.request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => undefined);
      }
      return response;
    }).catch(() => caches.match(event.request)),
  );
});
`;
}
