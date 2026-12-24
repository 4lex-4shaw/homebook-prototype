import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PENDING_INVITE_KEY,
  clearPendingInvite,
  inviteAuthRedirect,
  inviteTokenFromHash,
  inviteTokenFromText,
  isInvitePath,
  pendingInvitePath,
  readPendingInvite,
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

  it('reads a token from invite and short invite hashes', () => {
    expect(inviteTokenFromHash('#/invite/abc12345')).toBe('abc12345');
    expect(inviteTokenFromHash('#/i/abc12345')).toBe('abc12345');
    expect(inviteTokenFromHash('#/')).toBe('');
  });

  it('knows when the address already names an invite', () => {
    expect(isInvitePath('/invite/new-token')).toBe(true);
    expect(isInvitePath('/i/new-token')).toBe(true);
    expect(isInvitePath('/invite')).toBe(true);
    expect(isInvitePath('/')).toBe(false);
    expect(isInvitePath('/invite-hub')).toBe(false);
    expect(isInvitePath('/invite-qr')).toBe(false);
  });

  it('reads the token from a pasted invite message', () => {
    expect(inviteTokenFromText('Alex invited you.\nhttps://4lex-4shaw.github.io/homebook-prototype/#/invite/abc12345')).toBe('abc12345');
    expect(inviteTokenFromText('hello')).toBe('');
  });
});
