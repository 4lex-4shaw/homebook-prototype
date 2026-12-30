import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { knownTrades } from '../components/ProviderProfileSetup';
import { tradeIdFromStored } from './providers';
import { inviteUrl, makeMagicInvite, saveMagicInvite, findMagicInvite } from './magicInvite';

const migration = readFileSync(new URL('../../supabase/migrations/20261230201000_owner_coowner_provider_invites.sql', import.meta.url), 'utf8');
const helperInvite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
const invitePerson = readFileSync(new URL('../pages/invitePerson.tsx', import.meta.url), 'utf8');

describe('PR 277 review fixes', () => {
  it('sends a provider who accepts an Owner invite into owner home setup', () => {
    expect(migration).toContain('household.owner_setup_pending');
    expect(migration).toContain('needs_owner_setup');
    expect(migration).toContain('my_owner_setup_pending');
    expect(helperInvite).toContain('needsOwnerSetup');
    expect(helperInvite).toContain('closeHome()');
    expect(welcome).toContain('myOwnerSetupPending');
    expect(welcome).toContain('needsOwnerHome');
    expect(welcome).toContain('!pendingOwnerSetup');
  });

  it('stores canonical provider kind ids and keeps an existing type', () => {
    expect(migration).toContain('household.invite_trade_id');
    expect(migration).toContain("coalesce(v_existing_trade, v_trade_id)");
    expect(migration).not.toContain("'trade', v_row.role_label");
    expect(tradeIdFromStored('Piano teacher')).toBe('piano_teacher');
    expect(tradeIdFromStored('piano_teacher')).toBe('piano_teacher');
    expect(knownTrades({ trade: 'Piano teacher', kinds: ['piano_teacher'] })).toEqual(['piano_teacher']);
    expect(knownTrades({ trade: 'cleaner', kinds: ['cleaner', 'piano_teacher'] })).toEqual(['cleaner', 'piano_teacher']);
  });

  it('closes sibling Owner and unattached Provider invites on accept', () => {
    expect(migration).toContain('household.close_sibling_account_invites');
    expect(migration).toContain("perform household.close_sibling_account_invites(v_row.id, 'owner'");
    expect(migration).toContain("perform household.close_sibling_account_invites(v_row.id, 'provider'");
    expect(migration).toContain('for update');
  });

  it('scopes pending account invites and refuses home invite revoke', () => {
    expect(migration).toContain("i.invite_kind in ('owner', 'provider')");
    expect(migration).toContain('i.home_id is null');
    expect(migration).toContain("v_row.invite_kind not in ('owner', 'provider')");
    expect(invitePerson).toContain('created_by=eq.');
  });

  it('locks co-owner accept in home-then-invite order', () => {
    const service = migration.slice(migration.indexOf('create or replace function public.service_accept_co_owner_invite'));
    const firstLock = service.indexOf('lock_home_for_event_decision');
    const firstForUpdate = service.indexOf('for update');
    expect(firstLock).toBeGreaterThan(-1);
    expect(firstForUpdate).toBeGreaterThan(firstLock);
  });

  it('revokes helper function execute from public roles and requires a provider caller', () => {
    expect(migration).toContain('revoke all on function household.invite_trade_ok(text) from public, anon, authenticated;');
    expect(migration).toContain('revoke all on function household.invite_trade_label(text) from public, anon, authenticated;');
    expect(migration).toContain('revoke all on function household.lock_invite_contacts(text, text) from public, anon, authenticated;');
    expect(migration).toContain('household.caller_is_provider()');
    expect(migration).toContain('You cannot invite yourself.');
    expect(migration).toContain('v_self_phone');
  });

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
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saves demo invites locally so the generated link can open them', () => {
    const invite = saveMagicInvite(makeMagicInvite({
      homeName: 'Homebook',
      address: '',
      helperName: 'Owner',
      role: 'owner',
      language: 'en',
      contact: 'new.owner@example.com',
      inviteKind: 'owner',
      inviteeEmail: 'new.owner@example.com',
      inviteePhone: '5083082958',
    }));
    expect(invite.token.startsWith('demo-owner')).toBe(false);
    expect(findMagicInvite(invite.token)?.inviteeEmail).toBe('new.owner@example.com');
    expect(inviteUrl(invite.token)).toContain(`#/invite/${invite.token}`);
    expect(invitePerson).toContain('saveMagicInvite');
    expect(invitePerson).not.toContain('demo-${kind}');
  });
});
