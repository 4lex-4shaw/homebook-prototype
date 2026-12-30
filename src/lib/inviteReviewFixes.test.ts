import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { knownTrades } from '../components/ProviderProfileSetup';
import { tradeIdFromStored } from './providers';
import { inviteUrl, makeMagicInvite, saveMagicInvite, findMagicInvite } from './magicInvite';

const migration = readFileSync(new URL('../../supabase/migrations/20261230201000_owner_coowner_provider_invites.sql', import.meta.url), 'utf8');
const helperInvite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
const invitePerson = readFileSync(new URL('../pages/invitePerson.tsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const household = readFileSync(new URL('./householdContext.tsx', import.meta.url), 'utf8');
const ownerSetupGate = readFileSync(new URL('../components/OwnerSetupGate.tsx', import.meta.url), 'utf8');

describe('PR 277 review fixes', () => {
  it('sends a provider who accepts an Owner invite into owner home setup', () => {
    expect(migration).toContain('household.owner_setup_pending');
    expect(migration).toContain('needs_owner_setup');
    expect(migration).toContain('my_owner_setup_pending');
    expect(helperInvite).toContain('needsOwnerSetup');
    expect(helperInvite).toContain('closeHome()');
    expect(welcome).toContain('refreshOwnerSetupPending');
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

  it('checks owner setup at boot and home open, including realtime', () => {
    expect(app).toContain('OwnerSetupGate');
    expect(ownerSetupGate).toContain('refreshOwnerSetupPending');
    expect(ownerSetupGate).toContain("table: 'owner_setup_pending'");
    expect(ownerSetupGate).toContain('closeHome()');
    expect(household).toContain('refreshOwnerSetupPending');
    expect(household).toContain('Create your home first.');
    expect(welcome).toContain("table: 'owner_setup_pending'");
  });

  it('treats only an active provider identity as a provider caller', () => {
    const caller = migration.slice(
      migration.indexOf('create or replace function household.caller_is_provider()'),
      migration.indexOf('create or replace function household.caller_contact_phone()'),
    );
    expect(caller).toContain('provider_lacks_home_access');
    expect(caller).toContain("i.invite_kind = 'provider'");
    expect(caller).toContain('i.home_id is null');
    expect(caller).toContain('i.revoked_at is null');
    expect(caller).not.toContain('from household.provider_accounts');
  });

  it('uses only the caller account or profile phone for self-invite', () => {
    const phone = migration.slice(
      migration.indexOf('create or replace function household.caller_contact_phone()'),
      migration.indexOf('create or replace function household.caller_owns_home()'),
    );
    expect(phone).toContain('auth.users');
    expect(phone).toContain('raw_user_meta_data');
    expect(phone).toContain('provider_accounts');
    expect(phone).not.toContain('household.homes');
    expect(phone).not.toContain('h.phone');
  });

  it('clears owner setup only for a customer home membership', () => {
    const trigger = migration.slice(
      migration.indexOf('create or replace function household.clear_owner_setup_when_home_owned()'),
      migration.indexOf('create or replace function household.lock_invite_contacts'),
    );
    expect(trigger).toContain("if new.role = 'customer' then");
    expect(trigger).not.toContain("new.role in ('customer', 'co_owner')");
    expect(migration).toContain("and role = 'customer'");
    expect(welcome).toContain("home.role === 'customer'");
    expect(welcome).not.toContain("home.role === 'customer' || home.role === 'co_owner'");
  });

  it('locks invite contacts with the same normalized phone matching uses', () => {
    const lock = migration.slice(
      migration.indexOf('create or replace function household.lock_invite_contacts'),
      migration.indexOf('create or replace function public.create_magic_invite'),
    );
    expect(lock).toContain('household.normalize_phone_digits(p_phone)');
    expect(lock).not.toContain("regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g')");
  });

  it('keeps the owner setup gate off invite and password paths and retries a failed pending read', () => {
    expect(ownerSetupGate).toContain('INITIAL_SESSION');
    expect(ownerSetupGate).toContain('removeChannel');
    expect(ownerSetupGate).toContain('ownerSetupPathExempt');
    expect(ownerSetupGate).toContain('}, []);');
    const setup = readFileSync(new URL('./ownerSetup.ts', import.meta.url), 'utf8');
    expect(setup).toContain("root === 'provider-invite'");
    expect(setup).toContain("root === 'reset-password'");
    expect(setup).toContain("root === 'invite'");
    expect(setup).toContain('Retry a failed pending-setup read');
  });
});

