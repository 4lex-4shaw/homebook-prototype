import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberPendingProviderInvite, readPendingProviderInvite } from './pendingProviderInvite';
import {
  clearEndedSavedProviderInvite,
  peekSavedProviderInvite,
  resetPeekedProviderInvites,
} from './pendingProviderInviteCheck';

const peek = vi.hoisted(() => vi.fn());

vi.mock('./providerInviteSessionRemote', () => ({
  peekProviderInviteCheck: peek,
}));

describe('saved provider QR peek cache', () => {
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
    resetPeekedProviderInvites();
    peek.mockReset();
    rememberPendingProviderInvite('expiredqrtoken');
  });

  afterEach(() => {
    resetPeekedProviderInvites();
    vi.unstubAllGlobals();
  });

  it('makes a second startup caller wait for the in-flight expired peek', async () => {
    let finish: (value: unknown) => void = () => undefined;
    peek.mockImplementation(() => new Promise((resolve) => {
      finish = resolve;
    }));

    const first = peekSavedProviderInvite('expiredqrtoken');
    const second = peekSavedProviderInvite('expiredqrtoken');
    expect(peek).toHaveBeenCalledTimes(1);

    finish({
      token: 'expiredqrtoken',
      valid: false,
      ended: true,
      expiresAt: Date.now() - 1000,
      checkedAt: Date.now(),
      networkError: false,
    });

    await expect(first).resolves.toMatchObject({ ended: true, valid: false });
    await expect(second).resolves.toMatchObject({ ended: true, valid: false });
    await clearEndedSavedProviderInvite();
    expect(readPendingProviderInvite()).toBe('');
  });

  it('does not cache a network error and rechecks after backoff', async () => {
    peek
      .mockResolvedValueOnce({
        token: 'expiredqrtoken',
        valid: false,
        ended: false,
        expiresAt: null,
        checkedAt: Date.now(),
        networkError: true,
      })
      .mockResolvedValueOnce({
        token: 'expiredqrtoken',
        valid: true,
        ended: false,
        expiresAt: Date.now() + 60_000,
        checkedAt: Date.now(),
        networkError: false,
      });

    await expect(peekSavedProviderInvite('expiredqrtoken')).resolves.toMatchObject({
      networkError: true,
      valid: false,
    });
    await expect(peekSavedProviderInvite('expiredqrtoken')).resolves.toMatchObject({
      networkError: true,
      valid: false,
    });
    expect(peek).toHaveBeenCalledTimes(1);

    await new Promise((resolve) => setTimeout(resolve, 1100));
    await expect(peekSavedProviderInvite('expiredqrtoken')).resolves.toMatchObject({
      valid: true,
      ended: false,
      networkError: false,
    });
    expect(peek).toHaveBeenCalledTimes(2);
  });
});
