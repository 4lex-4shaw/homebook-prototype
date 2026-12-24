/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

  it('sends family and pet cards on the home page to Household Members', async () => {
    const user = userEvent.setup();
    renderHomebook();

    const aidan = screen.getByRole('link', { name: /Aidan/ });
    const freddy = screen.getByRole('link', { name: /Freddy/ });
    const pepper = screen.getByRole('link', { name: /Pepper/ });
    expect(aidan.getAttribute('href')).toBe('/household');
    expect(freddy.getAttribute('href')).toBe('/household');
    expect(pepper.getAttribute('href')).toBe('/household');

    await user.click(freddy);
    expect(await screen.findByRole('heading', { name: 'Household Members' })).toBeTruthy();
    expect(screen.getByText('Freddy')).toBeTruthy();
    expect(screen.getByText('Aidan · Age 8')).toBeTruthy();
    expect(screen.getByText('Pepper')).toBeTruthy();
  });

  it('keeps the Pets room guide on the pets room route', () => {
    renderHomebook();
    const petsRoom = screen.getByRole('link', { name: /Pets ·/ });
    expect(petsRoom.getAttribute('href')).toBe('/house?room=pets');
  });
});
