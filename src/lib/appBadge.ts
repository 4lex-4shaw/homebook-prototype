import { isNativePlatform, loadNative } from './native/platform';

type BadgeNavigator = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

type CapacitorWindow = Window & {
  Capacitor?: {
    Plugins?: {
      Badge?: {
        set?: (options: { count: number }) => Promise<void>;
        clear?: () => Promise<void>;
      };
    };
  };
};

let originalFaviconHref: string | null = null;

export function badgeCountNormalized(count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.floor(count);
}

export function badgeDocumentTitle(count: number, baseTitle = 'Homebook'): string {
  const safe = badgeCountNormalized(count);
  return safe > 0 ? `(${safe}) ${baseTitle}` : baseTitle;
}

export function buildBadgeFaviconDataUrl(count: number): string {
  const safe = badgeCountNormalized(count);
  const label = safe > 99 ? '99+' : String(safe);
  const fontSize = label.length > 2 ? 15 : 18;
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    '<rect width="64" height="64" rx="16" fill="#165B33"/>',
    '<path d="M14 31 32 16l18 15v19H14Z" fill="#F7F6F1"/>',
    safe > 0
      ? `<circle cx="48" cy="18" r="15" fill="#DC2626" stroke="#FFFFFF" stroke-width="3"/><text x="48" y="24" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="${fontSize}" fill="#FFFFFF">${label}</text>`
      : '',
    '</svg>',
  ].join('');
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function updateDesktopFavicon(count: number): void {
  if (typeof document === 'undefined') return;
  const link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (!link) return;
  if (originalFaviconHref === null) {
    originalFaviconHref = link.getAttribute('href') || '';
  }
  if (count > 0) {
    link.href = buildBadgeFaviconDataUrl(count);
  } else if (originalFaviconHref) {
    link.href = originalFaviconHref;
  }
}

/**
 * Syncs the in-app unread message count to:
 * 1. Installed PWA Home Screen / Dock / Taskbar via the Web App Badging API (iOS 16.4+, Android, macOS, Windows)
 * 2. Active Service Worker (SET_BADGE message)
 * 3. Native Capacitor Badge plugin (if registered) and PushNotifications delivered badge cleanup
 * 4. Desktop browser tab title & dynamic favicon unread bubble
 */
export async function syncAppBadge(count: number): Promise<void> {
  const safe = badgeCountNormalized(count);
  if (typeof document !== 'undefined') {
    document.title = badgeDocumentTitle(safe);
    updateDesktopFavicon(safe);
  }

  if (typeof navigator !== 'undefined') {
    const nav = navigator as BadgeNavigator;
    try {
      if (safe > 0 && typeof nav.setAppBadge === 'function') {
        await nav.setAppBadge(safe);
      } else if (safe === 0 && typeof nav.clearAppBadge === 'function') {
        await nav.clearAppBadge();
      }
    } catch {
      /* App Badging API may reject when not installed or not permitted. */
    }

    try {
      nav.serviceWorker?.controller?.postMessage({ type: 'SET_BADGE', count: safe });
    } catch {
      /* Service worker controller may not be active yet. */
    }
  }

  if (typeof window !== 'undefined' && isNativePlatform()) {
    const cap = (window as CapacitorWindow).Capacitor;
    const badgePlugin = cap?.Plugins?.Badge;
    try {
      if (safe > 0 && badgePlugin?.set) {
        await badgePlugin.set({ count: safe });
      } else if (safe === 0 && badgePlugin?.clear) {
        await badgePlugin.clear();
      }
    } catch {
      /* Native badge plugin optional. */
    }

    if (safe === 0) {
      try {
        const push = await loadNative(() => import('@capacitor/push-notifications'));
        await push?.PushNotifications?.removeAllDeliveredNotifications();
      } catch {
        /* Ignore if push permissions are not granted. */
      }
    }
  }
}
