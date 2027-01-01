/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const list = vi.fn();
const signInWithPasskey = vi.fn();

vi.mock('./supabaseClient', () => ({
  supabase: {
    auth: {
      passkey: {
        list: () => list(),
      },
      signInWithPasskey: (credentials?: unknown) => signInWithPasskey(credentials),
    },
  },
}));

import {
  abortConditionalPasskeyRequest,
  accountHasPasskey,
  invalidateAccountPasskeyCache,
  listAccountPasskeys,
  resetPasskeyAuthMemory,
  startConditionalPasskeySignIn,
  stopConditionalPasskeySignIn,
} from './passkeyAuth';

describe('passkey list and conditional sign-in', () => {
  beforeEach(() => {
    list.mockReset();
    signInWithPasskey.mockReset();
    resetPasskeyAuthMemory();
    list.mockResolvedValue({
      data: [{ id: 'pk-1', friendly_name: 'iPhone', created_at: '2027-01-01T00:00:00Z', last_used_at: null }],
      error: null,
    });
  });

  afterEach(() => {
    resetPasskeyAuthMemory();
  });

  it('lists once for overlapping callers and reuses the cache', async () => {
    let release: (value: unknown) => void = () => undefined;
    list.mockImplementation(() => new Promise((resolve) => {
      release = resolve;
    }));
    const first = listAccountPasskeys();
    const second = accountHasPasskey();
    release({
      data: [{ id: 'pk-1', friendly_name: 'iPhone', created_at: '2027-01-01T00:00:00Z', last_used_at: null }],
      error: null,
    });
    await expect(first).resolves.toHaveLength(1);
    await expect(second).resolves.toBe(true);
    await expect(listAccountPasskeys()).resolves.toHaveLength(1);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('re-lists after the cache is invalidated', async () => {
    await listAccountPasskeys();
    invalidateAccountPasskeyCache();
    await listAccountPasskeys({ fresh: true });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('keeps one conditional request when two buttons start it', async () => {
    let release: (value: unknown) => void = () => undefined;
    signInWithPasskey.mockImplementation(() => new Promise((resolve) => {
      release = resolve;
    }));
    const first = startConditionalPasskeySignIn(Symbol('phone'));
    const second = startConditionalPasskeySignIn(Symbol('password'));
    expect(signInWithPasskey).toHaveBeenCalledTimes(1);
    release({ data: { session: { user: { id: 'user-1' } } }, error: null });
    await expect(first).resolves.toEqual({ ok: true });
    await expect(second).resolves.toEqual({ ok: true });
  });

  it('aborts the conditional request before a modal sign-in can start', async () => {
    signInWithPasskey.mockImplementation((credentials?: { options?: { signal?: AbortSignal } }) => (
      new Promise((resolve) => {
        credentials?.options?.signal?.addEventListener('abort', () => {
          resolve({ data: null, error: { name: 'AbortError', message: 'Ceremony aborted' } });
        });
      })
    ));
    const pending = startConditionalPasskeySignIn(Symbol('phone'));
    await abortConditionalPasskeyRequest();
    await expect(pending).resolves.toMatchObject({ ok: false, cancelled: true });
    stopConditionalPasskeySignIn();
  });
});
