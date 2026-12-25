import { describe, expect, it } from 'vitest';
import {
  APP_UPDATE_MS,
  cacheBustUrl,
  fetchRemoteVersion,
  isBuildStale,
  stripCacheBustParam,
  watchAppUpdate,
} from './appUpdate';

describe('app update checks', () => {
  it('reloads a running app when a new version takes control', () => {
    let onController: () => void = () => undefined;
    const calls: string[] = [];
    watchAppUpdate({
      hadController: true,
      update: async () => {
        calls.push('update');
      },
      reload: () => {
        calls.push('reload');
      },
      listenController: (onChange) => {
        onController = onChange;
      },
      listenVisible: (onVisible) => {
        onVisible();
      },
      interval: (onTick) => {
        onTick();
      },
    });
    expect(calls.filter((call) => call === 'update').length).toBeGreaterThanOrEqual(3);
    onController();
    onController();
    expect(calls.filter((call) => call === 'reload')).toEqual(['reload']);
    expect(APP_UPDATE_MS).toBeGreaterThan(0);
  });

  it('does not reload the first time the app is installed', () => {
    let onController: () => void = () => undefined;
    let reloads = 0;
    watchAppUpdate({
      hadController: false,
      update: async () => undefined,
      reload: () => {
        reloads += 1;
      },
      listenController: (onChange) => {
        onController = onChange;
      },
      listenVisible: () => undefined,
      interval: () => undefined,
    });
    onController();
    expect(reloads).toBe(0);
  });

  it('detects stale production builds while ignoring local builds', () => {
    expect(isBuildStale('abc123def456', '999888777666')).toBe(true);
    expect(isBuildStale('abc123def456', 'abc123def456')).toBe(false);
    expect(isBuildStale('local', 'abc123def456')).toBe(false);
    expect(isBuildStale('local-123', 'abc123def456')).toBe(false);
    expect(isBuildStale('abc123def456', 'local')).toBe(false);
    expect(isBuildStale('abc123def456', null)).toBe(false);
  });

  it('adds and strips cache-bust params while preserving hash routes', () => {
    const busted = cacheBustUrl('https://4lex-4shaw.github.io/homebook-prototype/?demo=1#/schedule', 'abc123def456');
    expect(busted).toContain('demo=1');
    expect(busted).toContain('__v=abc123def456-');
    expect(busted).toContain('#/schedule');

    let replaced = '';
    stripCacheBustParam({
      location: { href: busted } as Location,
      history: {
        replaceState: (_data: unknown, _unused: string, url?: string | URL | null) => {
          replaced = String(url ?? '');
        },
      } as History,
    });
    expect(replaced).toBe('/homebook-prototype/?demo=1#/schedule');
  });

  it('fetches version.json with cache no-store', async () => {
    let seenInit: RequestInit | undefined;
    let seenUrl = '';
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input);
      seenInit = init;
      return new Response(JSON.stringify({ buildId: 'sha-new-123', version: '1.0.0' }), { status: 200 });
    }) as typeof fetch;
    const remote = await fetchRemoteVersion('/homebook-prototype/', mockFetch);
    expect(remote?.buildId).toBe('sha-new-123');
    expect(seenUrl).toMatch(/^\/homebook-prototype\/version\.json\?_=\d+$/);
    expect(seenInit?.cache).toBe('no-store');
  });
});
