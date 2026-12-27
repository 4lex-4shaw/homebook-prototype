/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import type { KbItem, State } from '../lib/types';
import { HouseHome } from './houseHome';
import { KnowledgeItem } from './knowledge';

function familyNote(): KbItem {
  return {
    id: 'kb-xl4k5iph7',
    title: 'Watch out',
    body: 'My son is a gremlin. Watch out.',
    category: 'family',
    noteGroup: 'family',
    detail: 'Aidan',
    audienceMode: 'auto',
    audience: ['teacher', 'piano_teacher', 'music_teacher', 'tutor', 'language_tutor', 'babysitter', 'nurse'],
    providerIds: ['all'],
    images: [],
    createdAt: '2026-12-27T20:55:15.067Z',
    updatedAt: '2026-12-27T20:55:42.755Z',
  };
}

function renderHouse(state: State, path = '/house') {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial: state, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/house" element={<HouseHome />} />
              <Route path="/knowledge/:id" element={<KnowledgeItem />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('category note surfacing', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('shows a family note on the owner Homebook and on the note page', () => {
    const state = { ...emptyHomeState(), items: [familyNote()] };
    renderHouse(state);
    expect(screen.getByTestId('homebook-group-family_pets')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Watch out/ })).toBeTruthy();
    cleanup();
    renderHouse(state, '/knowledge/kb-xl4k5iph7');
    expect(screen.getByDisplayValue('My son is a gremlin. Watch out.')).toBeTruthy();
  });

  it('shows the family note to a piano teacher and hides it from a cleaner', () => {
    const pianoState: State = {
      ...emptyHomeState(),
      persona: 'provider',
      activeSpId: 'sp-katye',
      providers: [{
        id: 'sp-katye',
        name: 'Katye',
        kind: 'piano_teacher',
        service: 'Piano',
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
      items: [familyNote()],
    };
    renderHouse(pianoState);
    expect(screen.getByRole('link', { name: /Watch out/ })).toBeTruthy();
    cleanup();

    const cleanerState: State = {
      ...pianoState,
      activeSpId: 'sp-remy',
      providers: [{ ...pianoState.providers[0]!, id: 'sp-remy', name: 'Remy', kind: 'cleaner', service: 'Cleaner' }],
    };
    renderHouse(cleanerState);
    expect(screen.queryByRole('link', { name: /Watch out/ })).toBeNull();
  });

  it('shows only notes tagged to Master bedroom and never system records', () => {
    const state: State = {
      ...emptyHomeState(),
      rooms: [{ id: 'master-bedroom', label: 'Master bedroom', category: 'general', photo: '', blurb: '', hotspots: [] }],
      householdMembers: [{ id: 'mem-freddy', kind: 'pet', name: 'Freddy', detail: '8.5' }],
      items: [
        {
          id: 'kb-bedroom',
          title: 'Blackout shades',
          body: 'Close the shades before guests arrive.',
          category: 'rooms_large_items',
          noteGroup: 'rooms_large_items',
          detail: 'Master bedroom',
          roomId: 'master-bedroom',
          audienceMode: 'auto',
          audience: ['cleaner'],
          providerIds: ['all'],
          images: [],
          createdAt: '2026-12-27T20:55:15.067Z',
        },
        {
          id: 'kb-kitchen',
          title: 'Kitchen towels',
          body: 'Drawer by the sink.',
          category: 'rooms_large_items',
          noteGroup: 'rooms_large_items',
          detail: 'Kitchen',
          roomId: 'kitchen',
          audienceMode: 'auto',
          audience: ['cleaner'],
          providerIds: ['all'],
          images: [],
          createdAt: '2026-12-27T20:55:15.067Z',
        },
        { id: 'owner-profile', title: 'Profile', body: '', category: 'general', audienceMode: 'auto', audience: ['all'], images: [], createdAt: '2026-12-27T20:55:15.067Z' },
        { id: 'notify-prefs', title: 'Notifications', body: '', category: 'general', audienceMode: 'auto', audience: ['all'], images: [], createdAt: '2026-12-27T20:55:15.067Z' },
        { id: 'referrals', title: 'Referrals', body: '', category: 'general', audienceMode: 'auto', audience: ['all'], images: [], createdAt: '2026-12-27T20:55:15.067Z' },
        { id: 'mem-freddy', title: 'Freddy', body: '8.5', category: 'general', audienceMode: 'auto', audience: ['all'], images: [], createdAt: '2026-12-27T20:55:15.067Z' },
      ],
    };
    renderHouse(state, '/house?room=master-bedroom');
    expect(screen.getByText(/Blackout shades/)).toBeTruthy();
    expect(screen.queryByText('Profile')).toBeNull();
    expect(screen.queryByText('Notifications')).toBeNull();
    expect(screen.queryByText('Referrals')).toBeNull();
    expect(screen.queryByText('Freddy')).toBeNull();
    expect(screen.queryByText(/Kitchen towels/)).toBeNull();
  });

  it('shows only notes tagged to Freddy on the pet page for owner and provider', () => {
    const freddyNote: KbItem = {
      id: 'kb-freddy',
      title: 'Evening walk',
      body: 'Use the green harness.',
      category: 'pets',
      noteGroup: 'pets',
      detail: 'Freddy',
      memberId: 'mem-freddy',
      audienceMode: 'auto',
      audience: ['dog_walker', 'pet_sitter', 'babysitter'],
      providerIds: ['all'],
      images: [],
      createdAt: '2026-12-27T20:55:15.067Z',
    };
    const ownerState: State = {
      ...emptyHomeState(),
      householdMembers: [
        { id: 'mem-freddy', kind: 'pet', name: 'Freddy', detail: 'Golden retriever' },
        { id: 'mem-aidan', kind: 'child', name: 'Aidan', detail: '7.5 years old' },
      ],
      items: [freddyNote, familyNote()],
    };
    renderHouse(ownerState, '/house?member=mem-freddy');
    expect(screen.getByText(/Evening walk/)).toBeTruthy();
    expect(screen.queryByText(/Watch out/)).toBeNull();
    expect(screen.queryByText('Profile')).toBeNull();
    cleanup();

    renderHouse({
      ...ownerState,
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
    }, '/house?member=mem-freddy');
    expect(screen.getByText(/Evening walk/)).toBeTruthy();
    expect(screen.queryByText(/Watch out/)).toBeNull();
  });

  it('shows Family/Pets in the same homepage box and uses note counts instead of Cleaner, Note, or 8.5', () => {
    const state: State = {
      ...emptyHomeState(),
      rooms: [{ id: 'master-bedroom', label: 'Master bedroom', category: 'general', photo: '', blurb: 'Primary suite', hotspots: [] }],
      householdMembers: [{ id: 'mem-freddy', kind: 'pet', name: 'Freddy', detail: '8.5' }],
      items: [
        {
          id: 'kb-bedroom',
          title: 'Blackout shades',
          body: 'Close the shades.',
          category: 'rooms_large_items',
          noteGroup: 'rooms_large_items',
          detail: 'Master bedroom',
          roomId: 'master-bedroom',
          audienceMode: 'auto',
          audience: ['cleaner'],
          providerIds: ['all'],
          images: [],
          createdAt: '2026-12-27T20:55:15.067Z',
        },
        {
          id: 'kb-freddy',
          title: 'Evening walk',
          body: 'Use the green harness.',
          category: 'pets',
          noteGroup: 'pets',
          detail: 'Freddy',
          memberId: 'mem-freddy',
          audienceMode: 'auto',
          audience: ['dog_walker', 'pet_sitter', 'babysitter'],
          providerIds: ['all'],
          images: [],
          createdAt: '2026-12-27T20:55:15.067Z',
        },
      ],
    };
    renderHouse(state);
    const box = screen.getByTestId('room-guide');
    expect(box.contains(screen.getByTestId('homebook-group-rooms_large_items'))).toBe(true);
    expect(box.contains(screen.getByTestId('homebook-group-family_pets'))).toBe(true);
    expect(screen.getByTestId('note-count-room-master-bedroom').textContent).toBe('1 note');
    expect(screen.getByTestId('note-count-member-mem-freddy').textContent).toBe('1 note');
    expect(screen.queryByText('Cleaner')).toBeNull();
    expect(screen.queryByText('Note')).toBeNull();
    cleanup();

    renderHouse({
      ...state,
      persona: 'provider',
      activeSpId: 'sp-remy',
      providers: [{
        id: 'sp-remy',
        name: 'Remy',
        kind: 'cleaner',
        service: 'Cleaner',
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
    });
    expect(screen.getByTestId('note-count-room-master-bedroom').textContent).toBe('1 note');
    expect(screen.getByTestId('note-count-member-mem-freddy').textContent).toBe('0 notes');
  });
});
