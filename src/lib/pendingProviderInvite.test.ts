import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearPendingProviderInviteIf,
  readPendingProviderInvite,
  rememberPendingProviderInvite,
} from './pendingProviderInvite';

describe('pending provider invite token', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
      removeItem: (key: string) => {
        data.delete(key);
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('clears a saved QR token only when it is still the token that was checked', () => {
    rememberPendingProviderInvite('oldtoken');
    rememberPendingProviderInvite('newtoken');
    expect(clearPendingProviderInviteIf('oldtoken')).toBe(false);
    expect(readPendingProviderInvite()).toBe('newtoken');
    expect(clearPendingProviderInviteIf('newtoken')).toBe(true);
    expect(readPendingProviderInvite()).toBe('');
  });
});
