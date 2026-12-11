import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

const previewId = process.env.VITE_PREVIEW_ID || '';
const base = process.env.VITE_BASE || (previewId ? `/homebook-prototype/preview/${previewId}/` : '/homebook-prototype/');

function homebookPwa(): Plugin {
  let outDir = 'dist';
  let publicBase = base;
  return {
    name: 'homebook-pwa',
    apply: 'build',
    configResolved(config) {
      publicBase = config.base;
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const manifest = {
        name: 'Homebook',
        short_name: 'Homebook',
        description: 'Notes, providers, and visits for your home.',
        id: publicBase,
        start_url: publicBase,
        scope: publicBase,
        display: 'standalone',
        display_override: ['standalone'],
        background_color: '#f7f3ec',
        theme_color: '#1f4d3c',
        icons: [
          { src: `${publicBase}icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${publicBase}icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: `${publicBase}apple-touch-icon.png`, sizes: '180x180', type: 'image/png', purpose: 'any' },
        ],
      };
      writeFileSync(resolve(outDir, 'manifest.webmanifest'), JSON.stringify(manifest));
      const shell = [
        publicBase,
        `${publicBase}index.html`,
        `${publicBase}manifest.webmanifest`,
        `${publicBase}favicon.svg`,
        `${publicBase}apple-touch-icon.png`,
        `${publicBase}icon-192.png`,
        `${publicBase}icon-512.png`,
      ];
      const source = `const CACHE = 'homebook-shell-v1';
const BASE = ${JSON.stringify(publicBase)};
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
    event.respondWith(
      fetch(event.request)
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
    caches.match(event.request).then((cached) => cached || fetch(event.request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => undefined);
      }
      return response;
    })),
  );
});
`;
      writeFileSync(resolve(outDir, 'sw.js'), source);
    },
  };
}

// GitHub Pages project site: https://4lex-4shaw.github.io/homebook-prototype/
export default defineConfig({
  base,
  plugins: [react(), homebookPwa()],
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version || '1.0.0'),
    __APP_COMMIT__: JSON.stringify(process.env.GITHUB_SHA || 'local'),
    __PREVIEW_ID__: JSON.stringify(previewId),
  },
  optimizeDeps: {
    exclude: ['@huggingface/transformers'],
  },
  server: { host: '0.0.0.0', port: 5173 },
  preview: { host: '0.0.0.0', port: 4173 },
  test: {
    exclude: ['e2e/**', 'node_modules/**', 'dist/**', 'site/**'],
  },
});
