import { resetAcceptInvitesGuard, resetAccountHomesMemory } from './account';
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

function shouldClearKey(key: string, keep: Set<string>): boolean {
  if (keep.has(key)) return false;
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

export function resetSignedOutMemory(): void {
  resetAccountHomesMemory();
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
}

export async function clearSignedOutDevice(): Promise<void> {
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

export function leftoverSignedInDeviceState(): boolean {
  try {
    if (readMode() === 'home') return true;
    const local = typeof localStorage === 'undefined' ? undefined : localStorage;
    if (local?.getItem('homebook.home.meta.v1') || local?.getItem('homebook.home.v1') || local?.getItem('homebook.sideMeta.v1')) {
      return true;
    }
    for (const key of collectKeys(local)) {
      if (key.startsWith('sb-') && key.includes('auth-token')) return true;
      if (key.startsWith('homebook.home.v1:')) return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function performSignOut(scope: 'local' | 'global' = 'local'): Promise<void> {
  if (signOutInFlight) return signOutInFlight;
  signOutInFlight = (async () => {
    const { error } = await supabase.auth.signOut({ scope });
    if (error && scope === 'global') {
      throw error;
    }
    await clearSignedOutDevice();
  })().finally(() => {
    signOutInFlight = null;
  });
  return signOutInFlight;
}

export async function handleRemoteSignOut(): Promise<void> {
  if (signOutInFlight) return signOutInFlight;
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

export function goToSignInAfterLogout(): void {
  if (typeof window === 'undefined') return;
  window.location.replace(signInAfterLogoutHref());
}
