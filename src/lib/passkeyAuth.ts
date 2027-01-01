import { supabase } from './supabaseClient';

export const PASSKEY_CHANGED_EVENT = 'homebook:passkeys-changed';
export const PASSKEY_NOT_FOUND_COPY =
  'No Face ID or passkey is registered for this account. Sign in with your phone instead.';
export const PASSKEY_LAST_DELETE_COPY =
  'This is your last Face ID or passkey. After you delete it, sign-in will fall back to text or email codes.';
export const PASSKEY_SETUP_COPY =
  'Use Face ID, Touch ID, or your device passkey to sign in next time. Homebook never sees your biometric data.';
export const PASSKEY_PROMPT_TITLE = 'Sign in faster with Face ID';
export const PASSKEY_PROMPT_COPY =
  'Add Face ID, Touch ID, or a device passkey so you can open Homebook without waiting for a text code.';

export interface HomebookPasskey {
  id: string;
  friendlyName: string;
  createdAt: string;
  lastUsedAt: string | null;
}

type AuthErrorLike = {
  name?: string;
  message?: string;
  code?: string;
  status?: number;
};

const PASSKEY_PROBE_SESSION_KEY = 'homebook.passkeyEnabled';

let projectPasskeyEnabled: boolean | null = null;
let projectPasskeyProbe: Promise<boolean> | null = null;

function readSessionPasskeyProbe(): boolean | null {
  try {
    const value = sessionStorage.getItem(PASSKEY_PROBE_SESSION_KEY);
    if (value === '1') return true;
    if (value === '0') return false;
  } catch {
    /* Private mode can refuse storage. Memory still covers this page lifetime. */
  }
  return null;
}

function writeSessionPasskeyProbe(enabled: boolean): void {
  projectPasskeyEnabled = enabled;
  try {
    sessionStorage.setItem(PASSKEY_PROBE_SESSION_KEY, enabled ? '1' : '0');
  } catch {
    /* Private mode can refuse storage. */
  }
}

function asError(value: unknown): AuthErrorLike {
  if (!value || typeof value !== 'object') return { message: String(value ?? '') };
  return value as AuthErrorLike;
}

export function webAuthnAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const credentials = navigator.credentials;
  return Boolean(window.PublicKeyCredential)
    && typeof credentials?.get === 'function'
    && typeof credentials?.create === 'function';
}

export function passkeySignInLabel(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): string {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'Sign in with Face ID';
  if (/Android/i.test(userAgent)) return 'Sign in with fingerprint or face';
  if (/Mac/i.test(userAgent)) return 'Sign in with Touch ID or passkey';
  return 'Sign in with Face ID or passkey';
}

export function passkeySetupLabel(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): string {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'Set up Face ID';
  if (/Android/i.test(userAgent)) return 'Set up fingerprint or face';
  return 'Set up Face ID';
}

export function isPasskeyCancelled(error: unknown): boolean {
  const row = asError(error);
  const text = `${row.name ?? ''} ${row.code ?? ''} ${row.message ?? ''}`.toLowerCase();
  return row.name === 'NotAllowedError'
    || row.name === 'AbortError'
    || row.code === 'ERROR_CEREMONY_ABORTED'
    || row.code === 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY'
    || text.includes('ceremony was sent an abort')
    || text.includes('not allowed')
    || text.includes('timed out or was not allowed')
    || text.includes('the operation either timed out or was not allowed');
}

export function isPasskeyDisabled(error: unknown): boolean {
  const row = asError(error);
  const text = `${row.code ?? ''} ${row.message ?? ''}`.toLowerCase();
  return row.code === 'passkey_disabled' || text.includes('passkey_disabled') || text.includes('passkeys are disabled');
}

export function passkeyErrorCode(error: unknown): string {
  return asError(error).code ?? '';
}

export function passkeySignInErrorCopy(error: unknown): string | null {
  if (!error || isPasskeyCancelled(error)) return null;
  const code = passkeyErrorCode(error);
  if (code === 'webauthn_credential_not_found' || /credential_not_found/i.test(asError(error).message ?? '')) {
    return PASSKEY_NOT_FOUND_COPY;
  }
  if (code === 'webauthn_challenge_expired' || code === 'webauthn_challenge_not_found') {
    return 'That Face ID prompt expired. Try again, or sign in with your phone.';
  }
  if (code === 'phone_not_confirmed' || code === 'email_not_confirmed') {
    return 'Confirm this account with a phone or email code, then try Face ID again.';
  }
  if (code === 'user_banned') return 'This account cannot sign in.';
  if (isPasskeyDisabled(error)) return null;
  const message = asError(error).message?.trim();
  return message || 'Face ID sign-in did not finish. Sign in with your phone instead.';
}

export function passkeyRegisterErrorCopy(error: unknown): string | null {
  if (!error || isPasskeyCancelled(error)) return null;
  const code = passkeyErrorCode(error);
  if (code === 'webauthn_credential_exists') return 'This device already has a Face ID or passkey on the account.';
  if (code === 'too_many_passkeys') return 'This account already has the maximum number of passkeys.';
  if (code === 'webauthn_challenge_expired' || code === 'webauthn_challenge_not_found') {
    return 'That Face ID prompt expired. Try again.';
  }
  if (isPasskeyDisabled(error)) return 'Face ID sign-in is not available yet. You can keep using text codes.';
  const message = asError(error).message?.trim();
  return message || 'Face ID could not be saved. Try again, or tap Not now.';
}

function rememberPasskeysChanged(): void {
  invalidateAccountPasskeyCache();
  try {
    window.dispatchEvent(new Event(PASSKEY_CHANGED_EVENT));
  } catch {
    /* Server-side rendering has no window. */
  }
}

const conditionalHolders = new Set<symbol>();
let conditionalAbort: AbortController | null = null;
let conditionalInflight: Promise<{ ok: true } | { ok: false; cancelled: boolean; disabled: boolean; message: string | null }> | null = null;

export function stopConditionalPasskeySignIn(owner?: symbol): void {
  if (owner) conditionalHolders.delete(owner);
  else conditionalHolders.clear();
  if (owner && conditionalHolders.size > 0) return;
  conditionalAbort?.abort();
  conditionalAbort = null;
}

/** Abort the pending autofill request so a modal Face ID prompt can start. */
export async function abortConditionalPasskeyRequest(): Promise<void> {
  const pending = conditionalInflight;
  conditionalAbort?.abort();
  conditionalAbort = null;
  if (pending) await pending.catch(() => undefined);
}

/** One conditional WebAuthn request per page. Extra buttons join the same request. */
export async function startConditionalPasskeySignIn(owner: symbol): Promise<{ ok: true } | { ok: false; cancelled: boolean; disabled: boolean; message: string | null }> {
  conditionalHolders.add(owner);
  if (conditionalInflight) {
    if (conditionalAbort && !conditionalAbort.signal.aborted) return conditionalInflight;
    await conditionalInflight.catch(() => undefined);
  }
  if (conditionalInflight) return conditionalInflight;
  const controller = new AbortController();
  conditionalAbort = controller;
  conditionalInflight = signInWithAccountPasskey({ mediation: 'conditional', signal: controller.signal }).finally(() => {
    if (conditionalAbort === controller) conditionalAbort = null;
    conditionalInflight = null;
  });
  return conditionalInflight;
}

export function resetPasskeyAuthMemory(): void {
  projectPasskeyEnabled = null;
  projectPasskeyProbe = null;
  passkeyListCache = null;
  passkeyListInflight = null;
  conditionalHolders.clear();
  stopConditionalPasskeySignIn();
  try {
    sessionStorage.removeItem(PASSKEY_PROBE_SESSION_KEY);
  } catch {
    /* Private mode can refuse storage. */
  }
}

export function readCachedPasskeyAvailability(): boolean | null {
  if (projectPasskeyEnabled != null) return projectPasskeyEnabled;
  return readSessionPasskeyProbe();
}

/** Cache a positive probe for the session. A cached "off" is never final, and sign-in always re-probes. */
export async function passkeysEnabledOnProject(options?: { fresh?: boolean }): Promise<boolean> {
  if (!options?.fresh) {
    const cached = readCachedPasskeyAvailability();
    if (cached === true) {
      projectPasskeyEnabled = true;
      return true;
    }
  } else {
    // Drop a stale "passkeys off" result from before the project setting flipped.
    if (readCachedPasskeyAvailability() === false) {
      projectPasskeyEnabled = null;
      try {
        sessionStorage.removeItem(PASSKEY_PROBE_SESSION_KEY);
      } catch {
        /* Private mode can refuse storage. */
      }
    }
  }
  if (projectPasskeyProbe) return projectPasskeyProbe;
  projectPasskeyProbe = (async () => {
    if (!webAuthnAvailable()) {
      writeSessionPasskeyProbe(false);
      return false;
    }
    const auth = supabase.auth as typeof supabase.auth & {
      passkey?: { startAuthentication?: () => Promise<{ error: AuthErrorLike | null }> };
    };
    if (!auth.passkey?.startAuthentication) {
      writeSessionPasskeyProbe(false);
      return false;
    }
    try {
      const result = await auth.passkey.startAuthentication();
      if (result.error && isPasskeyDisabled(result.error)) {
        writeSessionPasskeyProbe(false);
        return false;
      }
      writeSessionPasskeyProbe(true);
      return true;
    } catch (caught) {
      if (isPasskeyDisabled(caught)) {
        writeSessionPasskeyProbe(false);
        return false;
      }
      writeSessionPasskeyProbe(true);
      return true;
    }
  })().finally(() => {
    projectPasskeyProbe = null;
  });
  return projectPasskeyProbe;
}

export async function canOfferPasskeyUi(options?: { fresh?: boolean }): Promise<boolean> {
  if (!webAuthnAvailable()) return false;
  return passkeysEnabledOnProject(options);
}

function fromListItem(value: unknown): HomebookPasskey | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string' || !row.id) return null;
  return {
    id: row.id,
    friendlyName: typeof row.friendly_name === 'string' && row.friendly_name.trim()
      ? row.friendly_name.trim()
      : 'Passkey',
    createdAt: typeof row.created_at === 'string' ? row.created_at : '',
    lastUsedAt: typeof row.last_used_at === 'string' ? row.last_used_at : null,
  };
}

let passkeyListCache: HomebookPasskey[] | null = null;
let passkeyListInflight: Promise<HomebookPasskey[]> | null = null;

export function invalidateAccountPasskeyCache(): void {
  passkeyListCache = null;
}

export async function listAccountPasskeys(options?: { fresh?: boolean }): Promise<HomebookPasskey[]> {
  if (!options?.fresh && passkeyListCache) return passkeyListCache;
  if (passkeyListInflight) return passkeyListInflight;
  passkeyListInflight = (async () => {
    const auth = supabase.auth as typeof supabase.auth & {
      passkey?: { list?: () => Promise<{ data: unknown; error: AuthErrorLike | null }> };
    };
    if (!auth.passkey?.list) return [];
    const result = await auth.passkey.list();
    if (result.error) {
      if (isPasskeyDisabled(result.error)) return [];
      throw new Error(result.error.message || 'Could not load Face ID and passkeys.');
    }
    const rows = Array.isArray(result.data) ? result.data : [];
    const parsed = rows.map(fromListItem).filter((row): row is HomebookPasskey => Boolean(row));
    passkeyListCache = parsed;
    return parsed;
  })().finally(() => {
    passkeyListInflight = null;
  });
  return passkeyListInflight;
}

export async function accountHasPasskey(): Promise<boolean> {
  try {
    const rows = await listAccountPasskeys();
    return rows.length > 0;
  } catch {
    return false;
  }
}

export async function signInWithAccountPasskey(options?: {
  mediation?: CredentialMediationRequirement;
  signal?: AbortSignal;
}): Promise<{ ok: true } | { ok: false; cancelled: boolean; disabled: boolean; message: string | null }> {
  const auth = supabase.auth as typeof supabase.auth & {
    signInWithPasskey?: (credentials?: {
      options?: { mediation?: CredentialMediationRequirement; signal?: AbortSignal };
    }) => Promise<{ data: { session: unknown } | null; error: AuthErrorLike | null }>;
  };
  if (!auth.signInWithPasskey) {
    return { ok: false, cancelled: false, disabled: true, message: null };
  }
  const result = await auth.signInWithPasskey(
    options?.mediation || options?.signal
      ? { options: { mediation: options.mediation, signal: options.signal } }
      : undefined,
  );
  if (!result.error && result.data?.session) return { ok: true };
  if (isPasskeyDisabled(result.error)) {
    writeSessionPasskeyProbe(false);
    return { ok: false, cancelled: false, disabled: true, message: null };
  }
  if (isPasskeyCancelled(result.error)) {
    return { ok: false, cancelled: true, disabled: false, message: null };
  }
  return {
    ok: false,
    cancelled: false,
    disabled: false,
    message: passkeySignInErrorCopy(result.error),
  };
}

export async function registerAccountPasskey(): Promise<{ ok: true } | { ok: false; cancelled: boolean; message: string | null }> {
  const auth = supabase.auth as typeof supabase.auth & {
    registerPasskey?: () => Promise<{ data: unknown; error: AuthErrorLike | null }>;
  };
  if (!auth.registerPasskey) {
    return { ok: false, cancelled: false, message: 'Face ID sign-in is not available in this browser.' };
  }
  const result = await auth.registerPasskey();
  if (!result.error) {
    try {
      const { markPasskeyRegistered } = await import('./accountOnboarding');
      await markPasskeyRegistered();
    } catch {
      /* The passkey is saved with Auth. Other devices still hide the prompt after they list passkeys. */
    }
    rememberPasskeysChanged();
    return { ok: true };
  }
  if (isPasskeyCancelled(result.error)) return { ok: false, cancelled: true, message: null };
  return { ok: false, cancelled: false, message: passkeyRegisterErrorCopy(result.error) };
}

export async function renameAccountPasskey(passkeyId: string, friendlyName: string): Promise<void> {
  const trimmed = friendlyName.trim();
  if (!trimmed) throw new Error('Enter a name for this passkey.');
  if (trimmed.length > 120) throw new Error('Use 120 characters or fewer.');
  const auth = supabase.auth as typeof supabase.auth & {
    passkey?: { update?: (params: { passkeyId: string; friendlyName: string }) => Promise<{ error: AuthErrorLike | null }> };
  };
  if (!auth.passkey?.update) throw new Error('Face ID and passkeys are not available.');
  const result = await auth.passkey.update({ passkeyId, friendlyName: trimmed });
  if (result.error) throw new Error(result.error.message || 'Could not rename that passkey.');
  rememberPasskeysChanged();
}

export async function deleteAccountPasskey(passkeyId: string): Promise<void> {
  const auth = supabase.auth as typeof supabase.auth & {
    passkey?: { delete?: (params: { passkeyId: string }) => Promise<{ error: AuthErrorLike | null }> };
  };
  if (!auth.passkey?.delete) throw new Error('Face ID and passkeys are not available.');
  const result = await auth.passkey.delete({ passkeyId });
  if (result.error) throw new Error(result.error.message || 'Could not delete that passkey.');
  invalidateAccountPasskeyCache();
  try {
    const remaining = await listAccountPasskeys({ fresh: true });
    if (remaining.length === 0) {
      const { clearPasskeyRegistered } = await import('./accountOnboarding');
      await clearPasskeyRegistered();
    }
  } catch {
    /* The credential is already gone. The home prompt can use the live passkey list. */
  }
  rememberPasskeysChanged();
}

export function formatPasskeyWhen(value: string | null | undefined): string {
  if (!value) return 'Never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
