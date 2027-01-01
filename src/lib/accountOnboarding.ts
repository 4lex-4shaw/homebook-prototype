import { listAccountHomes, sessionSignedIn, sessionUserId } from './account';
import { watchHomeTables, type HomeChannelHandle } from './homeRealtime';
import { supabase } from './supabaseClient';

export interface AccountOnboardingStatus {
  completed: boolean;
  hasMembership: boolean;
  hasProviderProfile: boolean;
  established: boolean;
  passkeyPromptDismissed: boolean;
  source: 'server' | 'fallback';
}

const EMPTY_STATUS: AccountOnboardingStatus = {
  completed: false,
  hasMembership: false,
  hasProviderProfile: false,
  established: false,
  passkeyPromptDismissed: false,
  source: 'fallback',
};

const FIRST_HOME_SESSION_KEY = 'homebook.firstHomeSession';

let cached: AccountOnboardingStatus | null = null;
let inflight: Promise<AccountOnboardingStatus> | null = null;
let firstHomeSession = false;
const listeners = new Set<(status: AccountOnboardingStatus) => void>();

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? value as Record<string, unknown> : null;
}

function fromServer(value: unknown): AccountOnboardingStatus | null {
  const row = asRecord(value);
  if (!row) return null;
  const hasMembership = row.has_membership === true;
  const hasProviderProfile = row.has_provider_profile === true;
  return {
    completed: row.completed === true,
    hasMembership,
    hasProviderProfile,
    established: row.established === true || hasMembership || hasProviderProfile,
    passkeyPromptDismissed: Boolean(row.passkey_prompt_dismissed_at),
    source: 'server',
  };
}

function emit(status: AccountOnboardingStatus): void {
  cached = status;
  for (const listener of listeners) listener(status);
}

export function rememberFirstHomeSession(): void {
  firstHomeSession = true;
  try {
    sessionStorage.setItem(FIRST_HOME_SESSION_KEY, '1');
  } catch {
    /* Private mode can refuse storage. Memory still covers this page lifetime. */
  }
}

export function firstHomeSessionActive(): boolean {
  if (firstHomeSession) return true;
  try {
    return sessionStorage.getItem(FIRST_HOME_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function resetAccountOnboardingMemory(): void {
  cached = null;
  inflight = null;
  firstHomeSession = false;
  try {
    sessionStorage.removeItem(FIRST_HOME_SESSION_KEY);
  } catch {
    /* Private mode can refuse storage. */
  }
}

export function readCachedAccountOnboarding(): AccountOnboardingStatus | null {
  return cached;
}

async function fallbackStatus(): Promise<AccountOnboardingStatus> {
  try {
    const homes = await listAccountHomes();
    const established = homes.length > 0;
    return {
      completed: established && !firstHomeSession,
      hasMembership: established,
      hasProviderProfile: false,
      established,
      passkeyPromptDismissed: false,
      source: 'fallback',
    };
  } catch {
    return { ...EMPTY_STATUS, completed: !firstHomeSession, established: !firstHomeSession };
  }
}

export async function loadAccountOnboarding(options?: { fresh?: boolean }): Promise<AccountOnboardingStatus> {
  if (!options?.fresh && cached) return cached;
  if (inflight) return inflight;
  inflight = (async () => {
    const signedIn = await sessionSignedIn();
    if (!signedIn) {
      const status = { ...EMPTY_STATUS };
      emit(status);
      return status;
    }
    const result = await supabase.rpc('my_account_onboarding');
    const parsed = !result.error ? fromServer(result.data) : null;
    const status = parsed ?? await fallbackStatus();
    emit(status);
    return status;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

export async function completeAccountOnboarding(): Promise<AccountOnboardingStatus> {
  const signedIn = await sessionSignedIn();
  if (!signedIn) {
    const status = { ...(cached ?? EMPTY_STATUS), completed: true };
    emit(status);
    return status;
  }
  const result = await supabase.rpc('complete_account_onboarding');
  const parsed = !result.error ? fromServer(result.data) : null;
  if (parsed) {
    emit(parsed);
    return parsed;
  }
  const status = {
    ...(cached ?? await fallbackStatus()),
    completed: true,
    source: cached?.source ?? 'fallback',
  };
  emit(status);
  return status;
}

export async function dismissPasskeyPrompt(): Promise<AccountOnboardingStatus> {
  const signedIn = await sessionSignedIn();
  if (!signedIn) {
    const status = { ...(cached ?? EMPTY_STATUS), passkeyPromptDismissed: true };
    emit(status);
    return status;
  }
  const result = await supabase.rpc('dismiss_passkey_prompt');
  const parsed = !result.error ? fromServer(result.data) : null;
  if (parsed) {
    emit(parsed);
    return parsed;
  }
  const status = {
    ...(cached ?? await fallbackStatus()),
    passkeyPromptDismissed: true,
    source: cached?.source ?? 'fallback',
  };
  emit(status);
  return status;
}

export function subscribeAccountOnboarding(listener: (status: AccountOnboardingStatus) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function watchAccountOnboarding(onChange: () => void): HomeChannelHandle {
  let handle: HomeChannelHandle = { unsubscribe: () => undefined };
  let stop = false;
  void sessionUserId().then((userId) => {
    if (stop || !userId) return;
    handle = watchHomeTables(`account-onboarding-${userId}`, [
      { table: 'account_onboarding', filter: `user_id=eq.${userId}` },
    ], onChange);
  });
  return {
    unsubscribe: () => {
      stop = true;
      handle.unsubscribe();
    },
  };
}

/** Returning accounts skip first-run. A brand-new owner still sees it until they finish or dismiss it. */
export function shouldShowAccountFirstRun(input: {
  demo: boolean;
  joinedExistingHome: boolean;
  localDismissed: boolean;
  localComplete: boolean;
  status: AccountOnboardingStatus | null;
  firstHomeSession?: boolean;
}): boolean {
  if (input.demo) return true;
  if (input.joinedExistingHome) return false;
  if (input.localDismissed || input.localComplete) return false;
  if (!input.status) return false;
  if (input.status.completed) return false;
  if (input.status.source === 'server') return true;
  if (input.firstHomeSession) return true;
  return !input.status.established;
}
