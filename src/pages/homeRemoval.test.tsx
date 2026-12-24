/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RestockQueue } from '../components/RestockQueue';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { loadHomeState } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import type { State } from '../lib/types';
import { HouseHome } from './houseHome';
import { KnowledgeItem } from './knowledge';
import { HouseholdPage } from './v3';

function renderHome(path: string, initial: State) {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/house" element={<HouseHome />} />
              <Route path="/household" element={<HouseholdPage />} />
              <Route path="/knowledge/:id" element={<KnowledgeItem />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('removing rooms, items, and other added entries', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('adds a room, removes it after confirmation, and keeps it gone after reload', async () => {
    const user = userEvent.setup();
    renderHome('/house', emptyHomeState());

    await user.type(screen.getByLabelText('Room name'), 'Office Nook');
    await user.click(screen.getByRole('button', { name: 'Add room' }));
    expect(await screen.findByRole('link', { name: /Office Nook/ })).toBeTruthy();

    await user.click(screen.getByRole('link', { name: /Office Nook/ }));
    await user.click(await screen.findByTestId('remove-room'));
    expect(screen.getByRole('heading', { name: 'Remove this room?' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.getByTestId('remove-room')).toBeTruthy();

    await user.click(screen.getByTestId('remove-room'));
    const confirmRoomButtons = screen.getAllByRole('button', { name: 'Remove room' });
    await user.click(confirmRoomButtons[confirmRoomButtons.length - 1]!);
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /Office Nook/ })).toBeNull();
    });
    expect(screen.getByText('No rooms yet.')).toBeTruthy();

    cleanup();
    const reloaded = loadHomeState();
    expect(reloaded.rooms ?? []).toEqual([]);
    renderHome('/house', reloaded);
    expect(screen.queryByRole('link', { name: /Office Nook/ })).toBeNull();
    expect(screen.getByText('No rooms yet.')).toBeTruthy();
  });

  it('adds a household member, removes them, and keeps them gone after reload', async () => {
    const user = userEvent.setup();
    renderHome('/household', emptyHomeState());

    await user.click(screen.getByRole('button', { name: '+ Add' }));
    await user.type(screen.getByLabelText('Name'), 'Pepper');
    await user.selectOptions(screen.getByLabelText('Type'), 'pet');
    await user.click(screen.getByRole('button', { name: 'Save member' }));
    expect(await screen.findByText('Pepper')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await user.click(screen.getByRole('button', { name: 'Remove member' }));
    await waitFor(() => {
      expect(screen.queryByText('Pepper')).toBeNull();
    });

    cleanup();
    const reloaded = loadHomeState();
    expect(reloaded.householdMembers ?? []).toEqual([]);
    renderHome('/household', reloaded);
    expect(screen.queryByText('Pepper')).toBeNull();
  });

  it('adds a note, deletes it, and keeps it gone after reload', async () => {
    const user = userEvent.setup();
    const initial = emptyHomeState();
    initial.items = [{
      id: 'kb-laundry-rule',
      title: 'Wash towels separately',
      body: 'Use the delicate cycle.',
      category: 'laundry',
      audienceMode: 'auto',
      audience: ['all'],
      images: [],
      createdAt: '2026-12-24T10:00:00.000Z',
      updatedAt: '2026-12-24T10:00:00.000Z',
    }];
    renderHome('/knowledge/kb-laundry-rule', initial);

    await user.click(screen.getByRole('button', { name: 'Delete note' }));
    const confirmButtons = screen.getAllByRole('button', { name: 'Delete note' });
    await user.click(confirmButtons[confirmButtons.length - 1]!);
    await waitFor(() => {
      expect(loadHomeState().items.find((item) => item.id === 'kb-laundry-rule')).toBeUndefined();
    });

    cleanup();
    renderHome('/house', loadHomeState());
    expect(screen.queryByText('Wash towels separately')).toBeNull();
  });

  it('removes a restock item from the queue and keeps it gone after reload', async () => {
    const user = userEvent.setup();
    const initial = emptyHomeState();
    initial.issues = [{
      id: 'iss-soap',
      kind: 'restock',
      title: 'Dish soap is low',
      room: 'Kitchen',
      urgency: 'soon',
      status: 'open',
      spId: 'sp-maria',
      note: '',
      createdAt: '2026-12-24T10:00:00.000Z',
    }];
    render(
      <HouseholdProvider>
        <StoreProvider boot={{ initial, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
          <ToastProvider>
            <RestockQueue />
          </ToastProvider>
        </StoreProvider>
      </HouseholdProvider>,
    );

    expect(screen.getByText('Dish soap is low')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await user.click(screen.getByRole('button', { name: 'Remove item' }));
    await waitFor(() => {
      expect(screen.queryByText('Dish soap is low')).toBeNull();
    });

    cleanup();
    expect(loadHomeState().issues ?? []).toEqual([]);
  });

  it('hides room remove controls from providers', async () => {
    const initial = emptyHomeState();
    initial.persona = 'provider';
    initial.activeSpId = 'sp-maria';
    initial.rooms = [{
      id: 'office-nook',
      label: 'Office Nook',
      category: 'general',
      photo: '',
      blurb: 'New room',
      hotspots: [],
    }];
    renderHome('/house?room=office-nook', initial);
    expect(await screen.findByTestId('room-card')).toBeTruthy();
    expect(screen.queryByTestId('remove-room')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove room' })).toBeNull();
  });

  it('removes a 1-time note and keeps it gone after reload', async () => {
    const user = userEvent.setup();
    const initial = emptyHomeState();
    initial.oneTimeNotes = [{
      id: 'otn-keys',
      visitId: 'visit-1',
      body: 'Spare keys are with the doorman.',
      expiresAt: '2099-01-01T00:00:00.000Z',
      requireReceipt: false,
      createdAt: '2026-12-24T10:00:00.000Z',
    }];
    renderHome('/house?tab=onetime', initial);
    expect(screen.getByText('Spare keys are with the doorman.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await user.click(screen.getByRole('button', { name: 'Remove note' }));
    await waitFor(() => {
      expect(screen.queryByText('Spare keys are with the doorman.')).toBeNull();
    });

    cleanup();
    expect(loadHomeState().oneTimeNotes ?? []).toEqual([]);
  });
});
