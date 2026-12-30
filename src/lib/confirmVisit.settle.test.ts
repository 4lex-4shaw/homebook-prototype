import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { State } from './types';

const rpc = vi.fn();

vi.mock('./supabaseClient', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
  },
}));

describe('settleConfirmations', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('keeps checking later visits when one confirmation check fails', async () => {
    const { settleConfirmations } = await import('./confirmVisit');
    rpc.mockImplementation(async (_name: string, args: { p_token?: string }) => {
      if (args.p_token === 'bad-token') return { data: null, error: { message: 'too many requests' } };
      if (args.p_token === 'good-token') return { data: 'yes', error: null };
      return { data: 'pending', error: null };
    });
    const state = {
      visits: [
        {
          id: 'visit-bad',
          status: 'awaiting',
          confirmToken: 'bad-token',
          confirmSummary: 'Bad visit',
        },
        {
          id: 'visit-good',
          status: 'awaiting',
          confirmToken: 'good-token',
          confirmSummary: 'Good visit',
        },
      ],
      appointments: [],
    } as unknown as State;

    const settled = await settleConfirmations('home-key', state);
    expect(settled.error).toMatch(/too many requests/i);
    expect(settled.state.visits.find((visit) => visit.id === 'visit-good')?.status).toBe('scheduled');
    expect(rpc).toHaveBeenCalledTimes(2);
  }, 20_000);
});
