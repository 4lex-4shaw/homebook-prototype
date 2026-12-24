import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { friendlyHomeError } from './household';
import { explainDatabaseError, threadNotice, type ThreadGate } from './homeMessages';
import { canToggleRoleSides, homesForSide, roleSwitchPlan } from './roleView';
import type { AccountHome } from './account';

const sql = readFileSync(
  new URL('../../supabase/migrations/20261224200000_provider_qr_join_and_messages.sql', import.meta.url),
  'utf8',
);
const invitePage = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
const thread = readFileSync(new URL('../components/blocks.tsx', import.meta.url), 'utf8');
const messages = readFileSync(new URL('./homeMessages.ts', import.meta.url), 'utf8');

const home = (partial: Partial<AccountHome> & Pick<AccountHome, 'id' | 'role'>): AccountHome => ({
  name: partial.name ?? partial.id,
  address: '130 Fulton St',
  sp_id: partial.sp_id ?? null,
  is_owner: partial.is_owner,
  recovery_key: null,
  ...partial,
});

describe('provider QR join and in-app messages', () => {
  it('keeps an owner or co-owner membership and adds a provider role on the same home', () => {
    expect(sql).toContain('create table if not exists household.provider_memberships');
    expect(sql).toContain('household.remember_provider_role');
    expect(sql).toContain('insert into household.provider_memberships');
    const accept = sql.slice(sql.indexOf('function public.accept_magic_invite'), sql.indexOf('function public.service_accept_co_owner_invite'));
    expect(accept).toContain('household.remember_provider_role');
    expect(accept).not.toContain('already home member');
    expect(accept).not.toContain('delete from household.memberships');
    const coOwner = sql.slice(sql.indexOf('function public.service_accept_co_owner_invite'), sql.indexOf('function public.provider_pull'));
    expect(coOwner).toContain("v_member.role = 'provider'");
    expect(coOwner).toContain('insert into household.provider_memberships');
  });

  it('lists both roles for the same home and opens Provider mode from the toggle', () => {
    expect(sql).toContain("'role', 'provider'");
    expect(sql).toContain('p_as_provider');
    expect(messages).toContain("p_as_provider: meta.role === 'provider'");
    const coOwnerHome = home({ id: 'home-1', role: 'co_owner', is_owner: false });
    const providerHome = home({ id: 'home-1', role: 'provider', sp_id: 'sp-ana' });
    expect(homesForSide([coOwnerHome, providerHome], 'provider')).toEqual([providerHome]);
    expect(canToggleRoleSides([coOwnerHome, providerHome])).toBe(true);
    expect(roleSwitchPlan([coOwnerHome, providerHome], 'provider')).toEqual({ kind: 'open', homes: [providerHome] });
  });

  it('lets a phone or QR invite store messages when the provider has no email', () => {
    const gate = sql.slice(sql.indexOf('function public.thread_gate'), sql.indexOf('function public.post_home_message'));
    const post = sql.slice(sql.indexOf('function public.post_home_message'), sql.indexOf('drop function if exists public.list_home_messages'));
    expect(gate).toContain('household.provider_has_helper_invite');
    expect(gate).toContain('household.provider_memberships');
    expect(post).toContain("p_role = 'provider'");
    expect(post).toContain('household.provider_has_helper_invite(v_home, p_sp_id)');
    expect(post).toContain("'thread-' || p_sp_id");
  });

  it('tells the sender why a message stayed on the device', () => {
    const gate = (code: ThreadGate['code']): ThreadGate => ({
      code,
      email: '',
      emailError: '',
      emailSent: false,
      member: false,
    });
    expect(threadNotice('Ana Banana', gate('no_email')).text).toMatch(/phone or QR invite/);
    expect(threadNotice('Ana Banana', gate('ok')).text).toMatch(/open the invite/);
    expect(explainDatabaseError('provider has no email')).toMatch(/phone or QR invite/);
    expect(friendlyHomeError('provider join failed')).toMatch(/could not join/);
    expect(thread).toContain('message.sendError');
    expect(invitePage).toContain('row.role === role');
    expect(invitePage).toContain("enterHelperHome('home')");
    expect(invitePage).toContain('invite-accept-error');
    const openHome = readFileSync(new URL('./householdContext.tsx', import.meta.url), 'utf8');
    expect(openHome).toContain('const wasOpen = alreadyOpen()');
    expect(openHome).toContain('finishOpen(wasOpen)');
  });
});
