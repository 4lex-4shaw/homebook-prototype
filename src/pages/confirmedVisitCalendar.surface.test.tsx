/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { writeMeta, writeMode } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import type { Provider, State, Visit } from '../lib/types';
import { SchedulePage } from './schedule';
import { SpSchedule } from './work';

const cleaner: Provider = {
  id: 'sp-clean',
  name: 'Riley Chen',
  kind: 'cleaner',
  service: 'Cleaner',
  bio: '',
  rate: 40,
  durationMin: 60,
  venmo: '',
  zelle: '',
  phone: '2125550100',
  email: 'riley@example.com',
  active: true,
  bookable: true,
  color: '#165B33',
  slotTemplates: [],
};

function visitAt(status: Visit['status'], eventStatus: Visit['eventStatus']): Visit {
  const start = new Date();
  start.setHours(13, 0, 0, 0);
  const end = new Date(start);
  end.setHours(15, 0, 0, 0);
  return {
    id: 'visit-piano',
    spId: cleaner.id,
    clientId: 'self',
    start: start.toISOString(),
    end: end.toISOString(),
    status,
    paymentStatus: 'unpaid',
    amount: 0,
    title: 'Piano lesson',
    kind: 'booking',
    eventStatus,
    confirmStatus: eventStatus === 'confirmed' ? 'yes' : eventStatus === 'rejected' ? 'no' : 'awaiting',
  };
}

function homeState(persona: State['persona'], visits: Visit[]): State {
  return {
    ...emptyHomeState(),
    persona,
    activeSpId: persona === 'provider' ? cleaner.id : '',
    providers: [cleaner],
    visits,
    threads: [{ id: 'thread-sp-clean', spId: cleaner.id, clientId: 'self' }],
  };
}

function renderSchedule(path: string, state: State) {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial: state, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/schedule" element={<SchedulePage />} />
              <Route path="/sp/schedule" element={<SpSchedule />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('Schedule after a visit confirmation', () => {
  beforeEach(() => {
    localStorage.clear();
    writeMode('home');
    writeMeta({
      key: 'home-key',
      homeId: 'home-oak',
      name: 'Oak House',
      address: '12 Oak Street',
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

  it('shows a pending owner visit without an add-to-calendar prompt', () => {
    renderSchedule('/schedule', homeState('customer', [visitAt('awaiting', 'pending')]));
    expect(screen.getByText('Piano lesson')).toBeTruthy();
    expect(screen.getByText('Pending')).toBeTruthy();
    expect(screen.getByTestId('schedule-event').getAttribute('data-confirmed')).toBe('no');
    expect(screen.queryByRole('button', { name: 'Add to my calendar' })).toBeNull();
  });

  it('shows a confirmed visit on the owner Schedule with no add-to-calendar prompt', () => {
    renderSchedule('/schedule', homeState('customer', [visitAt('scheduled', 'confirmed')]));
    expect(screen.getByText('Piano lesson')).toBeTruthy();
    expect(screen.getByText('Confirmed')).toBeTruthy();
    expect(screen.getByTestId('schedule-event').getAttribute('data-confirmed')).toBe('yes');
    expect(screen.queryByRole('button', { name: 'Add to my calendar' })).toBeNull();
  });

  it('shows a confirmed visit on the provider Schedule with no add-to-calendar prompt', () => {
    writeMeta({
      key: '',
      homeId: 'home-oak',
      name: 'Oak House',
      address: '12 Oak Street',
      phone: '',
      profileUpdatedAt: '',
      tombstones: [],
      role: 'provider',
      isOwner: false,
      spId: cleaner.id,
    });
    renderSchedule('/sp/schedule', homeState('provider', [visitAt('scheduled', 'confirmed')]));
    expect(screen.getByText('Piano lesson')).toBeTruthy();
    expect(screen.getByText('Confirmed')).toBeTruthy();
    expect(screen.getByTestId('schedule-event').getAttribute('data-confirmed')).toBe('yes');
    expect(screen.queryByRole('button', { name: 'Add to my calendar' })).toBeNull();
  });

  it('lets the provider confirm from Schedule and then shows Confirmed', async () => {
    writeMeta({
      key: '',
      homeId: 'home-oak',
      name: 'Oak House',
      address: '12 Oak Street',
      phone: '',
      profileUpdatedAt: '',
      tombstones: [],
      role: 'provider',
      isOwner: false,
      spId: cleaner.id,
    });
    writeMode('demo');
    const user = userEvent.setup();
    renderSchedule('/sp/schedule', homeState('provider', [visitAt('awaiting', 'pending')]));
    expect(screen.getByTestId('schedule-event').getAttribute('data-confirmed')).toBe('no');
    await user.click(screen.getByTestId('event-request-confirm'));
    expect(await screen.findByText('Confirmed')).toBeTruthy();
    expect(screen.getByTestId('schedule-event').getAttribute('data-confirmed')).toBe('yes');
    expect(screen.queryByRole('button', { name: 'Add to my calendar' })).toBeNull();
  });
});
