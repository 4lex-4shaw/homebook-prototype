import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const getSession = vi.fn();
const updateUser = vi.fn();
const rpc = vi.fn();

vi.mock('./supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      updateUser: (...args: unknown[]) => updateUser(...args),
    },
    rpc: (...args: unknown[]) => rpc(...args),
  },
}));

import { acceptInvites, resetAcceptInvitesGuard } from './account';
import { persistAccountContacts } from './signupContacts';
import { persistAccountPhone } from './signupPhone';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

describe('auth metadata writes and invite acceptance do not loop', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    getSession.mockReset();
    updateUser.mockReset();
    rpc.mockReset();
    resetAcceptInvitesGuard();
    updateUser.mockResolvedValue({ error: null });
    rpc.mockResolvedValue({ data: [], error: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetAcceptInvitesGuard();
  });

  it('skips updateUser when the signed-in metadata already has the same email and phone', async () => {
    getSession.mockResolvedValue({
      data: {
        session: {
          user: { user_metadata: { email: 'ana@example.com', phone: '9175550148' } },
        },
      },
    });
    await persistAccountContacts({ email: 'ana@example.com', phone: '9175550148' });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('does not re-fire accept_invites in a tight loop after USER_UPDATED', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'user-1' } } } });
    await acceptInvites();
    await acceptInvites();
    await acceptInvites();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('accept_invites');
  });

  it('still writes phone metadata once when the account does not have it yet', async () => {
    getSession.mockResolvedValue({
      data: { session: { user: { user_metadata: { email: 'ana@example.com' } } } },
    });
    await persistAccountPhone('9175550148');
    expect(updateUser).toHaveBeenCalledTimes(1);
    expect(updateUser).toHaveBeenCalledWith({ data: { phone: '9175550148' } });
  });

  it('reloads welcome homes on USER_UPDATED only when email confirmation changes', () => {
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    expect(welcome).toContain("if (event === 'USER_UPDATED')");
    expect(welcome).toContain('email_confirmed_at');
    expect(welcome).toContain('emailConfirmedRef.current === confirmed');
    expect(welcome).not.toContain("if (event === 'USER_UPDATED') return;");
    expect(welcome).toContain('await acceptInvites()');
  });
});
