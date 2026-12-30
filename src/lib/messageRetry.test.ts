/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { writeMeta, writeMode } from './householdCache';
import type { Provider } from './types';

const rpc = vi.fn();
const getSession = vi.fn();

vi.mock('./supabaseClient', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    auth: { getSession: () => getSession() },
  },
}));

describe('ordinary message retry', () => {
  beforeEach(() => {
    rpc.mockReset();
    getSession.mockReset();
    localStorage.clear();
  });

  it('posts a msg- message on the next sync after one failed post', async () => {
    const { deliverUnsent, messageRetryWaitMs } = await import('./homeMessages');
    writeMode('home');
    writeMeta({
      key: 'home-key',
      homeId: 'home-oak',
      name: 'Oak House',
      address: '12 Oak Street',
      phone: '',
      profileUpdatedAt: '',
      tombstones: [],
      role: 'customer',
      isOwner: true,
    });
    getSession.mockResolvedValue({ data: { session: { user: { id: 'owner' } } } });
    let posts = 0;
    rpc.mockImplementation(async (name: string) => {
      if (name === 'thread_gate') return { data: { code: 'ok', member: true, email: 'riley@example.test' }, error: null };
      if (name === 'post_home_message') {
        posts += 1;
        if (posts === 1) return { data: null, error: { message: 'temporary failure' } };
        return { data: null, error: null };
      }
      return { data: null, error: null };
    });
    const provider = { id: 'sp-clean', name: 'Riley Chen' } as Provider;
    const message = {
      id: 'msg-retry-1',
      threadId: 'thread-sp-clean',
      from: 'customer' as const,
      body: 'Can you come Thursday?',
      createdAt: '2026-12-31T16:00:00.000Z',
      pending: true,
    };
    const first = await deliverUnsent({ provider, messages: [message] });
    expect(first.updates[0]?.pending).toBe(true);
    expect(posts).toBe(1);
    const held = await deliverUnsent({
      provider,
      messages: [{ ...message, pending: true, sendError: first.updates[0]?.sendError }],
    });
    expect(held.updates).toHaveLength(0);
    expect(posts).toBe(1);
    const started = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(started + messageRetryWaitMs(1));
    const second = await deliverUnsent({
      provider,
      messages: [{ ...message, pending: true, sendError: first.updates[0]?.sendError }],
    });
    expect(second.updates[0]?.pending).toBe(false);
    expect(posts).toBe(2);
    vi.restoreAllMocks();
  });
});
