import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CO_OWNER_KEY,
  cancelLocalCoOwner,
  clearCoOwners,
  coOwnerInviteFromRemote,
  inviteCoOwner,
  pendingCoOwnersFromRemote,
  readCoOwners,
  writeCoOwners,
} from './coOwner';

const rpc = vi.fn();
const getSession = vi.fn();

vi.mock('./supabaseClient', () => ({
  supabase: {
    functions: { invoke: vi.fn() },
    rpc: (...args: unknown[]) => rpc(...args),
    auth: { getSession: (...args: unknown[]) => getSession(...args) },
  },
}));

vi.mock('./householdCache', () => ({
  readMeta: () => ({ homeId: 'home-1', key: 'k', name: 'Chelsea apartment', address: '412 West 22nd Street', phone: '', profileUpdatedAt: '', tombstones: [] }),
}));

import { listLiveCoOwnerInvites, revokeLiveCoOwnerInvite } from './inviteRemote';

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

describe('co-owner invite live sync', () => {
  beforeEach(() => {
    rpc.mockReset();
    getSession.mockReset();
    getSession.mockResolvedValue({ data: { session: { user: { id: 'user-1' } } } });
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('maps pending invites from list_co_owner_invites and drops stale localStorage rows', async () => {
    writeCoOwners([
      { id: 'stale-local', name: 'Deleted Invite', contact: 'gone@example.com', status: 'pending', createdAt: '2026-12-01T00:00:00.000Z' },
    ]);
    rpc.mockResolvedValue({
      data: [
        {
          id: 'live-1',
          name: 'Jamie Chen',
          contact: 'jamie@example.com',
          created_at: '2026-12-21T12:00:00.000Z',
          expires_at: '2027-01-04T12:00:00.000Z',
        },
      ],
      error: null,
    });

    const rows = await listLiveCoOwnerInvites();

    expect(rpc).toHaveBeenCalledWith('list_co_owner_invites', { p_home_id: 'home-1' });
    expect(rows).toEqual([
      {
        id: 'live-1',
        name: 'Jamie Chen',
        contact: 'jamie@example.com',
        status: 'pending',
        createdAt: '2026-12-21T12:00:00.000Z',
      },
    ]);
    expect(readCoOwners()).toEqual([]);
    expect(localStorage.getItem(CO_OWNER_KEY)).toBeNull();
  });

  it('clears leftover local co-owner invites even when the live list is empty', async () => {
    writeCoOwners([
      { id: 'stale-local', name: 'Old Invite', contact: 'old@example.com', status: 'pending', createdAt: '2026-12-01T00:00:00.000Z' },
    ]);
    rpc.mockResolvedValue({ data: [], error: null });

    await expect(listLiveCoOwnerInvites()).resolves.toEqual([]);
    expect(readCoOwners()).toEqual([]);
  });

  it('cancels a pending invite through revoke_co_owner_invite', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null });
    await revokeLiveCoOwnerInvite('live-1');
    expect(rpc).toHaveBeenCalledWith('revoke_co_owner_invite', { p_invite_id: 'live-1' });
  });

  it('keeps demo localStorage invites until they are cancelled locally', () => {
    const storage = memoryStorage();
    const created = inviteCoOwner({ name: 'Riley Chen', contact: 'riley@example.com' }, storage);
    expect(typeof created).not.toBe('string');
    expect(readCoOwners(storage)).toHaveLength(1);
    const remaining = cancelLocalCoOwner((created as { id: string }).id, storage);
    expect(remaining).toEqual([]);
    expect(readCoOwners(storage)).toEqual([]);
    writeCoOwners([{ id: 'keep', name: 'Keep', contact: 'keep@example.com', status: 'pending', createdAt: '2026-12-21T00:00:00.000Z' }], storage);
    clearCoOwners(storage);
    expect(readCoOwners(storage)).toEqual([]);
  });

  it('ignores remote rows that are missing an id', () => {
    expect(coOwnerInviteFromRemote({ name: 'No id' })).toBeNull();
    expect(pendingCoOwnersFromRemote([{ id: 'ok', name: 'Jamie Chen', contact: 'jamie@example.com', created_at: '2026-12-21T00:00:00.000Z' }, { name: 'skip' }])).toEqual([
      { id: 'ok', name: 'Jamie Chen', contact: 'jamie@example.com', status: 'pending', createdAt: '2026-12-21T00:00:00.000Z' },
    ]);
  });
});

describe('co-owner invite sync migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261221235500_co_owner_invite_sync.sql', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../components/CoOwnerPanel.tsx', import.meta.url), 'utf8');

  it('adds owner-only list and revoke RPCs for pending co-owner invites', () => {
    expect(sql).toContain('create or replace function public.list_co_owner_invites(p_home_id uuid)');
    expect(sql).toContain('create or replace function public.revoke_co_owner_invite(p_invite_id uuid)');
    expect(sql).toContain("set search_path = ''");
    expect(sql).toContain('household.caller_is_owner(p_home_id)');
    expect(sql).toContain('household.caller_is_owner(v_row.home_id)');
    expect(sql).toContain("role_label = 'co_owner'");
    expect(sql).toContain('accepted_at is null');
    expect(sql).toContain('revoked_at is null');
    expect(sql).toContain('expires_at > now()');
    expect(sql).toContain('order by i.created_at desc');
    expect(sql).toContain("'name', i.helper_name");
    expect(sql).toContain('set revoked_at = now()');
    expect(sql).toContain('grant execute on function public.list_co_owner_invites(uuid) to authenticated');
    expect(sql).toContain('grant execute on function public.revoke_co_owner_invite(uuid) to authenticated');
    expect(sql).not.toContain('token_hash');
  });

  it('loads signed-in invites from the live list and offers a one-line Cancel button', () => {
    expect(panel).toContain('listLiveCoOwnerInvites');
    expect(panel).toContain('revokeLiveCoOwnerInvite');
    expect(panel).toContain('Cancel');
    expect(panel).toContain('co-owner-cancel');
    expect(panel).toContain('demo ? readCoOwners() : []');
    expect(panel).toContain('loadLiveHomeOwners');
    expect(panel).toContain('watchForeground');
    expect(panel).toContain('notifyHomeOwnersChanged');
  });
});
