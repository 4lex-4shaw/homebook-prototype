/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, freshState, HOME_STORAGE_KEY, STORAGE_KEY } from '../data/load';
import { writeMeta, writeMode } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import type { Provider, State, Visit } from '../lib/types';
import { SchedulePage } from './schedule';
import { SpSchedule } from './work';

vi.mock('../components/MapView', () => ({ DayMap: () => null }));

const walker: Provider = {
  id: 'sp-jordan',
  name: 'Jordan Hale',
  kind: 'dog_walker',
  service: 'Dog walker',
  bio: '',
  rate: 0,
  durationMin: 60,
  venmo: '',
  zelle: '',
  phone: '9175550100',
  email: 'jordan@example.com',
  active: true,
  bookable: true,
  color: '#165B33',
  slotTemplates: [],
};

function homeOwnerState(patch: Partial<State> = {}): State {
  return { ...emptyHomeState(), providers: [walker], ...patch };
}

function seriesVisit(): Visit {
  const start = new Date();
  start.setHours(13, 0, 0, 0);
  const end = new Date(start);
  end.setHours(15, 0, 0, 0);
  const month = `${start.getMonth() + 1}`.padStart(2, '0');
  const day = `${start.getDate()}`.padStart(2, '0');
  return {
    id: 'visit-series',
    spId: '',
    clientId: 'self',
    start: start.toISOString(),
    end: end.toISOString(),
    status: 'scheduled',
    paymentStatus: 'unpaid',
    amount: 0,
    title: 'Piano lesson',
    kind: 'recurring',
    recurrence: 'weekly',
    scheduleDate: `${start.getFullYear()}-${month}-${day}`,
    recurrenceSlots: [{ id: 'slot-1', weekday: start.getDay(), startTime: '13:00', endTime: '15:00' }],
  };
}

function renderSchedule(path: string, initial: State, storageKey: string) {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial, storageKey, fresh: () => initial, trackUpdates: true }}>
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

describe('New event form placement', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('opens the owner New event form in a sheet instead of appending it under the list', async () => {
    writeMode('demo');
    const user = userEvent.setup();
    renderSchedule('/schedule', freshState(), STORAGE_KEY);

    expect(screen.queryByTestId('appointment-form')).toBeNull();
    await user.click(screen.getByTestId('schedule-new-event'));

    const form = screen.getByTestId('appointment-form');
    const dialog = screen.getByRole('dialog', { name: 'New event' });
    expect(dialog.contains(form)).toBe(true);
    expect(screen.getByRole('heading', { name: 'New event' })).toBeTruthy();
    expect(screen.getByPlaceholderText('Boiler check')).toBeTruthy();
    expect(screen.getByTestId('event-provider-picker')).toBeTruthy();
    expect(screen.getByRole('option', { name: 'No provider' })).toBeTruthy();
    expect(screen.getByTestId('schedule-list').contains(form)).toBe(false);
  });

  it('keeps the multi-slot recurrence editor inside the New event sheet', async () => {
    writeMode('demo');
    const user = userEvent.setup();
    renderSchedule('/schedule', freshState(), STORAGE_KEY);

    await user.click(screen.getByTestId('schedule-new-event'));
    await user.selectOptions(screen.getByLabelText('Repeats'), 'weekly');
    expect(screen.getByRole('dialog', { name: 'New event' }).contains(screen.getByTestId('recurrence-slots'))).toBe(true);
    expect(screen.getByTestId('add-recurrence-slot')).toBeTruthy();
  });

  it('opens the same sheet from the calendar New event button', async () => {
    writeMode('demo');
    const user = userEvent.setup();
    renderSchedule('/schedule?view=calendar', freshState(), STORAGE_KEY);

    const calendarButtons = screen.getAllByRole('button', { name: 'New event' });
    await user.click(calendarButtons[calendarButtons.length - 1]);
    const form = screen.getByTestId('appointment-form');
    expect(screen.getByRole('dialog', { name: 'New event' }).contains(form)).toBe(true);
  });

  it('opens the New event sheet for a signed-in owner home', async () => {
    writeMode('home');
    writeMeta({
      key: 'owner-key',
      homeId: 'home-oak',
      name: 'Oak House',
      address: '12 Oak Street',
      phone: '',
      profileUpdatedAt: '2026-12-24T19:19:05.000Z',
      tombstones: [],
    });
    const user = userEvent.setup();
    renderSchedule('/schedule', homeOwnerState(), HOME_STORAGE_KEY);

    await user.click(screen.getByTestId('schedule-new-event'));
    expect(screen.getByRole('dialog', { name: 'New event' })).toBeTruthy();
    expect(screen.getByTestId('appointment-form')).toBeTruthy();
  });

  it('opens the New event sheet for a co-owner on the same home', async () => {
    writeMode('home');
    writeMeta({
      key: '',
      homeId: 'home-oak',
      name: 'Oak House',
      address: '12 Oak Street',
      phone: '',
      profileUpdatedAt: '2026-12-24T19:19:05.000Z',
      tombstones: [],
      role: 'co_owner',
      isOwner: false,
      coOwner: true,
    });
    const user = userEvent.setup();
    renderSchedule('/schedule', homeOwnerState(), HOME_STORAGE_KEY);

    await user.click(screen.getByTestId('schedule-new-event'));
    expect(screen.getByRole('dialog', { name: 'New event' }).contains(screen.getByTestId('appointment-form'))).toBe(true);
  });

  it('hides New event from a demo provider schedule', () => {
    writeMode('demo');
    renderSchedule('/sp/schedule', { ...freshState(), persona: 'provider', activeSpId: 'sp-jordan' }, STORAGE_KEY);

    expect(screen.queryByRole('button', { name: 'New event' })).toBeNull();
    expect(screen.queryByTestId('appointment-form')).toBeNull();
  });

  it('opens the repeating-event choice and both edit forms in a sheet', async () => {
    writeMode('home');
    writeMeta({
      key: 'owner-key',
      homeId: 'home-oak',
      name: 'Oak House',
      address: '12 Oak Street',
      phone: '',
      profileUpdatedAt: '2026-12-24T19:19:05.000Z',
      tombstones: [],
    });
    const user = userEvent.setup();
    renderSchedule('/schedule', homeOwnerState({ visits: [seriesVisit()] }), HOME_STORAGE_KEY);

    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    const scope = screen.getByTestId('edit-scope');
    expect(screen.getByRole('dialog', { name: 'Edit repeating event' }).contains(scope)).toBe(true);
    expect(screen.getByTestId('schedule-list').contains(scope)).toBe(false);

    await user.click(screen.getByTestId('edit-this-event'));
    expect(screen.getByRole('dialog', { name: 'This event only' }).contains(screen.getByTestId('occurrence-form'))).toBe(true);

    cleanup();
    renderSchedule('/schedule', homeOwnerState({ visits: [seriesVisit()] }), HOME_STORAGE_KEY);
    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    await user.click(screen.getByTestId('edit-all-events'));
    expect(screen.getByRole('dialog', { name: 'Edit event' }).contains(screen.getByTestId('appointment-form'))).toBe(true);
    expect(screen.getByTestId('recurrence-slots')).toBeTruthy();
  });

  it('hides New event from a provider in a real home', () => {
    writeMode('home');
    writeMeta({
      key: '',
      homeId: 'home-oak',
      name: 'Oak House',
      address: '12 Oak Street',
      phone: '',
      profileUpdatedAt: '2026-12-24T19:19:05.000Z',
      tombstones: [],
      role: 'provider',
      spId: walker.id,
    });
    renderSchedule('/sp/schedule', homeOwnerState({ persona: 'provider', activeSpId: walker.id }), HOME_STORAGE_KEY);

    expect(screen.queryByRole('button', { name: 'New event' })).toBeNull();
    expect(screen.queryByTestId('appointment-form')).toBeNull();
  });
});
