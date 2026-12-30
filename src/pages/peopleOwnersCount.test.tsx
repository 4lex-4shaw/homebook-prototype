/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, freshState, HOME_STORAGE_KEY, STORAGE_KEY } from '../data/load';
import { demoOwners } from '../lib/coOwner';
import { MODE_KEY, writeMeta, writeMode } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { HOME_OWNERS_CHANGED_EVENT } from '../lib/homeOwners';
import { StoreProvider } from '../lib/store';
import { ProvidersPage } from './people';

const listLiveCoOwners = vi.fn();
const listLiveCoOwnerInvites = vi.fn(async () => []);
const sessionUserId = vi.fn(async () => 'user-alex');
const listHomeMembers = vi.fn();
const membershipHandlers: Array<() => void> = [];

vi.mock('../components/MapView', () => ({ DayMap: () => null }));

vi.mock('../lib/inviteRemote', () => ({
  inviteLiveCoOwner: vi.fn(),
  listLiveCoOwnerInvites: () => listLiveCoOwnerInvites(),
  listLiveCoOwners: () => listLiveCoOwners(),
  revokeLiveCoOwnerInvite: vi.fn(),
  removeLiveCoOwner: vi.fn(),
  leaveLiveCoOwner: vi.fn(),
  sessionUserId: () => sessionUserId(),
  listLiveHelperInvites: vi.fn(async () => []),
}));

vi.mock('../lib/joinHome', () => ({
  listHomeMembers: (homeId: string) => listHomeMembers(homeId),
}));

vi.mock('../lib/helperInviteStatus', async () => {
  const actual = await vi.importActual<typeof import('../lib/helperInviteStatus')>('../lib/helperInviteStatus');
  return {
    ...actual,
    listOpenHelperInvites: vi.fn(async () => []),
    acceptedHelperKeys: vi.fn(async () => ({ contacts: new Set<string>(), spIds: new Set<string>() })),
  };
});

vi.mock('../lib/account', async () => {
  const actual = await vi.importActual<typeof import('../lib/account')>('../lib/account');
  return {
    ...actual,
    sessionEmail: vi.fn(async () => ''),
    sessionSignedIn: vi.fn(async () => true),
    listAccountHomes: vi.fn(async () => []),
  };
});

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    channel: vi.fn(() => {
      const channel = {
        on: (_event: string, _filter: unknown, handler: () => void) => {
          membershipHandlers.push(handler);
          return channel;
        },
        subscribe: vi.fn(),
      };
      return channel;
    }),
    removeChannel: vi.fn(),
    auth: {
      getSession: vi.fn(async () => ({ data: { session: { user: { id: 'user-alex' } } } })),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
    rpc: vi.fn(async () => ({ data: [], error: null })),
  },
}));

const FULTON = {
  homeId: 'home-fulton',
  name: '130 Fulton St',
  address: '130 Fulton St',
};

const CHELSEA = {
  homeId: 'home-chelsea',
  name: 'Chelsea apartment',
  address: '412 West 22nd Street',
};

function openHome(home: typeof FULTON, role: 'customer' | 'co_owner' = 'customer') {
  writeMode('home');
  writeMeta({
    key: role === 'customer' ? `${home.homeId}-key` : '',
    homeId: home.homeId,
    name: home.name,
    address: home.address,
    phone: '9175550148',
    profileUpdatedAt: '2026-12-25T00:00:00.000Z',
    tombstones: [],
    role,
    isOwner: role === 'customer',
    coOwner: role === 'co_owner',
  });
  localStorage.setItem(HOME_STORAGE_KEY, JSON.stringify(emptyHomeState()));
}

function membersFor(homeId: string, count: number) {
  return Array.from({ length: count }, (_, index) => ({
    user_id: index === 0 ? 'user-alex' : `user-owner-${index + 1}`,
    email: index === 0 ? 'alex@example.com' : `owner${index + 1}@example.com`,
    is_owner: index === 0,
    created_at: '2026-12-01T00:00:00.000Z',
  })).map((row) => ({ ...row, homeId }));
}

function renderPeople(path = '/people') {
  const demo = localStorage.getItem(MODE_KEY) === 'demo';
  return render(
    <HouseholdProvider>
      <StoreProvider
        boot={demo
          ? { initial: freshState(), storageKey: STORAGE_KEY, fresh: freshState, trackUpdates: false }
          : { initial: emptyHomeState(), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}
      >
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/people" element={<ProvidersPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('People tab Owners count', () => {
  beforeEach(() => {
    localStorage.clear();
    membershipHandlers.length = 0;
    listLiveCoOwners.mockReset();
    listHomeMembers.mockReset();
    listLiveCoOwnerInvites.mockReset();
    listLiveCoOwnerInvites.mockResolvedValue([]);
    sessionUserId.mockResolvedValue('user-alex');
    listLiveCoOwners.mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('shows the demo owners count in the same format as the other People categories', () => {
    localStorage.setItem(MODE_KEY, 'demo');
    renderPeople();
    const tabs = screen.getByTestId('people-tabs');
    expect(tabs.textContent).toContain('Providers (');
    expect(tabs.textContent).toContain('Family & Pets (');
    expect(screen.getByRole('button', { name: `Owners (${demoOwners().length})` })).toBeTruthy();
    expect(demoOwners()).toHaveLength(2);
  });

  it('loads the live owners count on the People tab before the Owners subtab is opened', async () => {
    openHome(CHELSEA);
    listHomeMembers.mockResolvedValue(membersFor(CHELSEA.homeId, 2));
    renderPeople('/people');
    expect(await screen.findByRole('button', { name: 'Owners (2)' })).toBeTruthy();
    expect(screen.queryByTestId('co-owner-panel')).toBeNull();
    expect(listHomeMembers).toHaveBeenCalledWith(CHELSEA.homeId);
  });

  it('shows the invited owner the same live owners count', async () => {
    openHome(FULTON, 'co_owner');
    listHomeMembers.mockResolvedValue(membersFor(FULTON.homeId, 3));
    renderPeople('/people');
    expect(await screen.findByRole('button', { name: 'Owners (3)' })).toBeTruthy();
  });

  it('replaces a previous home owners count after switching homes', async () => {
    openHome(CHELSEA);
    listHomeMembers.mockImplementation(async (homeId: string) => membersFor(homeId, homeId === CHELSEA.homeId ? 2 : 1));
    const first = renderPeople('/people');
    expect(await screen.findByRole('button', { name: 'Owners (2)' })).toBeTruthy();
    first.unmount();

    openHome(FULTON);
    renderPeople('/people');
    expect(await screen.findByRole('button', { name: 'Owners (1)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Owners (2)' })).toBeNull();
  });

  it('does not apply a stale owners count from the previously selected home', async () => {
    let resolveChelsea: ((rows: ReturnType<typeof membersFor>) => void) | undefined;
    openHome(CHELSEA);
    listHomeMembers.mockImplementation((homeId: string) => {
      if (homeId === CHELSEA.homeId) {
        return new Promise((resolve) => {
          resolveChelsea = resolve;
        });
      }
      return Promise.resolve(membersFor(homeId, 1));
    });
    const first = renderPeople('/people');
    await waitFor(() => expect(listHomeMembers).toHaveBeenCalledWith(CHELSEA.homeId));
    first.unmount();

    openHome(FULTON);
    renderPeople('/people');
    expect(await screen.findByRole('button', { name: 'Owners (1)' })).toBeTruthy();
    resolveChelsea?.(membersFor(CHELSEA.homeId, 2));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Owners (1)' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Owners (2)' })).toBeNull();
  });

  it('updates the owners count when membership changes locally or over realtime', async () => {
    openHome(CHELSEA);
    listHomeMembers.mockResolvedValue(membersFor(CHELSEA.homeId, 2));
    renderPeople('/people');
    expect(await screen.findByRole('button', { name: 'Owners (2)' })).toBeTruthy();

    listHomeMembers.mockResolvedValue(membersFor(CHELSEA.homeId, 3));
    window.dispatchEvent(new Event(HOME_OWNERS_CHANGED_EVENT));
    expect(await screen.findByRole('button', { name: 'Owners (3)' })).toBeTruthy();

    listHomeMembers.mockResolvedValue(membersFor(CHELSEA.homeId, 1));
    membershipHandlers.forEach((handler) => handler());
    expect(await screen.findByRole('button', { name: 'Owners (1)' })).toBeTruthy();
  });
});
