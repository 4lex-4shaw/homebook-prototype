export type InstallMode = 'installed' | 'prompt' | 'ios' | 'manual';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

export function installMode(input: { standalone: boolean; ios: boolean; canPrompt: boolean }): InstallMode {
  if (input.standalone) return 'installed';
  if (input.canPrompt) return 'prompt';
  if (input.ios) return 'ios';
  return 'manual';
}

export function isIosDevice(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  if (typeof navigator === 'undefined' && !userAgent) return false;
  const platform = typeof navigator === 'undefined' ? '' : navigator.platform;
  const maxTouchPoints = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints;
  return /iPad|iPhone|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

export function isAndroidDevice(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return /Android/i.test(userAgent);
}

export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
}

export function canInstallPrompt(): boolean {
  return deferred != null;
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function watchInstall(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferred) return 'unavailable';
  const event = deferred;
  deferred = null;
  notify();
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome;
}

export type IosBrowser = 'safari' | 'chrome' | 'firefox' | 'edge' | 'opera' | 'duckduckgo' | 'in-app';

export interface IosInstallGuide {
  note: string;
  steps: string[];
  showSafariBar: boolean;
}

const IN_APP_BROWSER = /Instagram|FBAN|FBAV|FB_IAB|Messenger|WhatsApp|TikTok|musical_ly|Line\/|MicroMessenger|Snapchat|GSA\/|Twitter|LinkedInApp|Pinterest|WebView/i;

/** Which iPhone browser is showing the page. Add to Home Screen is only reliable from Safari. */
export function iosBrowser(userAgent: string): IosBrowser {
  if (/CriOS/i.test(userAgent)) return 'chrome';
  if (/FxiOS/i.test(userAgent)) return 'firefox';
  if (/EdgiOS/i.test(userAgent)) return 'edge';
  if (/OPiOS|OPT\//i.test(userAgent)) return 'opera';
  if (/DuckDuckGo|Ddg\//i.test(userAgent)) return 'duckduckgo';
  if (IN_APP_BROWSER.test(userAgent)) return 'in-app';
  if (/iPad|iPhone|iPod/.test(userAgent) && !/Safari/i.test(userAgent)) return 'in-app';
  return 'safari';
}

export function isSafariIosBrowser(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return isIosDevice(userAgent) && iosBrowser(userAgent) === 'safari';
}

/** iOS QR and invite links open in the default browser, which may not be Safari. */
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Detects iOS browsers whose storage cannot see the installed PWA session. Native app should remove this browser-isolation workaround.
export function needsSafariHomeScreenHandoff(input?: {
  userAgent?: string;
  ios?: boolean;
  standalone?: boolean;
  native?: boolean;
}): boolean {
  const userAgent = input?.userAgent ?? (typeof navigator === 'undefined' ? '' : navigator.userAgent);
  const ios = input?.ios ?? isIosDevice(userAgent);
  if (!ios) return false;
  if (input?.standalone ?? (typeof window !== 'undefined' && isStandaloneApp())) return false;
  if (input?.native) return false;
  return iosBrowser(userAgent) !== 'safari';
}

export function iosBrowserLabel(browser: IosBrowser): string {
  if (browser === 'chrome') return 'Chrome';
  if (browser === 'firefox') return 'Firefox';
  if (browser === 'edge') return 'Edge';
  if (browser === 'opera') return 'Opera';
  if (browser === 'duckduckgo') return 'DuckDuckGo';
  if (browser === 'in-app') return 'this app';
  return 'Safari';
}

export function currentIosBrowser(): IosBrowser {
  if (typeof navigator === 'undefined') return 'safari';
  return iosBrowser(navigator.userAgent);
}

const ADD_TO_HOME =
  'Scroll down and tap Add to Home Screen, then Add. Leave Open as Web App on. If Add to Home Screen is missing, scroll to the bottom, tap Edit Actions, and add it.';

/**
 * iPhone will not put Add to Home Screen on a share sheet opened by the page.
 * These steps point at the browser's own menu, which is the only place that item appears.
 */
export function iosInstallGuide(browser: IosBrowser): IosInstallGuide {
  if (browser === 'in-app') {
    return {
      note: 'This page is open inside another app. That viewer cannot add it to your home screen.',
      showSafariBar: true,
      steps: [
        'Tap Open in Safari, or the compass icon, so this page opens in Safari.',
        'Tap the three-dot button beside the address bar, then Share. If Share is already in the bar, tap that.',
        ADD_TO_HOME,
      ],
    };
  }
  if (browser === 'chrome' || browser === 'firefox' || browser === 'edge' || browser === 'opera' || browser === 'duckduckgo') {
    const name = iosBrowserLabel(browser);
    return {
      note: `On iPhone, add Homebook to the Home Screen from Safari. ${name} cannot complete that step reliably.`,
      showSafariBar: true,
      steps: [
        `Copy the Homebook link, open Safari, and paste it.`,
        'Tap the Share button at the bottom of Safari. If Share is beside the address bar, tap that instead.',
        ADD_TO_HOME,
      ],
    };
  }
  return {
    note: "Add to Home Screen is only in Safari's menu.",
    showSafariBar: true,
    steps: [
      'Tap the three-dot button beside the address bar, then Share. If Share is already in the bar, tap that.',
      ADD_TO_HOME,
    ],
  };
}
