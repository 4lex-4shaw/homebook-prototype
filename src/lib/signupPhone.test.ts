import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getSession = vi.fn();
const updateUser = vi.fn();

vi.mock('./supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      updateUser: (...args: unknown[]) => updateUser(...args),
    },
  },
}));

import {
  INVITE_NEEDS_PHONE_COPY,
  knownAccountPhone,
  persistAccountPhone,
  readSignupPhone,
  rememberSignupPhone,
  sessionAccountPhone,
  signupPhoneProblem,
} from './signupPhone';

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

describe('signup phone', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    getSession.mockReset();
    updateUser.mockReset();
    getSession.mockResolvedValue({ data: { session: null } });
    updateUser.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requires a real phone number at signup', () => {
    expect(signupPhoneProblem('')).toBe('Add your phone number.');
    expect(signupPhoneProblem('555')).toBe('That phone number looks short. Use at least 10 digits.');
    expect(signupPhoneProblem('50830829')).toBe('That phone number looks short. Use at least 10 digits.');
    expect(signupPhoneProblem('9174992203')).toBeNull();
  });

  it('stores the signup phone on this device immediately', () => {
    expect(rememberSignupPhone(' 917-499-2203 ')).toBe('917-499-2203');
    expect(readSignupPhone()).toBe('917-499-2203');
  });

  it('writes the phone onto the signed-in account as soon as a session exists', async () => {
    getSession.mockResolvedValue({
      data: { session: { user: { user_metadata: { email: 'alex.forshaw@gmail.com' } } } },
    });
    await expect(persistAccountPhone('9174992203')).resolves.toBe('9174992203');
    expect(updateUser).toHaveBeenCalledWith({ data: { phone: '9174992203' } });
    expect(readSignupPhone()).toBe('9174992203');
  });

  it('does not call updateUser again when the account already has the same phone', async () => {
    getSession.mockResolvedValue({
      data: { session: { user: { user_metadata: { phone: '9174992203' } } } },
    });
    await expect(persistAccountPhone('917-499-2203')).resolves.toBe('917-499-2203');
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('prefers a saved home phone, then the signup phone, then account metadata', () => {
    rememberSignupPhone('9174992203');
    expect(knownAccountPhone({ homePhone: '2125550184', metadata: { phone: '5083082958' } })).toBe('2125550184');
    expect(knownAccountPhone({ homePhone: '', metadata: { phone: '5083082958' } })).toBe('9174992203');
    localStorage.removeItem('homebook.signupPhone');
    expect(knownAccountPhone({ homePhone: '', metadata: { phone: '5083082958' } })).toBe('5083082958');
  });

  it('tells the invite flow the invite was not sent when the sender has no phone', () => {
    expect(INVITE_NEEDS_PHONE_COPY).toContain('The invite was not sent.');
  });

  it('resolves a confirmed Auth phone before metadata and hydrates the local key', async () => {
    getSession.mockResolvedValue({
      data: {
        session: {
          user: {
            phone: '19174992203',
            phone_confirmed_at: '2026-12-31T00:00:00Z',
            user_metadata: {},
          },
        },
      },
    });
    await expect(sessionAccountPhone()).resolves.toBe('19174992203');
    expect(readSignupPhone()).toBe('19174992203');
  });

  it('uses a metadata phone when Auth has no confirmed phone', async () => {
    getSession.mockResolvedValue({
      data: { session: { user: { user_metadata: { phone: '9175550148' } } } },
    });
    await expect(sessionAccountPhone()).resolves.toBe('9175550148');
  });
});
