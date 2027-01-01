import { resetAcceptInvitesGuard, resetAccountHomesMemory } from './account';
import { resetAccountOnboardingMemory } from './accountOnboarding';
import { clearClips } from './audioStore';
import { resetConfirmStatusFailures } from './confirmVisit';
import { setLiveProviders } from '../data/load';
import { registerThreadReadBroadcaster, resetHomeMessageMemory } from './homeMessages';
import { clearDeviceHome, readMode } from './householdCache';
import { clearMediaCache } from './media';
import { isNativePlatform, loadNative } from './native/platform';
import { rememberOwnerSetupPending } from './ownerSetup';
import { resetPeekedProviderInvites } from './pendingProviderInviteCheck';
import { clearPersonNameCache } from './personName';
import { clearProviderBusySlots } from './providerBusy';
import { clearProviderInviteMemory } from './providerInviteSession';
import { waitForPendingSaves } from './pendingSaves';
import { beginSignOut, isSigningOut } from './signOutFlag';
import { pkceExchangeInFlight } from './pkceExchange';
import { resetPasskeyAuthMemory } from './passkeyAuth';
import { resetAuthClientMemory, supabase } from './supabaseClient';

export const SIGN_IN_AFTER_LOGOUT = '/?signin=1';

const KEEP_LOCAL_KEYS = new Set([
  'homebook.feedback',
  'homebook.nativeBuild.v1',
  'homebook.demo.build.v1',
  'homebook.v1',
]);

const KEEP_SESSION_KEYS = new Set([
  'homebook.reloadGuard.v1',
]);

const INDEXED_DB_NAMES = ['homebook.media', 'homebook.audio'];

let signOutInFlight: Promise<void> | null = null;

export interface AuthFailureInfo {
  name?: string;
  message?: string;
  status?: number;
  code?: string | null;
}

function collectKeys(storage: Storage | undefined): string[] {
  if (!storage) return [];
  const keys: string[] = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key) keys.push(key);
    }
  } catch {
    /* Private mode can refuse storage. */
  }
  return keys;
}

export function isSessionAuthTokenKey(key: string): boolean {
  return /^sb-.+-auth-token$/.test(key);
}

export function isCodeVerifierKey(key: string): boolean {
  return key.startsWith('sb-') && key.endsWith('-code-verifier');
}

function urlHasAuthCode(): boolean {
  try {
    return typeof window !== 'undefined' && /[?&#]code=/.test(window.location.href);
  } catch {
    return false;
  }
}

function verifierKeyPresent(): boolean {
  try {
    const local = typeof localStorage === 'undefined' ? undefined : localStorage;
    for (const key of collectKeys(local)) {
      if (isCodeVerifierKey(key) && local?.getItem(key)) return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function emailLinkExchangeInFlight(): boolean {
  return urlHasAuthCode() || verifierKeyPresent() || pkceExchangeInFlight();
}

function shouldClearKey(key: string, keep: Set<string>): boolean {
  if (keep.has(key)) return false;
  if (isCodeVerifierKey(key) && (urlHasAuthCode() || pkceExchangeInFlight())) return false;
  return key.startsWith('homebook.') || key.startsWith('sb-');
}

function clearStorage(storage: Storage | undefined, keep: Set<string>): string[] {
  const removed: string[] = [];
  for (const key of collectKeys(storage)) {
    if (!shouldClearKey(key, keep)) continue;
    try {
      storage?.removeItem(key);
      removed.push(key);
    } catch {
      /* Private mode can refuse storage. */
    }
  }
  return removed;
}

async function deleteIndexedDb(name: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  await new Promise<void>((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function clearHomebookIndexedDb(): Promise<void> {
  const names = new Set(INDEXED_DB_NAMES);
  try {
    const listed = await indexedDB.databases?.();
    for (const row of listed ?? []) {
      if (row.name?.startsWith('homebook.')) names.add(row.name);
    }
  } catch {
    /* Some browsers hide the database list. The known Homebook stores still clear. */
  }
  await Promise.all([...names].map((name) => deleteIndexedDb(name)));
}

async function clearNativeMediaFiles(): Promise<void> {
  if (!isNativePlatform()) return;
  const native = await loadNative(() => import('@capacitor/filesystem'));
  if (!native?.Filesystem) return;
  try {
    await native.Filesystem.rmdir({
      path: 'homebook',
      directory: native.Directory.Data,
      recursive: true,
    });
  } catch {
    /* Missing folders are already clear. */
  }
}

export function deviceIsOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function isNetworkAuthFailure(error: AuthFailureInfo | null | undefined): boolean {
  if (!error) return false;
  if ((error.name ?? '') === 'AuthRetryableFetchError') return true;
  if (error.status === 0) return true;
  return /failed to fetch|network request failed|load failed|networkerror|offline/i.test(error.message ?? '');
}

export function isDefinitiveAuthFailure(error: AuthFailureInfo | null | undefined): boolean {
  if (!error || isNetworkAuthFailure(error)) return false;
  const status = error.status ?? 0;
  const code = (error.code ?? '').toLowerCase();
  if (status === 400 || status === 401 || status === 403) return true;
  return code === 'refresh_token_not_found' || code === 'session_not_found' || code === 'user_not_found';
}

export function storedAuthTokenPresent(): boolean {
  try {
    const local = typeof localStorage === 'undefined' ? undefined : localStorage;
    for (const key of collectKeys(local)) {
      if (isSessionAuthTokenKey(key) && local?.getItem(key)) return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function resetSignedOutMemory(): void {
  resetAccountHomesMemory();
  resetAccountOnboardingMemory();
  resetAcceptInvitesGuard();
  clearPersonNameCache();
  clearProviderBusySlots();
  resetPeekedProviderInvites();
  clearProviderInviteMemory();
  resetConfirmStatusFailures();
  resetHomeMessageMemory();
  registerThreadReadBroadcaster(null);
  rememberOwnerSetupPending(false);
  setLiveProviders(null);
  resetAuthClientMemory();
  resetPasskeyAuthMemory();
}

export async function clearSignedOutDevice(): Promise<void> {
  beginSignOut();
  clearDeviceHome();
  clearStorage(typeof localStorage === 'undefined' ? undefined : localStorage, KEEP_LOCAL_KEYS);
  clearStorage(typeof sessionStorage === 'undefined' ? undefined : sessionStorage, KEEP_SESSION_KEYS);
  resetSignedOutMemory();
  await Promise.all([
    clearMediaCache().catch(() => undefined),
    clearClips().catch(() => undefined),
    clearHomebookIndexedDb(),
    clearNativeMediaFiles(),
    Promise.resolve(supabase.removeAllChannels()).catch(() => undefined),
  ]);
}

/** Home cache left on the device. Invite tokens and PKCE verifiers are not signed-in leftovers. */
export function leftoverSignedInDeviceState(): boolean {
  try {
    if (readMode() === 'home') return true;
    const local = typeof localStorage === 'undefined' ? undefined : localStorage;
    if (local?.getItem('homebook.home.meta.v1') || local?.getItem('homebook.home.v1') || local?.getItem('homebook.sideMeta.v1')) {
      return true;
    }
    for (const key of collectKeys(local)) {
      if (key.startsWith('homebook.home.v1:')) return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function shouldAutoClearRevokedSession(): boolean {
  if (deviceIsOffline()) return false;
  if (emailLinkExchangeInFlight()) return false;
  if (storedAuthTokenPresent()) return false;
  return leftoverSignedInDeviceState();
}

export interface SignOutResult {
  warning?: string;
}

export async function performSignOut(scope: 'local' | 'global' = 'local'): Promise<SignOutResult> {
  if (signOutInFlight) {
    await signOutInFlight;
    return {};
  }
  let warning: string | undefined;
  signOutInFlight = (async () => {
    await waitForPendingSaves(5000);
    const { error } = await supabase.auth.signOut({ scope });
    if (error && isNetworkAuthFailure(error)) {
      warning = scope === 'global'
        ? 'This device is signed out. Other devices weren’t signed out.'
        : 'This device is signed out. The server session may stay active until it expires.';
    } else if (error && scope === 'global' && !isNetworkAuthFailure(error)) {
      throw error;
    }
    await clearSignedOutDevice();
  })().finally(() => {
    signOutInFlight = null;
  });
  await signOutInFlight;
  return { warning };
}

export async function handleRemoteSignOut(): Promise<void> {
  if (signOutInFlight) return signOutInFlight;
  if (deviceIsOffline() || emailLinkExchangeInFlight()) return;
  signOutInFlight = clearSignedOutDevice().finally(() => {
    signOutInFlight = null;
  });
  return signOutInFlight;
}

export function signInAfterLogoutHref(
  base = typeof import.meta !== 'undefined' ? (import.meta.env.BASE_URL || '/') : '/',
): string {
  const path = base.endsWith('/') ? base : `${base}/`;
  return `${path}?signin=1`;
}

export const SIGNED_OUT_LANDING_KEY = 'homebook.signedOutLanding';

export function goToSignInAfterLogout(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(SIGNED_OUT_LANDING_KEY, '1');
  } catch {
    /* Private mode can refuse storage. The query string still opens sign-in. */
  }
  const href = signInAfterLogoutHref();
  // A unique query keeps Log out from reusing a cached /?signin=1 document.
  // GitHub Pages serves that HTML with max-age=600, and it is a different cache
  // key from the signed-in app URL.
  const busted = `${href}&__v=logout-${Date.now().toString(36)}`;
  window.location.replace(`${busted}#/?signin=1`);
}

export { isSigningOut };
