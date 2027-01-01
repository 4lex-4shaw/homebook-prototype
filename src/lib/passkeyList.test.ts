/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const list = vi.fn();

vi.mock('./supabaseClient', () => ({
  supabase: {
    auth: {
      passkey: {
        list: () => list(),
      },
    },
  },
}));

import {
  accountHasPasskey,
  invalidateAccountPasskeyCache,
  listAccountPasskeys,
  resetPasskeyAuthMemory,
} from './passkeyAuth';

describe('passkey list', () => {
  beforeEach(() => {
    list.mockReset();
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
});
