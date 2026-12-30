/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { writeMeta, writeMode } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import type { Provider, State } from '../lib/types';
import { BookPage, ProviderPage } from './people';
import { SpSchedule } from './work';

const gail: Provider = {
  id: 'sp-gail',
  name: 'Gail Rivera',
  kind: 'cleaner',
  service: 'Cleaner',
  bio: 'Cleaner',
  rate: 40,
  durationMin: 60,
  venmo: '',
  zelle: '',
  phone: '9175550148',
  email: 'gail@example.com',
  active: true,
  bookable: true,
  color: '#165B33',
  slotTemplates: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '12:00' }],
  trade: 'cleaner',
};

const future = vi.hoisted(() => {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(9, 0, 0, 0);
  const end = new Date(start);
  end.setHours(12, 0, 0, 0);
  return { start: start.toISOString(), end: end.toISOString() };
});

vi.mock('../lib/useProviderAccess', () => ({
  useProviderAccess: () => ({
    ready: true,
    rows: [{ sp_id: 'sp-gail', status: 'active', bookable: true }],
    byId: { 'sp-gail': { sp_id: 'sp-gail', status: 'active', bookable: true } },
    statusFor: () => 'active',
    canBook: () => true,
    error: '',
    retry: () => undefined,
  }),
}));

vi.mock('../lib/providerIdentityRemote', () => ({
  lookupProviderAccount: vi.fn(async () => null),
  linkProviderAccount: vi.fn(async () => null),
  ensureProviderAccount: vi.fn(async () => null),
  myProviderAccount: vi.fn(async () => null),
  pullProviderBusySlots: vi.fn(async () => ([
    { start: future.start, end: future.end, label: 'Booked in-app', notes: 'Door code 1234', address: '130 Fulton St' },
  ])),
  pullProviderScheduleAcrossHomes: vi.fn(async () => ([
    {
      homeId: 'home-fulton',
      homeName: '130 Fulton St',
      homeAddress: '130 Fulton St',
      spId: 'sp-gail',
      visits: [{ id: 'v-fulton', spId: 'sp-gail', start: future.start, end: future.end, status: 'scheduled', title: 'Fulton clean' }],
      appointments: [],
    },
    {
      homeId: 'home-chelsea',
      homeName: 'Chelsea Apt 4B',
      homeAddress: 'Chelsea Apt 4B',
      spId: 'sp-gail',
      visits: [{ id: 'v-chelsea', spId: 'sp-gail', start: future.start, end: future.end, status: 'scheduled', title: 'Chelsea walk' }],
      appointments: [],
    },
  ])),
}));

function homeState(persona: State['persona'] = 'customer'): State {
  return { ...emptyHomeState(), persona, activeSpId: persona === 'provider' ? gail.id : emptyHomeState().activeSpId, providers: [gail] };
}

function renderAt(path: string, state: State) {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial: state, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/book/:spId" element={<BookPage />} />
              <Route path="/providers/:spId" element={<ProviderPage />} />
              <Route path="/sp/schedule" element={<SpSchedule />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('cross-home booking visibility and consolidated schedule', () => {
  beforeEach(() => {
    localStorage.clear();
    writeMode('home');
    writeMeta({
      key: '',
      homeId: 'home-chelsea',
      name: 'Chelsea Apt 4B',
      address: 'Chelsea Apt 4B',
      phone: '',
      profileUpdatedAt: '',
      tombstones: [],
      role: 'customer',
      isOwner: true,
    });
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('lets an owner see other in-app bookings without private notes or door codes', async () => {
    renderAt('/providers/sp-gail', homeState('customer'));
    expect(await screen.findByTestId('owner-busy-slots')).toBeTruthy();
    expect(screen.getByText('Booked in-app')).toBeTruthy();
    expect(screen.queryByText(/Door code 1234/)).toBeNull();
    expect(screen.queryByText('130 Fulton St')).toBeNull();
  });

  it('marks overlapping future booking slots as taken', async () => {
    renderAt('/book/sp-gail', homeState('customer'));
    expect(await screen.findByTestId('owner-busy-slots')).toBeTruthy();
    const taken = await screen.findAllByText('Taken');
    expect(taken.length).toBeGreaterThan(0);
  });

  it('shows a provider every home on the consolidated schedule', async () => {
    writeMeta({
      key: '',
      homeId: 'home-chelsea',
      name: 'Chelsea Apt 4B',
      address: 'Chelsea Apt 4B',
      phone: '',
      profileUpdatedAt: '',
      tombstones: [],
      role: 'provider',
      isOwner: false,
      spId: 'sp-gail',
    });
    renderAt('/sp/schedule', homeState('provider'));
    expect(await screen.findByTestId('cross-home-schedule')).toBeTruthy();
    expect(screen.getByText('130 Fulton St')).toBeTruthy();
    expect(screen.getByText('Chelsea Apt 4B')).toBeTruthy();
    expect(screen.getByText('Open home')).toBeTruthy();
  });
});
