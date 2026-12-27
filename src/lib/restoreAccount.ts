import { isNativePlatform } from './native/platform';
import { isIosDevice, isStandaloneApp } from './install';

export const RESTORE_EMAIL_COPY =
  'Check your email and tap the restore link. It opens in the browser. Then come back to this app and paste the restore ticket from that browser page. Check Spam or Junk if needed.';

export const RESTORE_CODE_COPY =
  'Paste the restore ticket from the browser page. The home-screen app and the browser keep separate sign-ins.';

export const RESTORE_LINK_BROWSER_COPY =
  'Tapping the email link signs in the browser that opened it. Come back to this app and enter the code, or sign in with your password after you reset it.';

export const APP_SESSION_HANDOFF_COPY =
  'You are signed in in this browser. The Homebook app on your home screen keeps a separate sign-in. Open that app and paste the restore ticket from this page.';

export const APP_PASSWORD_HANDOFF_COPY =
  'Password updated. Open the Homebook app from your home screen and sign in with the new password. This browser and the app do not share a sign-in.';

const PENDING_RESTORE_KEY = 'homebook.pendingRestore';

export type RestoreKind = 'recovery' | 'signin';

export interface PendingRestore {
  email: string;
  kind: RestoreKind;
}

export function isInstalledHomebookApp(input?: {
  standalone?: boolean;
  native?: boolean;
}): boolean {
  const standalone = input?.standalone ?? (typeof window === 'undefined' ? false : isStandaloneApp());
  const native = input?.native ?? isNativePlatform();
  return standalone || native;
}

export function isPhoneBrowser(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return isIosDevice() || /Android/i.test(userAgent);
}

/** Email links open the phone browser. The installed app does not inherit that session. */
export function shouldOfferAppHandoff(input?: {
  standalone?: boolean;
  native?: boolean;
  phone?: boolean;
}): boolean {
  if (isInstalledHomebookApp(input)) return false;
  return input?.phone ?? isPhoneBrowser();
}

export function rememberPendingRestore(pending: PendingRestore): void {
  try {
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Pending restore tickets sit in sessionStorage because the email link may open a different browser store. Native app should keep restore in the signed-in app session.
    sessionStorage.setItem(PENDING_RESTORE_KEY, JSON.stringify({
      email: pending.email.trim(),
      kind: pending.kind,
    }));
  } catch {
    /* Private mode can refuse storage. The code field still works on this screen. */
  }
}

export function readPendingRestore(): PendingRestore | null {
  try {
    const raw = sessionStorage.getItem(PENDING_RESTORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingRestore>;
    const email = typeof parsed.email === 'string' ? parsed.email.trim() : '';
    const kind = parsed.kind === 'recovery' || parsed.kind === 'signin' ? parsed.kind : null;
    if (!email || !kind) return null;
    return { email, kind };
  } catch {
    return null;
  }
}

export function clearPendingRestore(): void {
  try {
    sessionStorage.removeItem(PENDING_RESTORE_KEY);
  } catch {
    /* Ignore storage failures. */
  }
}
