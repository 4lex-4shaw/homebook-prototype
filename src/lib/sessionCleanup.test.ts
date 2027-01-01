/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const signOut = vi.fn();
const removeAllChannels = vi.fn(async () => []);
const getSession = vi.fn();

vi.mock('./supabaseClient', async (original) => {
  const actual = await original<typeof import('./supabaseClient')>();
  return {
    ...actual,
    supabase: {
      ...actual.supabase,
      auth: {
        ...actual.supabase.auth,
        signOut: (...args: unknown[]) => signOut(...args),
        getSession: (...args: unknown[]) => getSession(...args),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      },
      removeAllChannels: () => removeAllChannels(),
    },
  };
});

import {
  clearSignedOutDevice,
  leftoverSignedInDeviceState,
  performSignOut,
  shouldAutoClearRevokedSession,
  signInAfterLogoutHref,
} from './sessionCleanup';
import { resetSignOutFlagForTests } from './signOutFlag';

const AUTH_KEY = 'sb-ffhmsxgqzmljpyyidfrz-auth-token';

function seedUserDevice(): void {
  localStorage.setItem(AUTH_KEY, JSON.stringify({ access_token: 'token' }));
  localStorage.setItem(`${AUTH_KEY}-code-verifier`, 'pkce');
  localStorage.setItem('homebook.mode', 'home');
  localStorage.setItem('homebook.home.meta.v1', JSON.stringify({ homeId: 'home-1', key: 'recovery', name: 'Home', address: '1 St', phone: '9175550100' }));
  localStorage.setItem('homebook.home.v1', JSON.stringify({ persona: 'customer' }));
  localStorage.setItem('homebook.home.v1:home-1:customer', JSON.stringify({ persona: 'customer' }));
  localStorage.setItem('homebook.sideMeta.v1', JSON.stringify({ owner: { homeId: 'home-1' } }));
  localStorage.setItem('homebook.pendingInvite.v1', 'invite-token');
  localStorage.setItem('homebook.pendingProviderInvite.v1', 'qr-token');
  localStorage.setItem('homebook.signupPhone', '9175550100');
  localStorage.setItem('homebook.signupRole', 'owner');
  localStorage.setItem('homebook.providerOnboardingDone', '1');
  localStorage.setItem('homebook.providerInviteSessions.v1', '[]');
  localStorage.setItem('homebook.personName.v1:user-1:home-1', 'Alex');
  localStorage.setItem('homebook.seenMessages.v1', '[]');
  localStorage.setItem('homebook.language', 'es');
  localStorage.setItem('homebook.feedback', 'off');
  localStorage.setItem('homebook.v1', '{"demo":true}');
  sessionStorage.setItem('homebook.lastRoute', '#/profile');
  sessionStorage.setItem('homebook.heldAuthCode', '{"code":"abc"}');
  sessionStorage.setItem('homebook.pendingRestore', '{"email":"a@b.c"}');
}

describe('signed-out device cleanup', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    signOut.mockReset();
    removeAllChannels.mockReset();
    getSession.mockReset();
    signOut.mockResolvedValue({ error: null });
    removeAllChannels.mockResolvedValue([]);
    seedUserDevice();
    resetSignOutFlagForTests();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetSignOutFlagForTests();
  });

  it('clears every per-user key, keeps device settings, and drops realtime channels', async () => {
    expect(leftoverSignedInDeviceState()).toBe(true);
    await clearSignedOutDevice();
    expect(localStorage.getItem(AUTH_KEY)).toBeNull();
    expect(localStorage.getItem(`${AUTH_KEY}-code-verifier`)).toBeNull();
    expect(localStorage.getItem('homebook.mode')).toBeNull();
    expect(localStorage.getItem('homebook.home.meta.v1')).toBeNull();
    expect(localStorage.getItem('homebook.home.v1')).toBeNull();
    expect(localStorage.getItem('homebook.home.v1:home-1:customer')).toBeNull();
    expect(localStorage.getItem('homebook.sideMeta.v1')).toBeNull();
    expect(localStorage.getItem('homebook.pendingInvite.v1')).toBeNull();
    expect(localStorage.getItem('homebook.pendingProviderInvite.v1')).toBeNull();
    expect(localStorage.getItem('homebook.signupPhone')).toBeNull();
    expect(localStorage.getItem('homebook.signupRole')).toBeNull();
    expect(localStorage.getItem('homebook.providerOnboardingDone')).toBeNull();
    expect(localStorage.getItem('homebook.providerInviteSessions.v1')).toBeNull();
    expect(localStorage.getItem('homebook.personName.v1:user-1:home-1')).toBeNull();
    expect(localStorage.getItem('homebook.seenMessages.v1')).toBeNull();
    expect(localStorage.getItem('homebook.language')).toBeNull();
    expect(sessionStorage.getItem('homebook.lastRoute')).toBeNull();
    expect(sessionStorage.getItem('homebook.heldAuthCode')).toBeNull();
    expect(sessionStorage.getItem('homebook.pendingRestore')).toBeNull();
    expect(localStorage.getItem('homebook.feedback')).toBe('off');
    expect(localStorage.getItem('homebook.v1')).toBe('{"demo":true}');
    expect(removeAllChannels).toHaveBeenCalled();
    expect(leftoverSignedInDeviceState()).toBe(false);
  });

  it('signs out this device with the local scope, then clears leftover state', async () => {
    await performSignOut('local');
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(localStorage.getItem('homebook.home.meta.v1')).toBeNull();
    expect(removeAllChannels).toHaveBeenCalled();
  });

  it('signs out every device with the global scope', async () => {
    await performSignOut('global');
    expect(signOut).toHaveBeenCalledWith({ scope: 'global' });
    expect(localStorage.getItem(AUTH_KEY)).toBeNull();
  });

  it('still clears this device when a global sign-out fails on the network', async () => {
    signOut.mockResolvedValue({ error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 } });
    await expect(performSignOut('global')).resolves.toMatchObject({
      warning: 'This device is signed out. Other devices weren’t signed out.',
    });
    expect(localStorage.getItem(AUTH_KEY)).toBeNull();
    expect(localStorage.getItem('homebook.home.meta.v1')).toBeNull();
  });

  it('returns to the sign-in screen after logout', () => {
    expect(signInAfterLogoutHref('/homebook-prototype/')).toBe('/homebook-prototype/?signin=1');
    expect(`${signInAfterLogoutHref('/homebook-prototype/')}#/?signin=1`).toContain('signin=1');
    const cleanup = readFileSync('src/lib/sessionCleanup.ts', 'utf8');
    expect(cleanup).toContain('__v=logout-');
  });

  it('does not treat a PKCE verifier or pending invite as leftover signed-in state', () => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem(`${AUTH_KEY}-code-verifier`, 'pkce');
    localStorage.setItem('homebook.pendingInvite.v1', 'invite-token');
    localStorage.setItem('homebook.pendingProviderInvite.v1', 'qr-token');
    expect(leftoverSignedInDeviceState()).toBe(false);
    expect(shouldAutoClearRevokedSession()).toBe(false);
  });

  it('clears invite tokens on automatic cleanup and keeps the verifier during an email-link exchange', async () => {
    localStorage.removeItem(AUTH_KEY);
    window.history.replaceState({}, '', '/homebook-prototype/?code=email-link');
    await clearSignedOutDevice();
    expect(localStorage.getItem(`${AUTH_KEY}-code-verifier`)).toBe('pkce');
    expect(localStorage.getItem('homebook.pendingInvite.v1')).toBeNull();
    expect(localStorage.getItem('homebook.pendingProviderInvite.v1')).toBeNull();
    expect(sessionStorage.getItem('homebook.pendingRestore')).toBeNull();
    expect(localStorage.getItem('homebook.home.meta.v1')).toBeNull();
  });

  it('lets sign-out refresh an expiring token before the fetch guard starts', async () => {
    const { installSignOutFetchGuard, isSigningOut } = await import('./signOutFlag');
    installSignOutFetchGuard();
    const seen: string[] = [];
    const original = window.fetch.bind(window);
    window.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      seen.push(url);
      if (isSigningOut() && url.includes('/auth/v1/token')) {
        throw new Error('token refresh was blocked');
      }
      return new Response('{}', { status: 200 });
    }) as typeof window.fetch;
    signOut.mockImplementation(async () => {
      await window.fetch('https://ffhmsxgqzmljpyyidfrz.supabase.co/auth/v1/token?grant_type=refresh_token');
      await window.fetch('https://ffhmsxgqzmljpyyidfrz.supabase.co/auth/v1/logout');
      return { error: null };
    });
    localStorage.setItem(AUTH_KEY, JSON.stringify({
      access_token: 'token',
      refresh_token: 'refresh',
      expires_at: Math.floor(Date.now() / 1000) + 30,
    }));
    await performSignOut('global');
    expect(seen.some((url) => url.includes('/auth/v1/token'))).toBe(true);
    expect(seen.some((url) => url.includes('/auth/v1/logout'))).toBe(true);
    window.fetch = original;
  });

  it('does not auto-clear while the stored session token is still present', () => {
    expect(localStorage.getItem(AUTH_KEY)).toContain('token');
    expect(shouldAutoClearRevokedSession()).toBe(false);
  });
});
