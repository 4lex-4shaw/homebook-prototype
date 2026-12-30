/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from '@testing-library/react';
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

function homeState(persona: State['persona'] = 'customer', visits: Visit[] = []): State {
  return {
    ...emptyHomeState(),
    persona,
    activeSpId: persona === 'provider' ? cleaner.id : '',
    providers: [cleaner],
    visits,
  };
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

describe('schedule event form without Done', () => {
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

  it('saves a new owner event with Add event and never shows Done', async () => {
    const user = userEvent.setup();
    renderSchedule('/schedule', homeState('customer'));
    await user.click(screen.getByTestId('schedule-new-event'));
    expect(screen.getByTestId('appointment-form')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    await user.type(screen.getByPlaceholderText('Boiler check'), 'Piano lesson');
    await user.click(screen.getByRole('button', { name: 'Add event' }));
    expect(await screen.findByText('Piano lesson')).toBeTruthy();
    expect(screen.queryByTestId('appointment-form')).toBeNull();
  });

  it('restores typed fields after Close and after a remount', async () => {
    const user = userEvent.setup();
    const first = renderSchedule('/schedule', homeState('customer'));
    await user.click(screen.getByTestId('schedule-new-event'));
    await user.type(screen.getByPlaceholderText('Boiler check'), 'Filter change');
    await user.type(screen.getByRole('textbox', { name: 'Notes' }), 'Bring the 16x25');
    await user.click(within(screen.getByTestId('appointment-form')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('appointment-form')).toBeNull();

    first.unmount();
    renderSchedule('/schedule', homeState('customer'));
    await user.click(screen.getByTestId('schedule-new-event'));
    expect((screen.getByPlaceholderText('Boiler check') as HTMLInputElement).value).toBe('Filter change');
    expect((screen.getByRole('textbox', { name: 'Notes' }) as HTMLTextAreaElement).value).toBe('Bring the 16x25');
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });

  it('lets a co-owner save an event without a Done button', async () => {
    writeMeta({
      key: '',
      homeId: 'home-oak',
      name: 'Oak House',
      address: '12 Oak Street',
      phone: '',
      profileUpdatedAt: '',
      tombstones: [],
      role: 'co_owner',
      coOwner: true,
      isOwner: false,
    });
    const user = userEvent.setup();
    renderSchedule('/schedule', homeState('customer'));
    await user.click(screen.getByTestId('schedule-new-event'));
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    await user.type(screen.getByPlaceholderText('Boiler check'), 'Co-owner walkthrough');
    await user.click(screen.getByRole('button', { name: 'Add event' }));
    expect(await screen.findByText('Co-owner walkthrough')).toBeTruthy();
  });

  it('saves this event only and the series without a Done button', async () => {
    const user = userEvent.setup();
    renderSchedule('/schedule', homeState('customer', [seriesVisit()]));
    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    expect(screen.getByTestId('edit-scope')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();

    await user.click(screen.getByTestId('edit-this-event'));
    expect(screen.getByTestId('occurrence-form')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save this event' }));
    expect(screen.queryByTestId('occurrence-form')).toBeNull();

    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    await user.click(screen.getByTestId('edit-all-events'));
    expect(screen.getByTestId('appointment-form')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    await user.clear(screen.getByPlaceholderText('Boiler check'));
    await user.type(screen.getByPlaceholderText('Boiler check'), 'Piano lesson moved');
    await user.click(screen.getByRole('button', { name: 'Save event' }));
    expect((await screen.findAllByText('Piano lesson moved')).length).toBeGreaterThan(0);
  });

  it('keeps a real provider schedule free of Done and owner event forms', () => {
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
    renderSchedule('/sp/schedule', homeState('provider'));
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New event' })).toBeNull();
    expect(screen.getByTestId('schedule-page')).toBeTruthy();
  });
});
