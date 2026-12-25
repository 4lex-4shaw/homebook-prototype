import { afterEach, describe, expect, it, vi } from 'vitest';
import { HOME_STORAGE_KEY } from '../data/load';
import { homeStateStorageKey, loadHomeState, META_KEY, metaCanOpen, readMeta, usesMemberSync, writeMeta } from './householdCache';

const memory = new Map<string, string>();

function installStorage() {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
}

afterEach(() => {
  memory.clear();
  vi.unstubAllGlobals();
});

describe('home meta phone', () => {
  it('reads a home saved before phone existed as a blank phone', () => {
    installStorage();
    memory.set(META_KEY, JSON.stringify({
      key: 'abc',
      homeId: null,
      name: 'Riverside',
      address: '1 Oak',
      profileUpdatedAt: '2026-12-01T00:00:00.000Z',
      tombstones: [],
    }));
    expect(readMeta()?.phone).toBe('');
    expect(readMeta()?.name).toBe('Riverside');
  });

  it('round-trips a phone on the home meta', () => {
    installStorage();
    writeMeta({
      key: 'abc',
      homeId: 'id',
      name: 'Riverside',
      address: '1 Oak',
      phone: '917-555-0100',
      profileUpdatedAt: '2026-12-15T00:00:00.000Z',
      tombstones: [],
    });
    expect(readMeta()?.phone).toBe('917-555-0100');
  });

  it('opens an unattached provider or owner view without inventing a home membership', () => {
    installStorage();
    writeMeta({
      key: '',
      homeId: null,
      role: 'provider',
      isOwner: false,
      unattached: true,
      spId: null,
      name: 'Provider',
      address: '',
      phone: '',
      profileUpdatedAt: '2026-12-24T00:00:00.000Z',
      tombstones: [],
    });
    expect(readMeta()?.unattached).toBe(true);
    expect(readMeta()?.role).toBe('provider');
    expect(metaCanOpen(readMeta()!)).toBe(true);

    writeMeta({
      key: '',
      homeId: null,
      role: 'customer',
      isOwner: true,
      unattached: true,
      spId: null,
      name: '',
      address: '',
      phone: '',
      profileUpdatedAt: '2026-12-24T00:00:00.000Z',
      tombstones: [],
    });
    expect(readMeta()?.unattached).toBe(true);
    expect(readMeta()?.isOwner).toBe(true);
    expect(metaCanOpen(readMeta()!)).toBe(true);
  });

  it('namespaces cache by home and keeps co-owner sync on the membership path', () => {
    installStorage();
    writeMeta({
      key: 'leftover-key',
      homeId: 'home-fulton',
      name: '130 Fulton St',
      address: '130 Fulton St',
      phone: '',
      profileUpdatedAt: '2026-12-25T00:00:00.000Z',
      tombstones: [],
      role: 'co_owner',
      coOwner: true,
    });
    expect(homeStateStorageKey()).toBe('homebook.home.v1:home-fulton:co_owner');
    expect(usesMemberSync(readMeta())).toBe(true);
    expect(metaCanOpen(readMeta()!)).toBe(true);
  });

  it('loads a pre-PR-250 cache whose notes are missing images instead of wiping the home', () => {
    installStorage();
    writeMeta({
      key: 'owner-key',
      homeId: 'home-fulton',
      name: '130 Fulton St',
      address: '130 Fulton St',
      phone: '',
      profileUpdatedAt: '2026-12-25T00:00:00.000Z',
      tombstones: [],
      role: 'customer',
      isOwner: true,
    });
    memory.set(HOME_STORAGE_KEY, JSON.stringify({
      version: 1,
      persona: 'customer',
      activeSpId: '',
      items: [{ id: 'legacy-note', title: 'Wifi', body: 'secret', category: 'wifi', audienceMode: 'auto', audience: ['all'], createdAt: '2026-12-25T00:00:00.000Z' }],
      threads: [],
      messages: [],
      visits: [],
      notifications: [],
      sentPackets: [],
      dismissedOffers: [],
      voiceNotes: [],
      kbProposals: [],
      providers: [],
      appointments: [],
    }));
    const loaded = loadHomeState();
    expect(loaded.items[0]?.id).toBe('legacy-note');
    expect(loaded.items[0]?.images).toEqual([]);
  });
});
