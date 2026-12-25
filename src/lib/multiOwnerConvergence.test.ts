import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyHomeState } from '../data/load';
import { homesForSide } from './roleView';
import { convergeHousehold, mergeHousehold, recordsFromState, type RemoteRecord } from './household';
import {
  homeStateStorageKey,
  loadHomeState,
  META_KEY,
  usesMemberSync,
  writeHomeState,
  writeMeta,
  type HomeMeta,
} from './householdCache';
import type { AccountHome } from './account';
import type { Provider, State } from './types';

const FULTON = 'c56fe44e-b814-4ffa-8937-c95a383381f8';
const CHELSEA = '65f95723-ceff-405c-b647-5aac24745da5';
const ALEX = '099f4902-105f-4c06-b7cd-fa54e4f4f877';
const ANA = '13cb45ff-7a19-4087-97d8-81acde664c06';

interface Membership {
  homeId: string;
  userId: string;
  role: 'customer' | 'co_owner' | 'provider';
  isOwner: boolean;
}

interface HomeRow {
  id: string;
  name: string;
  address: string;
  recoveryKey: string | null;
}

class MemoryHomeServer {
  homes = new Map<string, HomeRow>();
  memberships: Membership[] = [];
  records = new Map<string, RemoteRecord[]>();

  addHome(home: HomeRow) {
    this.homes.set(home.id, home);
    this.records.set(home.id, []);
  }

  addMembership(row: Membership) {
    this.memberships = this.memberships.filter((item) => !(item.homeId === row.homeId && item.userId === row.userId && item.role === row.role));
    this.memberships.push(row);
  }

  myHomes(userId: string): AccountHome[] {
    return this.memberships
      .filter((row) => row.userId === userId && (row.role === 'customer' || row.role === 'co_owner' || row.role === 'provider'))
      .map((row) => {
        const home = this.homes.get(row.homeId)!;
        return {
          id: home.id,
          name: home.name,
          address: home.address,
          role: row.role,
          is_owner: row.role === 'customer' && row.isOwner,
          recovery_key: row.role === 'customer' && row.isOwner ? home.recoveryKey : null,
        };
      });
  }

  pull(userId: string, homeId: string): RemoteRecord[] {
    const member = this.memberships.find((row) => row.homeId === homeId && row.userId === userId && (row.role === 'customer' || row.role === 'co_owner'));
    if (!member) throw new Error('not allowed');
    return [...(this.records.get(homeId) ?? [])];
  }

  push(userId: string, homeId: string, records: RemoteRecord[]) {
    const member = this.memberships.find((row) => row.homeId === homeId && row.userId === userId && (row.role === 'customer' || row.role === 'co_owner'));
    if (!member) throw new Error('not allowed');
    const current = [...(this.records.get(homeId) ?? [])];
    for (const incoming of records) {
      const index = current.findIndex((row) => row.kind === incoming.kind && row.id === incoming.id);
      if (index >= 0 && Date.parse(current[index]!.updated_at) >= Date.parse(incoming.updated_at)) continue;
      if (index >= 0) current[index] = incoming;
      else current.push(incoming);
    }
    this.records.set(homeId, current);
  }
}

interface Client {
  userId: string;
  meta: HomeMeta;
  state: State;
  lastPullAt?: string;
}

function provider(id: string, name: string, updatedAt: string): Provider {
  return {
    id,
    name,
    kind: 'cleaner',
    service: 'Cleaner',
    bio: '',
    rate: 0,
    durationMin: 60,
    venmo: '',
    zelle: '',
    phone: '',
    active: true,
    bookable: true,
    color: '#1f4d3c',
    slotTemplates: [],
    updatedAt,
  };
}

function listed(state: State): string[] {
  return state.providers.filter((row) => !row.removedAt).map((row) => row.name).sort();
}

function stamp(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

function memoryStorage() {
  const memory = new Map<string, string>();
  return {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
    key: (index: number) => [...memory.keys()][index] ?? null,
    get length() {
      return memory.size;
    },
    clear: () => memory.clear(),
  };
}

function bootServer(): MemoryHomeServer {
  const server = new MemoryHomeServer();
  server.addHome({ id: FULTON, name: '130 Fulton St', address: '130 Fulton St, 6A', recoveryKey: 'fulton-owner-key-aaaaaaaa' });
  server.addHome({ id: CHELSEA, name: '412 West 22nd Street', address: '412 West 22nd Street, Apt 4B', recoveryKey: 'chelsea-owner-key-bbbbbb' });
  server.addMembership({ homeId: FULTON, userId: ALEX, role: 'customer', isOwner: true });
  server.addMembership({ homeId: CHELSEA, userId: ALEX, role: 'customer', isOwner: true });
  server.addMembership({ homeId: FULTON, userId: ANA, role: 'co_owner', isOwner: false });
  return server;
}

function openHome(server: MemoryHomeServer, client: Client, homeId: string): Client {
  const homes = server.myHomes(client.userId);
  const home = homes.find((row) => row.id === homeId && row.role !== 'provider');
  if (!home) throw new Error('home missing from my_homes');
  const pulled = server.pull(client.userId, homeId);
  const sameHome = client.meta.homeId === homeId;
  const previous = sameHome ? client.state : emptyHomeState();
  const state = convergeHousehold(previous, pulled, sameHome ? client.meta.tombstones : [], sameHome ? client.lastPullAt : undefined);
  const lastPullAt = new Date().toISOString();
  return {
    ...client,
    state: { ...state, persona: 'customer', activeSpId: '' },
    lastPullAt,
    meta: {
      ...client.meta,
      key: home.recovery_key ?? '',
      homeId,
      role: home.role,
      isOwner: home.role === 'customer' && home.is_owner === true,
      coOwner: home.role === 'co_owner',
      lastPullAt,
      tombstones: [],
    },
  };
}

function syncClient(server: MemoryHomeServer, client: Client): Client {
  if (!client.meta.homeId) return client;
  const pulled = server.pull(client.userId, client.meta.homeId);
  const merged = convergeHousehold(client.state, pulled, client.meta.tombstones, client.lastPullAt);
  const built = recordsFromState(merged, client.meta.tombstones, new Date().toISOString());
  server.push(client.userId, client.meta.homeId, built.records);
  const confirmed = server.pull(client.userId, client.meta.homeId);
  const lastPullAt = new Date().toISOString();
  return {
    ...client,
    state: convergeHousehold(merged, confirmed, [], lastPullAt),
    lastPullAt,
    meta: { ...client.meta, lastPullAt },
  };
}

function saveProviders(client: Client, providers: Provider[]): Client {
  return { ...client, state: { ...client.state, providers } };
}

beforeEach(() => {
  const storage = memoryStorage();
  vi.stubGlobal('localStorage', storage);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('multi-owner multi-home convergence', () => {
  it('lists every co-owned home even when my_homes returns is_owner false and no recovery key', () => {
    const server = bootServer();
    server.addMembership({ homeId: CHELSEA, userId: ANA, role: 'co_owner', isOwner: false });
    const anaHomes = server.myHomes(ANA);
    expect(anaHomes.map((home) => home.id).sort()).toEqual([CHELSEA, FULTON].sort());
    expect(anaHomes.every((home) => home.role === 'co_owner' && home.is_owner === false && home.recovery_key === null)).toBe(true);
    expect(homesForSide(anaHomes, 'owner').map((home) => home.id).sort()).toEqual([CHELSEA, FULTON].sort());
    const alexHomes = server.myHomes(ALEX);
    expect(homesForSide(alexHomes, 'owner')).toHaveLength(2);
  });

  it('shows a newly added co-owner membership on the next home list refresh', () => {
    const server = bootServer();
    expect(server.myHomes(ANA).map((home) => home.id)).toEqual([FULTON]);
    server.addMembership({ homeId: CHELSEA, userId: ANA, role: 'co_owner', isOwner: false });
    expect(server.myHomes(ANA).map((home) => home.id).sort()).toEqual([CHELSEA, FULTON].sort());
  });

  it('converges provider add, edit, and removal from either owner onto the other client', () => {
    const server = bootServer();
    server.addMembership({ homeId: CHELSEA, userId: ANA, role: 'co_owner', isOwner: false });
    let alex: Client = {
      userId: ALEX,
      meta: { key: 'fulton-owner-key-aaaaaaaa', homeId: FULTON, name: '130 Fulton St', address: '130 Fulton St', phone: '', profileUpdatedAt: '', tombstones: [], role: 'customer', isOwner: true },
      state: emptyHomeState(),
    };
    let ana: Client = {
      userId: ANA,
      meta: { key: '', homeId: FULTON, name: '130 Fulton St', address: '130 Fulton St', phone: '', profileUpdatedAt: '', tombstones: [], role: 'co_owner', isOwner: false, coOwner: true },
      state: emptyHomeState(),
    };
    alex = openHome(server, alex, FULTON);
    ana = openHome(server, ana, FULTON);

    alex = saveProviders(alex, [provider('sp-gail', 'Gail', stamp(1_000))]);
    alex = syncClient(server, alex);
    ana = syncClient(server, ana);
    expect(listed(ana.state)).toEqual(['Gail']);

    ana = saveProviders(ana, [
      ...ana.state.providers,
      provider('sp-katye', 'Katye', stamp(2_000)),
    ]);
    ana = syncClient(server, ana);
    alex = syncClient(server, alex);
    expect(listed(alex.state)).toEqual(['Gail', 'Katye']);
    expect(listed(ana.state)).toEqual(['Gail', 'Katye']);

    alex = saveProviders(alex, alex.state.providers.map((row) => (
      row.id === 'sp-gail' ? { ...row, name: 'Gail QA', updatedAt: stamp(3_000) } : row
    )));
    alex = syncClient(server, alex);
    ana = syncClient(server, ana);
    expect(ana.state.providers.find((row) => row.id === 'sp-gail')?.name).toBe('Gail QA');

    const removedAt = stamp(4_000);
    alex = saveProviders(alex, alex.state.providers.map((row) => (
      row.id === 'sp-katye' ? { ...row, active: false, removedAt, updatedAt: removedAt } : row
    )));
    alex = syncClient(server, alex);
    ana = syncClient(server, ana);
    expect(listed(alex.state)).toEqual(['Gail QA']);
    expect(listed(ana.state)).toEqual(['Gail QA']);
  });

  it('does not let a stale co-owner cache hide server providers or resurrect a removal', () => {
    const remote: RemoteRecord[] = [
      { kind: 'provider', id: 'sp-gail', updated_at: '2026-12-25T19:13:30.000Z', deleted_at: null, payload: { ...provider('sp-gail', 'Gail', '2026-12-25T19:13:30.000Z') } },
      { kind: 'provider', id: 'sp-ana', updated_at: '2026-12-25T17:59:21.000Z', deleted_at: null, payload: { ...provider('sp-ana', 'Ana Banana', '2026-12-25T17:59:21.000Z') } },
      { kind: 'provider', id: 'sp-katye', updated_at: '2026-12-25T17:59:21.000Z', deleted_at: null, payload: { ...provider('sp-katye', 'Katye', '2026-12-25T17:59:21.000Z') } },
      { kind: 'provider', id: 'sp-remy', updated_at: '2026-12-25T17:59:21.000Z', deleted_at: null, payload: { ...provider('sp-remy', 'Remy', '2026-12-25T17:59:21.000Z') } },
    ];
    const stale = emptyHomeState();
    stale.providers = [
      { ...provider('sp-gail', 'Old Gail', '2026-12-25T17:00:00.000Z') },
      { ...provider('sp-chelsea-only', 'Chelsea Helper', '2026-12-25T18:00:00.000Z') },
    ];
    const mergedOnly = mergeHousehold(stale, remote, []);
    expect(mergedOnly.providers.some((row) => row.id === 'sp-chelsea-only')).toBe(true);

    const converged = convergeHousehold(stale, remote, [], '2026-12-25T18:30:00.000Z');
    expect(listed(converged)).toEqual(['Ana Banana', 'Gail', 'Katye', 'Remy']);
    expect(converged.providers.some((row) => row.id === 'sp-chelsea-only')).toBe(false);

    const removedAt = '2026-12-25T19:20:00.000Z';
    const afterRemoval = convergeHousehold(converged, [
      ...remote.filter((row) => row.id !== 'sp-katye'),
      { kind: 'provider', id: 'sp-katye', updated_at: removedAt, deleted_at: null, payload: { ...provider('sp-katye', 'Katye', removedAt), active: false, removedAt } },
    ], [], '2026-12-25T19:14:00.000Z');
    expect(listed(afterRemoval)).toEqual(['Ana Banana', 'Gail', 'Katye', 'Remy'].filter((name) => name !== 'Katye'));
  });

  it('keeps each home’s providers isolated when switching homes', () => {
    const server = bootServer();
    server.addMembership({ homeId: CHELSEA, userId: ANA, role: 'co_owner', isOwner: false });
    server.push(ALEX, FULTON, [
      { kind: 'provider', id: 'sp-gail', updated_at: '2026-12-25T19:13:30.000Z', deleted_at: null, payload: { ...provider('sp-gail', 'Gail', '2026-12-25T19:13:30.000Z') } },
      { kind: 'provider', id: 'sp-ana', updated_at: '2026-12-25T17:59:21.000Z', deleted_at: null, payload: { ...provider('sp-ana', 'Ana Banana', '2026-12-25T17:59:21.000Z') } },
    ]);
    server.push(ALEX, CHELSEA, [
      { kind: 'provider', id: 'sp-chelsea-gail', updated_at: '2026-12-25T19:19:06.000Z', deleted_at: null, payload: { ...provider('sp-chelsea-gail', 'Chelsea Gail', '2026-12-25T19:19:06.000Z') } },
    ]);

    let ana: Client = {
      userId: ANA,
      meta: { key: '', homeId: null, name: '', address: '', phone: '', profileUpdatedAt: '', tombstones: [], role: 'co_owner', coOwner: true },
      state: emptyHomeState(),
    };
    ana = openHome(server, ana, FULTON);
    expect(listed(ana.state)).toEqual(['Ana Banana', 'Gail']);
    ana = openHome(server, ana, CHELSEA);
    expect(listed(ana.state)).toEqual(['Chelsea Gail']);
    ana = openHome(server, ana, FULTON);
    expect(listed(ana.state)).toEqual(['Ana Banana', 'Gail']);
  });

  it('keeps owner-mode provider lists when the same account is also a provider on that home', () => {
    const server = bootServer();
    server.addMembership({ homeId: FULTON, userId: ANA, role: 'provider', isOwner: false });
    const anaHomes = server.myHomes(ANA);
    expect(homesForSide(anaHomes, 'owner').map((home) => home.role)).toEqual(['co_owner']);
    expect(homesForSide(anaHomes, 'provider')).toHaveLength(1);

    let ana: Client = {
      userId: ANA,
      meta: { key: '', homeId: FULTON, name: '130 Fulton St', address: '130 Fulton St', phone: '', profileUpdatedAt: '', tombstones: [], role: 'provider', spId: 'sp-ana' },
      state: { ...emptyHomeState(), persona: 'provider', activeSpId: 'sp-ana', providers: [provider('sp-ana', 'Ana Banana', '2026-12-25T17:59:21.000Z')] },
    };
    server.push(ALEX, FULTON, [
      { kind: 'provider', id: 'sp-gail', updated_at: '2026-12-25T19:13:30.000Z', deleted_at: null, payload: { ...provider('sp-gail', 'Gail', '2026-12-25T19:13:30.000Z') } },
      { kind: 'provider', id: 'sp-ana', updated_at: '2026-12-25T17:59:21.000Z', deleted_at: null, payload: { ...provider('sp-ana', 'Ana Banana', '2026-12-25T17:59:21.000Z') } },
      { kind: 'provider', id: 'sp-katye', updated_at: '2026-12-25T17:59:21.000Z', deleted_at: null, payload: { ...provider('sp-katye', 'Katye', '2026-12-25T17:59:21.000Z') } },
      { kind: 'provider', id: 'sp-remy', updated_at: '2026-12-25T17:59:21.000Z', deleted_at: null, payload: { ...provider('sp-remy', 'Remy', '2026-12-25T17:59:21.000Z') } },
    ]);
    ana = openHome(server, ana, FULTON);
    expect(ana.meta.role).toBe('co_owner');
    expect(ana.state.persona).toBe('customer');
    expect(listed(ana.state)).toEqual(['Ana Banana', 'Gail', 'Katye', 'Remy']);
  });

  it('stores each home under its own cache key and uses member sync for co-owners', () => {
    const previous = globalThis.localStorage;
    const storage = memoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
    const fultonMeta: HomeMeta = {
      key: '',
      homeId: FULTON,
      name: '130 Fulton St',
      address: '130 Fulton St',
      phone: '',
      profileUpdatedAt: '',
      tombstones: [],
      role: 'co_owner',
      coOwner: true,
      isOwner: false,
    };
    writeMeta(fultonMeta);
    const fultonState = emptyHomeState();
    fultonState.providers = [provider('sp-gail', 'Gail', '2026-12-25T19:13:30.000Z')];
    writeHomeState(fultonState, fultonMeta);
    expect(homeStateStorageKey(fultonMeta)).toBe(`homebook.home.v1:${FULTON}:co_owner`);
    expect(usesMemberSync(fultonMeta)).toBe(true);
    expect(usesMemberSync({ ...fultonMeta, key: 'leftover-recovery-key', role: 'co_owner' })).toBe(true);

    const chelseaMeta: HomeMeta = { ...fultonMeta, homeId: CHELSEA, name: '412 West 22nd Street' };
    writeMeta(chelseaMeta);
    const chelseaState = emptyHomeState();
    chelseaState.providers = [provider('sp-chelsea-gail', 'Chelsea Gail', '2026-12-25T19:19:06.000Z')];
    writeHomeState(chelseaState, chelseaMeta);
    expect(loadHomeState().providers.map((row) => row.name)).toEqual(['Chelsea Gail']);

    writeMeta(fultonMeta);
    expect(loadHomeState().providers.map((row) => row.name)).toEqual(['Gail']);
    expect(localStorage.getItem(META_KEY)).toContain(FULTON);
    Object.defineProperty(globalThis, 'localStorage', { value: previous, configurable: true });
  });
});

describe('multi-owner realtime RLS migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261225220000_multi_owner_realtime_convergence.sql', import.meta.url), 'utf8');
  const sync = readFileSync(new URL('./homeSync.tsx', import.meta.url), 'utf8');
  const openHomeSource = readFileSync(new URL('./householdContext.tsx', import.meta.url), 'utf8');
  const header = readFileSync(new URL('../components/V3Header.tsx', import.meta.url), 'utf8');
  const switcher = readFileSync(new URL('../components/HeroHomeSwitcher.tsx', import.meta.url), 'utf8');

  it('lets customer owners and co-owners select records and memberships for Realtime', () => {
    expect(sql).toContain("or role = 'co_owner'");
    expect(sql).toContain('create policy records_admin_select');
    expect(sql).toContain('household.caller_is_home_admin(home_id)');
    expect(sql).toContain('create policy memberships_self_or_admin_select');
    expect(sql).toContain('grant select on table household.records to authenticated');
    expect(sql).toContain('grant select on table household.memberships to authenticated');
    expect(sql).toContain('alter table household.records replica identity full');
    expect(sql).toContain('alter table household.memberships replica identity full');
    expect(sql).toContain("m.role in ('customer', 'co_owner', 'provider')");
    expect(sql).toContain("role in ('customer', 'co_owner')");
  });

  it('refreshes the signed-in home list from membership changes and does not open co-owner homes as provider homes', () => {
    expect(sync).toContain('account-memberships-');
    expect(sync).toContain('user_id=eq.${userId}');
    expect(sync).toContain('convergeHousehold');
    expect(sync).toContain('usesMemberSync(meta)');
    expect(openHomeSource).toContain("home.role === 'co_owner'");
    expect(openHomeSource).toContain("if (home.role === 'provider')");
    expect(openHomeSource).not.toContain("home.role === 'provider' || !home.recovery_key");
    expect(header).toContain('sessionSignedIn');
    expect(switcher).toContain('sessionSignedIn');
  });
});
