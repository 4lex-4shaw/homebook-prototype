/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { HouseholdProvider } from '../lib/householdContext';
import { demoRooms } from '../lib/rooms';
import { StoreProvider } from '../lib/store';
import type { State } from '../lib/types';
import { HouseHome } from './houseHome';
import { HouseholdPage } from './v3';

function homeWithFamilyAndPets(): State {
  return {
    ...emptyHomeState(),
    rooms: demoRooms(),
    householdMembers: [
      { id: 'mem-aidan', kind: 'child', name: 'Aidan', age: 8, detail: 'School pickup at 3' },
      { id: 'mem-freddy', kind: 'pet', name: 'Freddy', detail: 'Golden retriever' },
      { id: 'mem-pepper', kind: 'pet', name: 'Pepper', detail: 'Cat · Indoor' },
    ],
  };
}

function renderHomebook(path = '/house') {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial: homeWithFamilyAndPets(), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/house" element={<HouseHome />} />
              <Route path="/household" element={<HouseholdPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('Homebook family and pet navigation', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('keeps Family and Pets sections off the Homebook home page', () => {
    renderHomebook();

    expect(screen.queryByTestId('homebook-group-family')).toBeNull();
    expect(screen.queryByTestId('homebook-group-pets')).toBeNull();
    expect(screen.queryByRole('link', { name: /Aidan/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Freddy/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Pepper/ })).toBeNull();
    expect(screen.getByTestId('homebook-group-rooms_large_items')).toBeTruthy();
  });

  it('keeps the Pets room guide off the Homebook home page', () => {
    renderHomebook();
    expect(screen.queryByRole('link', { name: /Pets ·/ })).toBeNull();
  });
});
