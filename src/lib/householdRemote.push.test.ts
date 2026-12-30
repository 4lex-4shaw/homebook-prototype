import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();

vi.mock('./supabaseClient', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
  },
}));

describe('home and member push profiles', () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: { ok: true }, error: null });
  });

  it('strips a blank phone before member_push', async () => {
    const { memberPush } = await import('./householdRemote');
    await memberPush('home-1', [], {
      name: 'Photo home',
      address: '1 Photo St',
      phone: '',
      updated_at: '2026-04-02T00:00:00.000Z',
    });
    expect(rpc).toHaveBeenCalledWith('member_push', {
      p_home_id: 'home-1',
      p_records: [],
      p_profile: {
        name: 'Photo home',
        address: '1 Photo St',
        updated_at: '2026-04-02T00:00:00.000Z',
      },
    });
    const payload = rpc.mock.calls[0]?.[1] as { p_profile: { phone?: string } };
    expect(payload.p_profile.phone).toBeUndefined();
    expect(JSON.stringify(payload.p_profile)).not.toContain('"phone":""');
  });

  it('returns refused record ids from member_push', async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true, refused: ['visit-new-gail'] }, error: null });
    const { memberPush } = await import('./householdRemote');
    await expect(memberPush('home-1', [], null)).resolves.toEqual(['visit-new-gail']);
  });

  it('strips a blank phone before home_push', async () => {
    const { homePush } = await import('./householdRemote');
    await homePush('recovery-key', [], {
      name: 'Photo home',
      address: '1 Photo St',
      phone: '   ',
      updated_at: '2026-04-02T00:00:00.000Z',
    });
    const payload = rpc.mock.calls[0]?.[1] as { p_profile: Record<string, unknown> };
    expect(payload.p_profile).toEqual({
      name: 'Photo home',
      address: '1 Photo St',
      updated_at: '2026-04-02T00:00:00.000Z',
    });
  });
});
