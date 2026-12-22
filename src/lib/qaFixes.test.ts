import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canTransferOrDelete, isHomeAdminMeta } from './coOwner';
import { shouldListJoinRequests } from './joinHome';
import { effective, isRelevant, splitPacket } from './packet';
import type { KbItem } from './types';

describe('Option A access notes & private note boundaries', () => {
  const privateAccess: KbItem = {
    id: 'kb-priv',
    title: 'Safe code',
    body: 'Combo 9988',
    category: 'apartment_access',
    audienceMode: 'override',
    audience: [],
    providerIds: [],
    images: [],
    createdAt: '2026-12-22T00:00:00.000Z',
  };

  it('keeps Only me notes out of provider packets', () => {
    expect(effective(privateAccess).audience).toEqual([]);
    expect(isRelevant(privateAccess, 'cleaner')).toBe(false);
    const packet = splitPacket([privateAccess], 'cleaner');
    expect(packet.specific).toEqual([]);
    expect(packet.universal).toEqual([]);
  });

  it('removes server-side note scrubbing in the new migration while keeping visit-window UI gating', () => {
    const sql = readFileSync(
      new URL('../../supabase/migrations/20261222170000_option_a_helper_provider_co_owner_parity.sql', import.meta.url),
      'utf8',
    );
    const homePush = sql.slice(sql.indexOf('function public.home_push'), sql.indexOf('function public.provider_pull'));
    const providerPull = sql.slice(sql.indexOf('function public.provider_pull'), sql.indexOf('function public.open_magic_invite'));
    expect(homePush).not.toContain('scrub_device_note');
    expect(providerPull).not.toContain('scrub_device_note');
    expect(providerPull).toContain('household.note_visible_to_provider');
  });
});

describe('Helper invite auto-creates provider & opens real home', () => {
  it('creates a provider record in MagicInviteSheet and avoids tryDemo for live helper invites', () => {
    const sheet = readFileSync(new URL('../components/MagicInviteSheet.tsx', import.meta.url), 'utf8');
    const invitePage = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
    const sql = readFileSync(
      new URL('../../supabase/migrations/20261222170000_option_a_helper_provider_co_owner_parity.sql', import.meta.url),
      'utf8',
    );
    expect(sheet).toContain('saveProvider');
    expect(sheet).toContain('ensureProviderOnServer');
    expect(sheet).toContain('spId: ensured.provider.id');
    expect(invitePage).toContain('enterHelperHome');
    expect(invitePage).toContain('openAccountHome(home)');
    const acceptSql = sql.slice(sql.indexOf('function public.accept_magic_invite'), sql.indexOf('function household.can_read_home_message'));
    expect(acceptSql).toContain('insert into household.memberships');
    expect(acceptSql).toContain("'provider'");
    expect(acceptSql).toContain('v_row.sp_id');
  });
});

describe('Co-owner full owner parity', () => {
  it('grants co-owners admin checks, join requests, and transfer/delete helpers', () => {
    expect(canTransferOrDelete('co_owner')).toBe(true);
    expect(isHomeAdminMeta({ key: '', homeId: 'home-1', role: 'co_owner', coOwner: true })).toBe(true);
    expect(isHomeAdminMeta({ key: '', homeId: 'home-1', role: 'provider' })).toBe(false);
    expect(shouldListJoinRequests({
      signedIn: true,
      role: 'co_owner',
      homeId: 'home-1',
      isOwner: false,
      ownedHomeIds: ['home-1'],
    })).toBe(true);
    expect(shouldListJoinRequests({
      signedIn: true,
      role: 'customer',
      homeId: 'home-1',
      isOwner: false,
      ownedHomeIds: ['home-1'],
    })).toBe(false);
  });

  it('updates messaging, Realtime, provider removal, co-owner management, join requests, transfer, and delete RPCs for co-owners', () => {
    const sql = readFileSync(
      new URL('../../supabase/migrations/20261222170000_option_a_helper_provider_co_owner_parity.sql', import.meta.url),
      'utf8',
    );
    expect(sql).toContain("m.role in ('customer', 'co_owner')");
    expect(sql).toContain("v_role in ('customer', 'co_owner') or m.sp_id = v_sp");
    expect(sql).toContain("v_role not in ('customer', 'co_owner')");
    expect(sql).toContain("case when v_role = 'co_owner' then 'customer' else v_role end");
    expect(sql).toContain('create or replace function public.remove_provider_by_home');
    expect(sql).toContain('create or replace function public.home_delete_by_id');
    expect(sql).not.toContain('caller_is_owner');
  });
});
