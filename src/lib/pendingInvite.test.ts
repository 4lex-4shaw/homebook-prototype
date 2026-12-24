import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PENDING_INVITE_KEY,
  clearPendingInvite,
  inviteAlreadyJoined,
  inviteAuthRedirect,
  inviteTokenFromHash,
  pendingInvitePath,
  readPendingInvite,
  rememberJoinedInvite,
  rememberPendingInvite,
} from './pendingInvite';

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

describe('pending invite token persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the invite token across sign-in and restores the invite path', () => {
    expect(rememberPendingInvite('  ana-token  ')).toBe('ana-token');
    expect(readPendingInvite()).toBe('ana-token');
    expect(localStorage.getItem(PENDING_INVITE_KEY)).toBe('ana-token');
    expect(pendingInvitePath()).toBe('/invite/ana-token');
    expect(inviteAuthRedirect('ana-token', 'https://example.test/homebook-prototype/')).toBe(
      'https://example.test/homebook-prototype/#/invite/ana-token',
    );
    clearPendingInvite();
    expect(readPendingInvite()).toBe('');
    expect(pendingInvitePath()).toBe('/invite');
  });

  it('remembers a finished invite so opening the home does not accept it again', () => {
    const session = memoryStorage();
    expect(rememberJoinedInvite('  qr-token  ', session)).toBe('qr-token');
    expect(inviteAlreadyJoined('qr-token', session)).toBe(true);
    expect(inviteAlreadyJoined('other-token', session)).toBe(false);
  });

  it('reads a token from invite and short invite hashes', () => {
    expect(inviteTokenFromHash('#/invite/abc12345')).toBe('abc12345');
    expect(inviteTokenFromHash('#/i/abc12345')).toBe('abc12345');
    expect(inviteTokenFromHash('#/')).toBe('');
  });
});
