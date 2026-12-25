/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeMeta } from './householdCache';

const listLiveCoOwners = vi.fn();
const sessionUserId = vi.fn();
const listHomeMembers = vi.fn();

vi.mock('./inviteRemote', () => ({
  listLiveCoOwners: () => listLiveCoOwners(),
  sessionUserId: () => sessionUserId(),
}));

vi.mock('./joinHome', () => ({
  listHomeMembers: (homeId: string) => listHomeMembers(homeId),
}));

vi.mock('./supabaseClient', () => ({
  supabase: {
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn(),
    })),
    removeChannel: vi.fn(),
  },
}));

import { loadLiveHomeOwners } from './homeOwners';

describe('loadLiveHomeOwners', () => {
  beforeEach(() => {
    listLiveCoOwners.mockReset();
    sessionUserId.mockReset();
    listHomeMembers.mockReset();
    localStorage.clear();
    writeMeta({
      key: 'owner-key',
      homeId: 'home-chelsea',
      name: 'Chelsea apartment',
      address: '412 West 22nd Street',
      phone: '9175550148',
      profileUpdatedAt: '2026-12-25T00:00:00.000Z',
      tombstones: [],
      role: 'customer',
      isOwner: true,
    });
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('counts the primary owner together with accepted co-owners for the open home', async () => {
    sessionUserId.mockResolvedValue('user-alex');
    listHomeMembers.mockResolvedValue([
      { user_id: 'user-alex', email: 'alex@chen.io', is_owner: true, created_at: '2026-11-01T00:00:00.000Z' },
      { user_id: 'user-sarah', email: 'sarah@chen.io', is_owner: false, created_at: '2026-12-01T00:00:00.000Z' },
    ]);
    listLiveCoOwners.mockResolvedValue([
      { id: 'user-sarah', userId: 'user-sarah', name: 'Sarah Chen', contact: 'sarah@chen.io', email: 'sarah@chen.io', status: 'active', createdAt: '2026-12-01T00:00:00.000Z' },
    ]);

    const owners = await loadLiveHomeOwners({ phone: '9175550148' });
    expect(listHomeMembers).toHaveBeenCalledWith('home-chelsea');
    expect(owners).toHaveLength(2);
    expect(owners.map((row) => row.userId)).toEqual(['user-alex', 'user-sarah']);
  });

  it('loads the member list for whichever home is currently open', async () => {
    writeMeta({
      key: 'fulton-key',
      homeId: 'home-fulton',
      name: '130 Fulton St',
      address: '130 Fulton St',
      phone: '9175550148',
      profileUpdatedAt: '2026-12-25T00:00:00.000Z',
      tombstones: [],
      role: 'customer',
      isOwner: true,
    });
    sessionUserId.mockResolvedValue('user-alex');
    listHomeMembers.mockResolvedValue([
      { user_id: 'user-alex', email: 'alex@chen.io', is_owner: true, created_at: '2026-11-01T00:00:00.000Z' },
    ]);
    listLiveCoOwners.mockResolvedValue([]);

    const owners = await loadLiveHomeOwners({ phone: '9175550148' });
    expect(listHomeMembers).toHaveBeenCalledWith('home-fulton');
    expect(owners).toHaveLength(1);
  });
});
