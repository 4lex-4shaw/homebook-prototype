/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import type { State } from '../lib/types';
import { HouseHome } from './houseHome';
import { KnowledgeItem } from './knowledge';

function ownerState(patch: Partial<State> = {}): State {
  return {
    ...emptyHomeState(),
    rooms: [{ id: 'kitchen', label: 'Kitchen', category: 'kitchen', photo: '', blurb: '', hotspots: [] }],
    householdMembers: [
      { id: 'mem-leo', kind: 'child', name: 'Leo Chen', detail: 'Piano' },
      { id: 'mem-miso', kind: 'pet', name: 'Miso', detail: 'Shiba' },
    ],
    ...patch,
  };
}

function renderApp(state: State, path = '/house') {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial: state, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/house" element={<HouseHome />} />
              <Route path="/knowledge/new" element={<KnowledgeItem />} />
              <Route path="/knowledge/:id" element={<KnowledgeItem />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('Add Family/Pet homepage action', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('shows one Add Family/Pet button for owners and co-owners, including empty Family/Pets lists', () => {
    renderApp(ownerState({ householdMembers: [] }));
    expect(screen.getByTestId('add-category-family-pets').textContent).toBe('Add Family/Pet');
    expect(screen.queryByText('Add Family')).toBeNull();
    expect(screen.queryByText('Add Pet')).toBeNull();
    cleanup();

    renderApp(ownerState({ persona: 'customer' }));
    expect(screen.getByRole('link', { name: 'Add Family/Pet' })).toBeTruthy();
  });

  it('hides Add Family/Pet from providers', () => {
    renderApp(ownerState({
      persona: 'provider',
      activeSpId: 'sp-jordan',
      providers: [{
        id: 'sp-jordan',
        name: 'Jordan',
        kind: 'dog_walker',
        service: 'Walker',
        bio: '',
        rate: 0,
        durationMin: 60,
        venmo: '',
        zelle: '',
        phone: '',
        active: true,
        bookable: true,
        color: '#165B33',
        slotTemplates: [],
      }],
    }));
    expect(screen.queryByTestId('add-category-family-pets')).toBeNull();
    expect(screen.getByTestId('homebook-group-family_pets')).toBeTruthy();
  });

  it('lets the owner choose Family or Pets, then saves through the same note path and updates homepage lists', async () => {
    const user = userEvent.setup();
    renderApp(ownerState(), '/house');
    await user.click(screen.getByTestId('add-category-family-pets'));
    expect(screen.getByTestId('family-pets-choice-hint')).toBeTruthy();
    expect(screen.getByTestId('note-group-family')).toBeTruthy();
    expect(screen.getByTestId('note-group-pets')).toBeTruthy();
    expect(screen.queryByTestId('note-group-rooms_large_items')).toBeNull();

    await user.click(screen.getByTestId('note-group-family'));
    await user.selectOptions(screen.getByTestId('note-scope-select'), 'member:mem-leo');
    await user.type(screen.getByLabelText('Title'), 'Leo snack QA');
    await user.type(screen.getByLabelText('Note'), 'Nut-free snacks only.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByDisplayValue('Nut-free snacks only.')).toBeTruthy();

    cleanup();
    renderApp(ownerState({
      items: [{
        id: 'kb-leo-snack',
        title: 'Leo snack QA',
        body: 'Nut-free snacks only.',
        category: 'family',
        noteGroup: 'family',
        detail: 'Leo Chen',
        memberId: 'mem-leo',
        audienceMode: 'auto',
        audience: ['teacher', 'piano_teacher', 'music_teacher', 'tutor', 'language_tutor', 'babysitter', 'nurse'],
        providerIds: ['all'],
        images: [],
        createdAt: '2026-12-28T00:00:00.000Z',
      }],
    }), '/house');
    expect(screen.getByTestId('note-count-member-mem-leo').textContent).toBe('1 note');

    cleanup();
    renderApp(ownerState(), '/knowledge/new?group=family_pets');
    await user.click(screen.getByTestId('note-group-pets'));
    await user.selectOptions(screen.getByTestId('note-scope-select'), 'member:mem-miso');
    await user.type(screen.getByLabelText('Title'), 'Miso harness QA');
    await user.type(screen.getByLabelText('Note'), 'Use the green harness.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByDisplayValue('Use the green harness.')).toBeTruthy();
  });
});
