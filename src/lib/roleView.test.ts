import { describe, expect, it } from 'vitest';
import type { AccountHome } from './account';
import {
  accountHomeLabel,
  canManageHomeProviders,
  canShowRoleToggle,
  canToggleRoleSides,
  currentRoleSide,
  headerRoleLabel,
  homesForSide,
  accountHomeKey,
  findAccountHome,
  pickHomeForSide,
  roleSwitchPlan,
  readLastRoleHome,
  rememberRoleHome,
} from './roleView';

function home(partial: Partial<AccountHome> & Pick<AccountHome, 'id' | 'role'>): AccountHome {
  return {
    name: partial.name ?? partial.id,
    address: partial.address ?? '1 Main',
    sp_id: partial.sp_id ?? null,
    is_owner: partial.is_owner,
    recovery_key: partial.recovery_key ?? null,
    ...partial,
  };
}

describe('header role labels', () => {
  it('labels an invited co-owner identically as Owner', () => {
    expect(headerRoleLabel({ meta: { role: 'co_owner', isOwner: false, coOwner: true } })).toBe('Owner');
    expect(accountHomeLabel({ role: 'co_owner' })).toBe('Owner');
  });

  it('labels the owner and provider views from the open membership', () => {
    expect(headerRoleLabel({ meta: { role: 'customer', isOwner: true } })).toBe('Owner');
    expect(headerRoleLabel({ persona: 'provider', meta: { role: 'provider' } })).toBe('Provider');
    expect(headerRoleLabel({ demo: true, persona: 'customer' })).toBe('Owner');
  });

  it('does not call a household member an owner', () => {
    expect(headerRoleLabel({ meta: { role: 'customer', isOwner: false } })).toBe('Member');
    expect(accountHomeLabel({ role: 'customer', is_owner: false })).toBe('Member');
  });
});

describe('role toggle memberships', () => {
  const ownerHome = home({ id: 'home-owner', role: 'customer', is_owner: true, recovery_key: 'key' });
  const coOwnerHome = home({ id: 'home-co', role: 'co_owner', is_owner: false });
  const providerHome = home({ id: 'home-sp', role: 'provider', sp_id: 'sp-1' });

  it('still opens a real membership when the account already has both sides', () => {
    expect(canToggleRoleSides([ownerHome])).toBe(false);
    expect(canToggleRoleSides([providerHome])).toBe(false);
    expect(canToggleRoleSides([coOwnerHome, providerHome])).toBe(true);
    expect(canToggleRoleSides([ownerHome, providerHome])).toBe(true);
    expect(roleSwitchPlan([ownerHome, providerHome], 'provider')).toEqual({ kind: 'open', homes: [providerHome] });
    expect(roleSwitchPlan([ownerHome, providerHome], 'owner')).toEqual({ kind: 'open', homes: [ownerHome] });
  });

  it('shows the header toggle for a single-role account and does not invent the missing home', () => {
    expect(canShowRoleToggle()).toBe(true);
    expect(homesForSide([ownerHome, coOwnerHome], 'provider')).toEqual([]);
    expect(pickHomeForSide([ownerHome], 'provider')).toBeUndefined();
    expect(roleSwitchPlan([ownerHome], 'provider')).toEqual({ kind: 'unattached', side: 'provider' });
    expect(roleSwitchPlan([coOwnerHome], 'provider')).toEqual({ kind: 'unattached', side: 'provider' });
    expect(roleSwitchPlan([providerHome], 'owner')).toEqual({ kind: 'unattached', side: 'owner' });
  });

  it('lets the owner side manage providers and blocks that on the provider side', () => {
    expect(canManageHomeProviders({ persona: 'customer' })).toBe(true);
    expect(canManageHomeProviders({ persona: 'provider' })).toBe(false);
    expect(canManageHomeProviders({ persona: 'customer', unattached: true })).toBe(false);
    expect(canManageHomeProviders({ demo: true, persona: 'provider' })).toBe(true);
  });

  it('keeps both memberships when the same home is listed twice', () => {
    const dualCoOwner = home({ id: 'home-fulton', role: 'co_owner', is_owner: false, name: '130 Fulton St' });
    const dualProvider = home({ id: 'home-fulton', role: 'provider', sp_id: 'sp-ana', name: '130 Fulton St' });
    expect(accountHomeKey(dualCoOwner)).toBe('home-fulton:co_owner');
    expect(accountHomeKey(dualProvider)).toBe('home-fulton:provider');
    expect(findAccountHome([dualCoOwner, dualProvider], { id: 'home-fulton', role: 'provider' })).toEqual(dualProvider);
    expect(findAccountHome([dualCoOwner, dualProvider], { id: 'home-fulton', role: 'co_owner' })).toEqual(dualCoOwner);
    expect(homesForSide([dualCoOwner, dualProvider], 'owner')).toEqual([dualCoOwner]);
    expect(homesForSide([dualCoOwner, dualProvider], 'provider')).toEqual([dualProvider]);
  });

  it('returns to the last home used on that side', () => {
    const storage = memory();
    rememberRoleHome('provider', 'home-sp', storage);
    expect(readLastRoleHome('provider', storage)).toBe('home-sp');
    expect(pickHomeForSide([ownerHome, providerHome], 'provider', readLastRoleHome('provider', storage))?.id).toBe('home-sp');
    expect(currentRoleSide({ persona: 'provider', meta: { role: 'provider' } })).toBe('provider');
    expect(currentRoleSide({ persona: 'customer', meta: { role: 'co_owner' } })).toBe('owner');
  });
});

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}
