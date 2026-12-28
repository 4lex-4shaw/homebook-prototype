/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/ui';
import { freshState, STORAGE_KEY } from '../data/load';
import { MODE_KEY, writeMode } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import type { State } from '../lib/types';
import { HouseHome } from './houseHome';

function renderHouse(state: State, path: string) {
  writeMode('demo');
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial: state, storageKey: STORAGE_KEY, fresh: freshState, trackUpdates: false }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/house" element={<HouseHome />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

function kitchenCount(): number {
  return Number.parseInt(screen.getByTestId('note-count-room-kitchen').textContent ?? '0', 10);
}

describe('demo Kitchen note counts', () => {
  beforeEach(() => {
    localStorage.clear();
    writeMode('demo');
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('matches the homepage Kitchen count to Kitchen cards for the owner and every provider persona', () => {
    const owner = freshState();
    renderHouse(owner, '/house');
    const ownerCount = kitchenCount();
    cleanup();
    renderHouse(owner, '/house?room=kitchen');
    expect(screen.queryByText('Espresso Machine Descale')).toBeNull();
    expect(screen.queryByText('Trash & Compost Bins')).toBeNull();
    expect(screen.queryAllByTestId('scoped-note')).toHaveLength(ownerCount);
    cleanup();

    for (const provider of owner.providers) {
      const helper: State = { ...freshState(), persona: 'provider', activeSpId: provider.id };
      renderHouse(helper, '/house');
      const count = kitchenCount();
      cleanup();
      renderHouse(helper, '/house?room=kitchen');
      expect(screen.queryByText('Espresso Machine Descale')).toBeNull();
      expect(screen.queryByText('Trash & Compost Bins')).toBeNull();
      expect(screen.queryAllByTestId('scoped-note')).toHaveLength(count);
      cleanup();
    }

    expect(localStorage.getItem(MODE_KEY)).toBe('demo');
  });
});
