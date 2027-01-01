import { describe, expect, it } from 'vitest';
import { serviceWorkerSource, shellCacheName } from './serviceWorkerSource';

describe('service worker updates', () => {
  it('changes the cache name when the build changes and drops older caches', () => {
    expect(shellCacheName('abc123')).toBe('homebook-shell-abc123');
    expect(shellCacheName('local')).not.toBe(shellCacheName('def456'));
    const source = serviceWorkerSource('/homebook-prototype/', 'abc123');
    expect(source).toContain('homebook-shell-abc123');
    expect(source).toContain("cache: 'reload'");
    expect(source).toContain("cache: 'no-store'");
    expect(source).toContain('loadShell()');
    expect(source).toContain('The cached shell is only the offline fallback.');
    expect(source).toContain('version.json');
    expect(source).toContain('CLEAR_CACHES');
    expect(source).toContain('self.skipWaiting()');
    expect(source).toContain('self.clients.claim()');
    expect(source).toContain('keys.filter((key) => key !== CACHE)');
    expect(source).not.toContain('caches.match(event.request).then((cached) => cached || fetch');
    expect(source).toContain("new Response('', { status: 504, statusText: 'Offline' })");
    expect(source).toContain('response.status === 404');
    expect(source).toContain("url.pathname === BASE + 'privacy.html'");
    expect(source).toContain("url.pathname === BASE + 'terms.html'");
    expect(source).toContain('cache.put(legalPage ? event.request : BASE, copy)');
  });
});
