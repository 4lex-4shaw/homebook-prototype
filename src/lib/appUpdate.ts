import { isNativePlatform, loadNative } from './native/platform';

export const APP_UPDATE_MS = 5 * 60 * 1000;
export const APP_RESUME_EVENT = 'homebook-app-resume';
const RELOAD_GUARD_KEY = 'homebook.reloadGuard.v1';
const NATIVE_BUILD_KEY = 'homebook.nativeBuild.v1';
const RELOAD_COOLDOWN_MS = 15_000;
const MIN_CHECK_GAP_MS = 8_000;

export interface AppUpdateHooks {
  hadController: boolean;
  update: () => Promise<unknown>;
  reload: () => void;
  listenController: (onChange: () => void) => void;
  listenVisible: (onVisible: () => void) => void;
  interval: (onTick: () => void, ms: number) => void;
}

export interface RemoteVersion {
  buildId: string;
  commit?: string;
  version?: string;
  builtAt?: string;
}

/** Check for a new app build on open, on return, and while the page stays open. Reload only when a running copy is replaced. */
export function watchAppUpdate(hooks: AppUpdateHooks): void {
  if (hooks.hadController) {
    let reloading = false;
    hooks.listenController(() => {
      if (reloading) return;
      reloading = true;
      hooks.reload();
    });
  }
  const check = () => {
    void hooks.update().catch(() => undefined);
  };
  check();
  hooks.listenVisible(check);
  hooks.interval(check, APP_UPDATE_MS);
}

/** True when a remote buildId differs from the currently running build (ignoring local dev builds). */
export function isBuildStale(currentBuildId: string, remoteBuildId: string | null | undefined): boolean {
  const current = (currentBuildId || '').trim();
  const remote = (remoteBuildId || '').trim();
  if (!current || !remote) return false;
  if (current === 'local' || current.startsWith('local-')) return false;
  if (remote === 'local' || remote.startsWith('local-')) return false;
  return current !== remote;
}

/** Build a hard cache-busting URL that preserves the current hash route and query parameters. */
export function cacheBustUrl(href: string, buildId: string): string {
  const url = new URL(href);
  url.searchParams.set('__v', `${buildId.slice(0, 12)}-${Date.now().toString(36)}`);
  return url.toString();
}

/** Remove temporary cache-bust query parameters (__v, __hb) after boot without touching the hash route. */
export function stripCacheBustParam(win: Pick<Window, 'location' | 'history'> = window): void {
  try {
    const url = new URL(win.location.href);
    if (!url.searchParams.has('__v') && !url.searchParams.has('__hb')) return;
    url.searchParams.delete('__v');
    url.searchParams.delete('__hb');
    win.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    /* ignore invalid URL in test environments */
  }
}

/** Fetch version.json directly from the network with no HTTP cache. */
export async function fetchRemoteVersion(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RemoteVersion | null> {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const url = `${base}version.json?_=${Date.now()}`;
  try {
    const response = await fetchImpl(url, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as Partial<RemoteVersion> | null;
    if (!data || typeof data.buildId !== 'string' || !data.buildId.trim()) return null;
    return {
      buildId: data.buildId.trim(),
      commit: typeof data.commit === 'string' ? data.commit : undefined,
      version: typeof data.version === 'string' ? data.version : undefined,
      builtAt: typeof data.builtAt === 'string' ? data.builtAt : undefined,
    };
  } catch {
    return null;
  }
}

/** Delete all CacheStorage buckets on the current origin. */
export async function clearAllBrowserCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  } catch {
    /* ignore */
  }
}

/** Unregister all service workers registered on this origin. */
export async function unregisterAllServiceWorkers(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((reg) => reg.unregister()));
  } catch {
    /* ignore */
  }
}

function canTriggerReload(targetBuildId: string, now = Date.now()): boolean {
  try {
    const raw = sessionStorage.getItem(RELOAD_GUARD_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { buildId?: string; at?: number };
      if (parsed.buildId === targetBuildId && typeof parsed.at === 'number' && now - parsed.at < RELOAD_COOLDOWN_MS) {
        return false;
      }
    }
    sessionStorage.setItem(RELOAD_GUARD_KEY, JSON.stringify({ buildId: targetBuildId, at: now }));
    return true;
  } catch {
    return true;
  }
}

/**
 * Evict every SW cache and hard-navigate to a cache-busted URL (preserving the hash route).
 * Guaranteed to break iOS Home Screen Standalone WebView HTML caches.
 */
export async function forceRefreshApp(options: {
  buildId: string;
  unregisterSw?: boolean;
  bypassGuard?: boolean;
  replace?: (url: string) => void;
}): Promise<boolean> {
  if (!options.bypassGuard && !canTriggerReload(options.buildId)) return false;
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_CACHES' });
  } catch {
    /* ignore */
  }
  await clearAllBrowserCaches();
  if (options.unregisterSw) {
    await unregisterAllServiceWorkers();
  }
  const nextUrl = cacheBustUrl(window.location.href, options.buildId);
  if (options.replace) options.replace(nextUrl);
  else window.location.replace(nextUrl);
  return true;
}

export function dispatchAppResume(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(APP_RESUME_EVENT));
}

/**
 * Cross-platform freshness monitor:
 * - On Capacitor native iOS/Android: removes any stale SW/caches on binary upgrade and
 *   dispatches APP_RESUME_EVENT on native foreground resume so live data refreshes immediately.
 * - On Web / iOS Home Screen / Android Home Screen: registers SW with updateViaCache: 'none',
 *   actively verifies version.json on launch, pageshow (iOS bfcache), visibilitychange, focus,
 *   online, and interval, and auto-recovers from stale lazy-chunk load errors.
 */
export function startAppFreshness(options: {
  baseUrl: string;
  currentBuildId: string;
  isProd: boolean;
}): void {
  stripCacheBustParam();

  // Auto-recover if a lazy-loaded JS chunk fails after a new deployment replaces asset hashes.
  const recoverFromChunkFailure = () => {
    if (sessionStorage.getItem('homebook.signedOutLanding') === '1') return;
    void forceRefreshApp({ buildId: `chunk-${Date.now()}`, unregisterSw: true });
  };
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    recoverFromChunkFailure();
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason instanceof Error ? event.reason.message : String(event.reason ?? '');
    if (/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk/i.test(reason)) {
      event.preventDefault();
      recoverFromChunkFailure();
    }
  });

  // Notify HomeSync whenever the browser/WebClip returns to foreground.
  let lastResumeAt = 0;
  const emitResume = () => {
    const now = Date.now();
    if (now - lastResumeAt < 1500) return;
    lastResumeAt = now;
    dispatchAppResume();
  };
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) emitResume();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') emitResume();
  });
  window.addEventListener('focus', emitResume);

  // Native Capacitor iOS / Android app: never run a Service Worker (assets ship inside the app bundle).
  if (isNativePlatform()) {
    void (async () => {
      try {
        const previous = localStorage.getItem(NATIVE_BUILD_KEY);
        if (previous !== options.currentBuildId) {
          await unregisterAllServiceWorkers();
          await clearAllBrowserCaches();
          localStorage.setItem(NATIVE_BUILD_KEY, options.currentBuildId);
        }
      } catch {
        /* ignore */
      }
      const capApp = await loadNative(() => import('@capacitor/app'));
      if (capApp?.App) {
        void capApp.App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) emitResume();
        });
        void capApp.App.addListener('resume', () => {
          emitResume();
        });
      }
    })();
    return;
  }

  if (!options.isProd) return;

  let lastVersionCheckAt = 0;
  const checkVersion = async (force = false) => {
    const now = Date.now();
    if (!force && now - lastVersionCheckAt < MIN_CHECK_GAP_MS) return;
    lastVersionCheckAt = now;
    const remote = await fetchRemoteVersion(options.baseUrl);
    if (remote && isBuildStale(options.currentBuildId, remote.buildId)) {
      await forceRefreshApp({ buildId: remote.buildId, unregisterSw: true });
    }
  };

  // Run an immediate version check even if SW fails or is bypassed by iOS WebClip.
  void checkVersion(true);

  const onReturn = () => {
    void checkVersion(false);
  };
  window.addEventListener('pageshow', onReturn);
  window.addEventListener('online', () => void checkVersion(true));

  if ('serviceWorker' in navigator) {
    const registerWorker = () => {
      const hadController = Boolean(navigator.serviceWorker.controller);
      void navigator.serviceWorker
        .register(`${options.baseUrl}sw.js`, {
          scope: options.baseUrl,
          updateViaCache: 'none',
        })
        .then((registration) => {
          watchAppUpdate({
            hadController,
            update: async () => {
              await Promise.all([
                registration.update().catch(() => undefined),
                checkVersion(false),
              ]);
            },
            reload: () => {
              void forceRefreshApp({ buildId: `sw-${Date.now()}`, unregisterSw: false });
            },
            listenController: (onChange) => navigator.serviceWorker.addEventListener('controllerchange', onChange),
            listenVisible: (onVisible) => {
              document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') onVisible();
              });
              window.addEventListener('pageshow', onVisible);
              window.addEventListener('focus', onVisible);
            },
            interval: (onTick, ms) => {
              window.setInterval(onTick, ms);
            },
          });
        })
        .catch(() => {
          window.setInterval(() => void checkVersion(false), APP_UPDATE_MS);
        });
    };
    if (document.readyState === 'complete') registerWorker();
    else window.addEventListener('load', registerWorker);
  } else {
    window.setInterval(() => void checkVersion(false), APP_UPDATE_MS);
  }
}
