import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { joinedExistingHome } from './coOwner';
import { mergeHousehold, recordsFromState, type RemoteRecord } from './household';
import { homeRemovalConfirmLabel, homeRemovalKind } from './removeHome';
import { hideQuickSetupForJoinedHome, quickSetupComplete, quickSetupItems } from './quickSetup';
import type { AccountHome } from './account';

const OWNER_HOME: AccountHome = {
  id: 'home-1',
  name: 'Chelsea apartment',
  address: '412 West 22nd Street, Apt 4B',
  phone: '9175550148',
  role: 'customer',
  is_owner: true,
  recovery_key: 'owner-recovery-key',
};

const CO_OWNER_HOME: AccountHome = {
  ...OWNER_HOME,
  role: 'co_owner',
  is_owner: false,
  recovery_key: null,
};

function ownerRecords(): RemoteRecord[] {
  const state = {
    ...emptyHomeState(),
    providers: [{
      id: 'sp-maria',
      name: 'Maria Alvarez',
      kind: 'cleaner' as const,
      service: 'Cleaner',
      bio: '',
      rate: 45,
      durationMin: 120,
      venmo: '',
      zelle: '',
      phone: '',
      active: true,
      bookable: true,
      color: '#165B33',
      slotTemplates: [],
      updatedAt: '2026-12-22T01:00:00.000Z',
    }],
    items: [
      {
        id: 'note-wifi',
        title: 'Wi-Fi',
        body: 'Network Chelsea4B',
        category: 'wifi' as const,
        audienceMode: 'auto' as const,
        audience: ['all'] as Array<'all' | 'cleaner'>,
        images: [],
        createdAt: '2026-12-22T01:00:00.000Z',
        updatedAt: '2026-12-22T01:00:00.000Z',
      },
      {
        id: 'note-laundry',
        title: 'How to run the laundry',
        body: 'Use the delicate cycle.',
        category: 'laundry' as const,
        audienceMode: 'auto' as const,
        audience: ['cleaner'] as Array<'all' | 'cleaner'>,
        images: [],
        createdAt: '2026-12-22T01:00:00.000Z',
        updatedAt: '2026-12-22T01:00:00.000Z',
      },
    ],
    rooms: [{
      id: 'kitchen',
      label: 'Kitchen',
      category: 'kitchen' as const,
      photo: '',
      blurb: 'Espresso and dishwasher',
      hotspots: [],
      updatedAt: '2026-12-22T01:00:00.000Z',
    }],
    householdMembers: [{
      id: 'mem-freddy',
      kind: 'pet' as const,
      name: 'Freddy',
      detail: 'Golden retriever',
      updatedAt: '2026-12-22T01:00:00.000Z',
    }],
  };
  return recordsFromState(state, [], '2026-12-22T01:00:00.000Z').records;
}

describe('co-owner join skips owner onboarding', () => {
  it('treats a co-owner membership as an already started home', () => {
    expect(joinedExistingHome({ homeId: 'home-1', role: 'co_owner', coOwner: true })).toBe(true);
    expect(joinedExistingHome({ homeId: 'home-1', role: 'customer', isOwner: true } as never)).toBe(false);
    expect(joinedExistingHome({ homeId: null, role: 'co_owner', unattached: true })).toBe(false);
  });

  it('hides Quick Setup for a new co-owner even when this browser has no setup flags', () => {
    const items = quickSetupItems({ hasEntry: false, hasHelper: false, hasNote: false });
    expect(quickSetupComplete(items)).toBe(false);
    expect(hideQuickSetupForJoinedHome({
      demo: false,
      joinedExistingHome: true,
      dismissed: false,
      complete: false,
      visitedCount: 0,
    })).toBe(true);
    expect(hideQuickSetupForJoinedHome({
      demo: false,
      joinedExistingHome: false,
      dismissed: false,
      complete: false,
      visitedCount: 0,
    })).toBe(false);
  });

  it('rebuilds the inviting owner home from synced records on a fresh co-owner device', () => {
    const merged = mergeHousehold(emptyHomeState(), ownerRecords(), []);
    expect(merged.providers.map((row) => row.name)).toEqual(['Maria Alvarez']);
    expect(merged.items.map((row) => row.title).sort()).toEqual(['How to run the laundry', 'Wi-Fi']);
    expect(merged.rooms?.map((row) => row.label)).toEqual(['Kitchen']);
    expect(merged.householdMembers?.map((row) => row.name)).toEqual(['Freddy']);
  });

  it('gives an invited owner identical home deletion capabilities as the first owner', () => {
    expect(homeRemovalKind(OWNER_HOME)).toBe('delete');
    expect(homeRemovalKind(CO_OWNER_HOME)).toBe('delete');
    expect(homeRemovalConfirmLabel(CO_OWNER_HOME)).toBe('Delete this home');
  });

  it('keeps the joined co-owner on the invite success screen until they continue', () => {
    const invite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    const setup = readFileSync(new URL('../components/QuickSetup.tsx', import.meta.url), 'utf8');
    expect(invite).toContain('InviteJoinedSuccess');
    expect(invite).toContain('setJoinedHome(true)');
    expect(readFileSync(new URL('../components/InviteJoinedSuccess.tsx', import.meta.url), 'utf8')).toContain('invite-joined-continue');
    expect(welcome).toContain('creatingAccount && phoneReady && !homesLoading && (homes.length === 0 || needsOwnerHome) && !savedCustomerPhone(accountPhone)');
    expect(setup).toContain('joinedExistingHome(readMeta())');
    expect(setup).toContain('hideQuickSetupForJoinedHome');
    expect(setup).toContain('loadAccountOnboarding');
    expect(setup).toContain('completeAccountOnboarding');
  });
});
