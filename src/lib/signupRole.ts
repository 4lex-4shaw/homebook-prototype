import { clearSignupPhone } from './signupPhone';
import { authRedirectBase } from './supabaseClient';

export type SignupRole = 'owner' | 'sp';

const ROLE_KEY = 'homebook.signupRole';
const PROVIDER_READY_KEY = 'homebook.providerOnboardingDone';

function asRole(value: string | null | undefined): SignupRole | null {
  return value === 'sp' || value === 'owner' ? value : null;
}

function queryRole(): SignupRole | null {
  if (typeof window === 'undefined') return null;
  const search = new URLSearchParams(window.location.search);
  const hashQuery = window.location.hash.split('?')[1] ?? '';
  return asRole(search.get('signup')) ?? asRole(new URLSearchParams(hashQuery).get('signup'));
}

export function rememberSignupRole(role: SignupRole): void {
  try {
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Signup role is cached locally until the home opens. Native app should store onboarding role with the account.
    localStorage.setItem(ROLE_KEY, role);
  } catch {
    /* Private mode can refuse storage. The in-memory role still applies this session. */
  }
}

export function readSignupRole(): SignupRole | null {
  const fromUrl = queryRole();
  if (fromUrl) {
    rememberSignupRole(fromUrl);
    return fromUrl;
  }
  try {
    return asRole(localStorage.getItem(ROLE_KEY));
  } catch {
    return null;
  }
}

export function signupRedirect(role: SignupRole): string {
  const url = new URL(authRedirectBase());
  url.searchParams.set('signup', role);
  return url.toString();
}

export function rememberProviderOnboardingDone(): void {
  try {
    localStorage.setItem(PROVIDER_READY_KEY, '1');
  } catch {
    /* Private mode can refuse storage. */
  }
  void import('./accountOnboarding').then(({ completeAccountOnboarding }) => completeAccountOnboarding()).catch(() => undefined);
}

export function providerOnboardingDone(): boolean {
  try {
    return localStorage.getItem(PROVIDER_READY_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearSignupOnboarding(): void {
  try {
    localStorage.removeItem(ROLE_KEY);
    localStorage.removeItem(PROVIDER_READY_KEY);
    clearSignupPhone();
  } catch {
    /* Private mode can refuse storage. */
  }
}
