import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { serviceWorkerSource } from './src/lib/serviceWorkerSource';

const previewId = process.env.VITE_PREVIEW_ID || '';
const base = process.env.VITE_BASE || (previewId ? `/homebook-prototype/preview/${previewId}/` : '/homebook-prototype/');
const appVersion = process.env.npm_package_version || '1.0.0';
const appCommit = process.env.GITHUB_SHA || 'local';
const appBuildId = process.env.VITE_BUILD_ID || (process.env.GITHUB_SHA ? `${process.env.GITHUB_SHA.slice(0, 12)}` : `local-${Date.now().toString(36)}`);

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
        background_color: '#F7F6F1',
        theme_color: '#165B33',
        icons: [
          { src: `${publicBase}icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${publicBase}icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: `${publicBase}apple-touch-icon.png`, sizes: '180x180', type: 'image/png', purpose: 'any' },
        ],
      };
      writeFileSync(resolve(outDir, 'manifest.webmanifest'), JSON.stringify(manifest));
      writeFileSync(
        resolve(outDir, 'version.json'),
        JSON.stringify({
          buildId: appBuildId,
          commit: appCommit,
          version: appVersion,
          builtAt: new Date().toISOString(),
        }),
      );
      writeFileSync(resolve(outDir, 'sw.js'), serviceWorkerSource(publicBase, appBuildId));
    },
  };
}

// GitHub Pages project site: https://4lex-4shaw.github.io/homebook-prototype/
export default defineConfig({
  base,
  plugins: [react(), homebookPwa()],
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __APP_COMMIT__: JSON.stringify(appCommit),
    __APP_BUILD_ID__: JSON.stringify(appBuildId),
    __PREVIEW_ID__: JSON.stringify(previewId),
  },
  server: { host: '0.0.0.0', port: 5173 },
  preview: { host: '0.0.0.0', port: 4173 },
  test: {
    exclude: ['e2e/**', 'node_modules/**', 'dist/**', 'site/**'],
  },
});
