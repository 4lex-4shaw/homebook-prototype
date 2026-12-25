import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { coOwnerFromRemote, coOwnersFromRemote, formatJoinedDate, helperInvitesFromRemote, pendingCoOwnersFromRemote } from './coOwner';
import { inviteFromRemote } from './inviteRemote';

describe('co-owner acceptance mapping', () => {
  it('keeps accepted co-owners separate from pending invites', () => {
    const pending = pendingCoOwnersFromRemote([
      { id: 'inv-1', name: 'Ana Forshaw', contact: '5083082958', created_at: '2026-12-22T00:30:19.000Z' },
    ]);
    const accepted = coOwnersFromRemote([
      {
        user_id: 'user-ana',
        name: 'Ana Forshaw',
        email: 'anapforshaw@gmail.com',
        contact: '5083082958',
        joined_at: '2026-12-22T01:00:00.000Z',
        role: 'co_owner',
      },
    ]);
    expect(pending).toEqual([
      { id: 'inv-1', name: 'Ana Forshaw', contact: '5083082958', status: 'pending', createdAt: '2026-12-22T00:30:19.000Z' },
    ]);
    expect(accepted[0]).toMatchObject({
      id: 'user-ana',
      userId: 'user-ana',
      name: 'Ana Forshaw',
      email: 'anapforshaw@gmail.com',
      status: 'active',
    });
    expect(coOwnerFromRemote({ name: 'No id' })).toBeNull();
    expect(helperInvitesFromRemote([
      { id: 'help-1', name: 'Maria Alvarez', contact: 'maria@example.com', role_label: 'Cleaner', created_at: '2026-12-21T00:00:00.000Z' },
    ])).toEqual([
      { id: 'help-1', name: 'Maria Alvarez', contact: 'maria@example.com', role: 'Cleaner', createdAt: '2026-12-21T00:00:00.000Z' },
    ]);
    expect(formatJoinedDate('2026-12-22T01:00:00.000Z')).toMatch(/Dec/);
  });

  it('treats an accepted remote invite as accepted instead of leaving it open', () => {
    const invite = inviteFromRemote('tok-accepted', {
      status: 'accepted',
      helper_name: 'Ana Forshaw',
      role_label: 'co_owner',
      language: 'en',
      home_name: 'Chelsea apartment',
      address: '412 West 22nd Street',
      contact: '5083082958',
      created_at: '2026-12-22T00:30:19.000Z',
      expires_at: '2027-01-05T00:30:19.000Z',
      accepted_at: '2026-12-22T01:00:00.000Z',
    });
    expect(invite?.acceptedAt).toBe('2026-12-22T01:00:00.000Z');
    expect(invite?.role).toBe('co_owner');
  });
});

describe('co-owner accept migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261222010713_co_owner_accept_and_list.sql', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../components/CoOwnerPanel.tsx', import.meta.url), 'utf8');
  const helpers = readFileSync(new URL('../components/HelperInvitesPanel.tsx', import.meta.url), 'utf8');

  it('requires sign-in, records accepted_by, and lists accepted co-owners', () => {
    expect(sql).toContain('add column if not exists accepted_by uuid');
    expect(sql).toContain("raise exception 'sign in first'");
    expect(sql).toContain('accepted_by = v_uid');
    expect(sql).toContain("v_status := case when v_row.accepted_at is not null then 'accepted' else 'open' end");
    expect(sql).toContain('create or replace function public.list_co_owners(p_home_id uuid)');
    expect(sql).toContain('create or replace function public.remove_co_owner(p_home_id uuid, p_user_id uuid)');
    expect(sql).toContain('create or replace function public.list_helper_invites(p_home_id uuid)');
    expect(sql).toContain('create or replace function public.accept_magic_invite(p_token text)');
    expect(sql).toContain("m.role = 'co_owner'");
    expect(sql).toContain("set search_path = ''");
    expect(sql).toContain('household.caller_is_home_admin(p_home_id)');
    expect(sql).toContain('household.caller_is_owner(p_home_id)');
    expect(sql).toContain('grant execute on function public.list_co_owners(uuid) to authenticated');
    expect(sql).toContain('grant execute on function public.remove_co_owner(uuid, uuid) to authenticated');
    expect(sql).toContain('revoke all on function public.list_co_owners(uuid) from public, anon');
    expect(sql).toContain("role_label is distinct from 'co_owner'");
    expect(sql).toContain('accepted_at is null');
  });

  it('joins a live co-owner invite after both email and phone are provided', () => {
    expect(page).toContain('rememberPendingInvite');
    expect(page).toContain('completeOneTapCoOwnerJoin');
    expect(page).toContain('co-owner-joining');
    expect(page).toContain('invite-retry-co-owner');
    expect(page).toContain('invite-email-input');
    expect(page).toContain('invite-phone-input');
    expect(page).not.toContain('co-owner-sign-in-required');
    expect(page).not.toContain('Sign in first, then accept this co-owner invite.');
  });

  it('shows accepted co-owners apart from pending invites and refreshes on return', () => {
    const owners = readFileSync(new URL('./homeOwners.ts', import.meta.url), 'utf8');
    expect(panel).toContain('loadLiveHomeOwners');
    expect(owners).toContain('listLiveCoOwners');
    expect(panel).toContain('listLiveCoOwnerInvites');
    expect(panel).toContain('watchForeground');
    expect(owners).toContain('visibilitychange');
    expect(panel).toContain('watchHomeOwnerMemberships');
    expect(panel).toContain('co-owner-accepted-list');
    expect(panel).toContain('co-owner-pending-list');
    expect(panel).toContain('Pending invites');
    expect(panel).toContain('Remove');
    expect(helpers).toContain('listOpenHelperInvites');
    expect(helpers).toContain('visibilitychange');
  });
});
