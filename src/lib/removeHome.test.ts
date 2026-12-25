import { describe, expect, it } from 'vitest';
import type { AccountHome } from './account';
import {
  homeRemovalConfirmLabel,
  homeRemovalCopy,
  homeRemovalKind,
  homeRemovalTitle,
  nextHomeAfterRemoval,
} from './removeHome';

function home(partial: Partial<AccountHome> & Pick<AccountHome, 'id' | 'role' | 'name'>): AccountHome {
  return {
    address: partial.address ?? partial.name,
    sp_id: partial.sp_id ?? null,
    recovery_key: partial.recovery_key ?? null,
    ...partial,
  };
}

describe('remove a home from the profile', () => {
  it('deletes a home the signed-in owner owns', () => {
    const owned = home({ id: 'home-1', role: 'customer', name: '130 Fulton St', is_owner: true, recovery_key: 'key' });
    expect(homeRemovalKind(owned)).toBe('delete');
    expect(homeRemovalTitle(owned)).toBe('Remove 130 Fulton St?');
    expect(homeRemovalCopy(owned)).toContain('permanently deletes 130 Fulton St');
    expect(homeRemovalConfirmLabel(owned)).toBe('Delete this home');
  });

  it('gives an invited owner the same delete capability as the first owner', () => {
    const coOwner = home({ id: 'home-2', role: 'co_owner', name: 'Shared loft', is_owner: false });
    expect(homeRemovalKind(coOwner)).toBe('delete');
    expect(homeRemovalCopy(coOwner)).toContain('permanently deletes Shared loft');
    expect(homeRemovalConfirmLabel(coOwner)).toBe('Delete this home');
  });

  it('lets a member or provider leave without deleting the home', () => {
    const member = home({ id: 'home-3', role: 'customer', name: 'Family house', is_owner: false });
    const provider = home({ id: 'home-4', role: 'provider', name: 'Client home', sp_id: 'sp-1' });
    for (const row of [member, provider]) {
      expect(homeRemovalKind(row)).toBe('leave');
      expect(homeRemovalCopy(row)).toContain(`removes ${row.name} from your profile`);
      expect(homeRemovalCopy(row)).toContain('stays for its owner');
      expect(homeRemovalConfirmLabel(row)).toBe('Leave this home');
    }
  });

  it('opens another home on the same role side after the open home is removed', () => {
    const remaining = [
      home({ id: 'home-keep', role: 'customer', name: '130 Fulton St', is_owner: true }),
      home({ id: 'home-job', role: 'provider', name: 'Client home', sp_id: 'sp-1' }),
    ];
    expect(nextHomeAfterRemoval(remaining, 'owner')?.id).toBe('home-keep');
    expect(nextHomeAfterRemoval(remaining, 'provider')?.id).toBe('home-job');
    expect(nextHomeAfterRemoval([], 'owner')).toBeUndefined();
  });
});
