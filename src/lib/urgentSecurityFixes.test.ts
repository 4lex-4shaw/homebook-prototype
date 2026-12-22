import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeVendorPass, mergeListedVendorPasses, readVendorPasses, saveVendorPass } from './vendorPass';

const rpc = vi.fn();
const getSession = vi.fn();

vi.mock('./supabaseClient', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    auth: { getSession: (...args: unknown[]) => getSession(...args) },
    functions: { invoke: vi.fn() },
  },
}));

vi.mock('./householdCache', () => ({
  readMeta: () => ({ homeId: 'home-1', key: 'k', name: 'Home', address: '1 Main', phone: '', profileUpdatedAt: '', tombstones: [] }),
}));

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe('urgent security migrations', () => {
  it('replaces member_push without schema-qualifying COALESCE', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261222190000_member_push_coalesce_fix.sql', import.meta.url), 'utf8');
    expect(sql).toContain('create or replace function public.member_push');
    expect(sql).toContain("btrim(coalesce(p_profile->>'phone', ''))");
    expect(sql).not.toMatch(/pg_catalog\.coalesce\s*\(/);
    expect(sql).toContain('Apply after merge');
  });

  it('revokes magic invites and refuses removed helpers on accept', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261222190100_revoke_removed_helper_invites.sql', import.meta.url), 'utf8');
    expect(sql).toContain('function public.remove_provider');
    expect(sql).toContain('household.revoke_helper_invites');
    expect(sql).toContain('household.provider_is_removed');
    expect(sql).toContain("raise exception 'invite ended'");
    expect(sql).toContain('function public.remove_provider_by_home');
    expect(sql).toContain('Apply after 20261222190000_member_push_coalesce_fix.sql');
  });

  it('lists guest passes and revokes by token when the local id is missing', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261222190200_vendor_pass_list_revoke.sql', import.meta.url), 'utf8');
    expect(sql).toContain('function public.list_vendor_passes');
    expect(sql).toContain('function public.revoke_vendor_pass_by_token');
    expect(sql).toContain('household.caller_is_home_admin');
    expect(sql).toContain('Apply after 20261222190100_revoke_removed_helper_invites.sql');
  });
});

describe('guest pass local merge', () => {
  it('keeps the pass id when a later open omits it', () => {
    const storage = memoryStorage();
    saveVendorPass(makeVendorPass({
      token: 'tok-1',
      id: 'pass-1',
      homeName: 'Home',
      vendorName: 'Luis',
      purpose: 'Sink',
      startsAt: '2026-12-22T13:00:00.000Z',
      endsAt: '2026-12-22T17:00:00.000Z',
      entryNotes: [],
      taskNote: null,
    }), storage);
    const opened = saveVendorPass(makeVendorPass({
      token: 'tok-1',
      homeName: 'Home',
      vendorName: 'Luis',
      purpose: 'Sink',
      startsAt: '2026-12-22T13:00:00.000Z',
      endsAt: '2026-12-22T17:00:00.000Z',
      entryNotes: [{ id: 'door', title: 'Door', body: 'Code 1111' }],
      taskNote: null,
    }), storage);
    expect(opened.id).toBe('pass-1');
    expect(readVendorPasses(storage)[0]?.id).toBe('pass-1');
  });

  it('lists a server pass on a device that never created it', () => {
    const storage = memoryStorage();
    const listed = mergeListedVendorPasses([{
      token: '',
      id: 'pass-2',
      homeName: 'Home',
      vendorName: 'Pat',
      purpose: 'Visit',
      startsAt: '2026-12-22T13:00:00.000Z',
      endsAt: '2026-12-22T17:00:00.000Z',
      entryNotes: [],
      taskNote: null,
    }], storage);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe('pass-2');
  });
});

describe('live guest pass revoke', () => {
  beforeEach(() => {
    rpc.mockReset();
    getSession.mockReset();
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('revokes by token when the pass id was dropped', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null });
    const { revokeLiveVendorPass } = await import('./inviteRemote');
    await revokeLiveVendorPass({ token: 'share-token-1' });
    expect(rpc).toHaveBeenCalledWith('revoke_vendor_pass_by_token', { p_home_id: 'home-1', p_token: 'share-token-1' });
  });
});

describe('removed helper invite client', () => {
  it('does not reopen a live invite from local cache after the server says it ended', () => {
    const page = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
    expect(page).toContain('setInvite(remote)');
    expect(page).not.toContain('setInvite(remote ?? findMagicInvite(token))');
  });

  it('waits for the server before saying a guest pass is off', () => {
    const page = readFileSync(new URL('../pages/vendorPass.tsx', import.meta.url), 'utf8');
    expect(page).toContain('revokeLiveVendorPass({ id: pass.id, token: pass.token })');
    expect(page).toContain('listLiveVendorPasses');
    expect(page).not.toContain('void revokeLiveVendorPass(pass.id).catch(() => undefined)');
  });
});
