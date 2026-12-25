import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getSession = vi.fn();
const getUser = vi.fn();
const signOut = vi.fn();

vi.mock('./supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      getUser: (...args: unknown[]) => getUser(...args),
      signOut: (...args: unknown[]) => signOut(...args),
    },
  },
}));

vi.mock('./account', () => ({
  forgetAccountHomesCache: vi.fn(),
}));

vi.mock('./householdCache', () => ({
  clearDeviceHome: vi.fn(),
}));

import { clearDeviceHome } from './householdCache';
import { forgetAccountHomesCache } from './account';
import { clearStaleDeletedUserSession, deletedAuthUserError } from './staleSession';

describe('stale deleted-user session cleanup', () => {
  beforeEach(() => {
    getSession.mockReset();
    getUser.mockReset();
    signOut.mockReset();
    vi.mocked(forgetAccountHomesCache).mockReset();
    vi.mocked(clearDeviceHome).mockReset();
    signOut.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('recognizes the production deleted-user JWT errors', () => {
    expect(deletedAuthUserError({ status: 403, message: 'User from sub claim in JWT does not exist' })).toBe(true);
    expect(deletedAuthUserError({ code: 'user_not_found', message: 'User not found' })).toBe(true);
    expect(deletedAuthUserError({ status: 401, message: 'Invalid JWT' })).toBe(false);
    expect(deletedAuthUserError(null)).toBe(false);
  });

  it('clears a local session when the auth user was deleted', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'stale-jwt', user: { id: 'gone' } } } });
    getUser.mockResolvedValue({
      data: { user: null },
      error: { status: 403, message: 'User from sub claim in JWT does not exist' },
    });
    await expect(clearStaleDeletedUserSession()).resolves.toBe(true);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(forgetAccountHomesCache).toHaveBeenCalled();
    expect(clearDeviceHome).toHaveBeenCalled();
  });

  it('leaves a live session and a signed-out browser alone', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    await expect(clearStaleDeletedUserSession()).resolves.toBe(false);
    expect(getUser).not.toHaveBeenCalled();

    getSession.mockResolvedValue({ data: { session: { access_token: 'live', user: { id: 'user-1' } } } });
    getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    await expect(clearStaleDeletedUserSession()).resolves.toBe(false);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('does not sign out when getUser fails for a network error', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'live', user: { id: 'user-1' } } } });
    getUser.mockResolvedValue({ data: { user: null }, error: { message: 'Failed to fetch' } });
    await expect(clearStaleDeletedUserSession()).resolves.toBe(false);
    expect(signOut).not.toHaveBeenCalled();
  });
});
