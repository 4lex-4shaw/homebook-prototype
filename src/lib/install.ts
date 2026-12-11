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

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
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

export function homebookShareData(pageUrl = ''): { title: string; text: string; url: string } {
  const url = pageUrl || (typeof window === 'undefined' ? '' : `${window.location.origin}${import.meta.env.BASE_URL || '/'}`);
  return { title: 'Homebook', text: 'Open Homebook from your home screen.', url };
}

export function canShareApp(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return true;
  try {
    return navigator.canShare(homebookShareData());
  } catch {
    return true;
  }
}

/** Opens the system share sheet, the same sheet as the browser Share button. */
export async function shareHomebook(): Promise<'shared' | 'cancelled' | 'unavailable'> {
  if (!canShareApp()) return 'unavailable';
  try {
    await navigator.share(homebookShareData());
    return 'shared';
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    return 'unavailable';
  }
}
