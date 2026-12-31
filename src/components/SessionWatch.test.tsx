/** @vitest-environment jsdom */
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionWatch } from './SessionWatch';
import { resetSignOutFlagForTests } from '../lib/signOutFlag';

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  listener: null as ((event: string, session: unknown) => void) | null,
}));
const handleRemoteSignOut = vi.fn(async () => undefined);
const goToSignInAfterLogout = vi.fn();

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => auth.getSession(...args),
      onAuthStateChange: (listener: (event: string, session: unknown) => void) => {
        auth.listener = listener;
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
    },
  },
}));

vi.mock('../lib/sessionCleanup', async (original) => {
  const actual = await original<typeof import('../lib/sessionCleanup')>();
  return {
    ...actual,
    handleRemoteSignOut: () => handleRemoteSignOut(),
    goToSignInAfterLogout: () => goToSignInAfterLogout(),
  };
});

const AUTH_KEY = 'sb-ffhmsxgqzmljpyyidfrz-auth-token';

function seedHome(): void {
  localStorage.setItem(AUTH_KEY, JSON.stringify({ access_token: 'token' }));
  localStorage.setItem('homebook.mode', 'home');
  localStorage.setItem('homebook.home.meta.v1', JSON.stringify({ homeId: 'home-1', key: 'recovery', name: 'Home' }));
  localStorage.setItem('homebook.home.v1', JSON.stringify({ persona: 'customer', note: 'unsynced' }));
}

describe('SessionWatch', () => {
  beforeEach(() => {
    localStorage.clear();
    auth.getSession.mockReset();
    handleRemoteSignOut.mockReset();
    goToSignInAfterLogout.mockReset();
    handleRemoteSignOut.mockResolvedValue(undefined);
    auth.listener = null;
    resetSignOutFlagForTests();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    seedHome();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    resetSignOutFlagForTests();
    window.history.replaceState({}, '', '/');
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  });

  it('keeps home data when a refresh fails offline', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    auth.getSession.mockResolvedValue({ data: { session: null }, error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 } });
    render(<SessionWatch />);
    auth.listener?.('INITIAL_SESSION', null);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handleRemoteSignOut).not.toHaveBeenCalled();
    expect(goToSignInAfterLogout).not.toHaveBeenCalled();
    expect(localStorage.getItem('homebook.home.v1')).toContain('unsynced');
    expect(localStorage.getItem(AUTH_KEY)).toContain('token');
  });

  it('keeps home data when getSession throws a network error', async () => {
    auth.getSession.mockRejectedValue(Object.assign(new Error('Failed to fetch'), { name: 'AuthRetryableFetchError', status: 0 }));
    render(<SessionWatch />);
    await waitFor(() => {
      expect(auth.getSession).toHaveBeenCalled();
    });
    expect(handleRemoteSignOut).not.toHaveBeenCalled();
    expect(localStorage.getItem('homebook.home.meta.v1')).toContain('home-1');
  });

  it('skips leftover cleanup while an email-link exchange is in flight', async () => {
    localStorage.removeItem(AUTH_KEY);
    localStorage.setItem(`${AUTH_KEY}-code-verifier`, 'pkce');
    window.history.replaceState({}, '', '/homebook-prototype/?code=email-link');
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    render(<SessionWatch />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handleRemoteSignOut).not.toHaveBeenCalled();
    expect(localStorage.getItem('homebook.home.meta.v1')).toContain('home-1');
  });

  it('clears the device after a revoked session', async () => {
    localStorage.removeItem(AUTH_KEY);
    auth.getSession.mockResolvedValue({
      data: { session: null },
      error: { name: 'AuthApiError', status: 401, code: 'refresh_token_not_found', message: 'Invalid Refresh Token' },
    });
    render(<SessionWatch />);
    auth.listener?.('SIGNED_OUT', null);
    await waitFor(() => {
      expect(handleRemoteSignOut).toHaveBeenCalled();
    });
    expect(goToSignInAfterLogout).toHaveBeenCalled();
  });
});
