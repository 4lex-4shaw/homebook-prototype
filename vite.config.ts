import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { serviceWorkerSource } from './src/lib/serviceWorkerSource';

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
      const buildId = process.env.GITHUB_SHA || 'local';
      writeFileSync(resolve(outDir, 'sw.js'), serviceWorkerSource(publicBase, buildId));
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
