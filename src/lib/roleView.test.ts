import { describe, expect, it } from 'vitest';
import type { AccountHome } from './account';
import {
  accountHomeLabel,
  canToggleRoleSides,
  currentRoleSide,
  headerRoleLabel,
  homesForSide,
  pickHomeForSide,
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
  it('keeps a co-owner labeled Co-Owner', () => {
    expect(headerRoleLabel({ meta: { role: 'co_owner', isOwner: false, coOwner: true } })).toBe('Co-Owner');
    expect(accountHomeLabel({ role: 'co_owner' })).toBe('Co-Owner');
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

  it('offers a toggle only when the account has both an owner-side home and a provider home', () => {
    expect(canToggleRoleSides([ownerHome])).toBe(false);
    expect(canToggleRoleSides([providerHome])).toBe(false);
    expect(canToggleRoleSides([coOwnerHome, providerHome])).toBe(true);
    expect(canToggleRoleSides([ownerHome, providerHome])).toBe(true);
  });

  it('does not invent a provider home for an owner-only account', () => {
    expect(homesForSide([ownerHome, coOwnerHome], 'provider')).toEqual([]);
    expect(pickHomeForSide([ownerHome], 'provider')).toBeUndefined();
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
