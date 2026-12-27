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

  it('shows Family and Pets note groups and member pages on the Homebook home page', () => {
    renderHomebook();

    expect(screen.getByTestId('homebook-group-family_pets')).toBeTruthy();
    expect(screen.getByTestId('homebook-group-family')).toBeTruthy();
    expect(screen.getByTestId('homebook-group-pets')).toBeTruthy();
    expect(screen.getByTestId('room-guide').contains(screen.getByTestId('homebook-group-rooms_large_items'))).toBe(true);
    expect(screen.getByTestId('room-guide').contains(screen.getByTestId('homebook-group-family_pets'))).toBe(true);
    expect(screen.getByRole('link', { name: /Aidan/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Freddy/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Pepper/ })).toBeTruthy();
    expect(screen.getByTestId('homebook-group-rooms_large_items')).toBeTruthy();
  });

  it('keeps the Pets room guide on the Homebook home page so pet notes have a room', () => {
    renderHomebook();
    expect(screen.getByRole('link', { name: /Pets ·/ })).toBeTruthy();
  });
});
