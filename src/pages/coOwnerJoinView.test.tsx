/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { HouseholdProvider } from '../lib/householdContext';
import { META_KEY, MODE_KEY } from '../lib/householdCache';
import { StoreProvider } from '../lib/store';
import type { State } from '../lib/types';
import { CustomerHome } from './home';
import { ProfilePage } from './v3';

function syncedOwnerHome(): State {
  return {
    ...emptyHomeState(),
    providers: [{
      id: 'sp-maria',
      name: 'Maria Alvarez',
      kind: 'cleaner',
      service: 'Cleaner',
      bio: '',
      rate: 45,
      durationMin: 120,
      venmo: '',
      zelle: '',
      phone: '',
      active: true,
      bookable: true,
      color: '#165B33',
      slotTemplates: [],
    }],
    items: [
      {
        id: 'note-wifi',
        title: 'Wi-Fi',
        body: 'Network Chelsea4B',
        category: 'wifi',
        audienceMode: 'auto',
        audience: ['all'],
        images: [],
        createdAt: '2026-12-22T01:00:00.000Z',
      },
      {
        id: 'note-laundry',
        title: 'How to run the laundry',
        body: 'Use the delicate cycle.',
        category: 'laundry',
        audienceMode: 'auto',
        audience: ['cleaner'],
        images: [],
        createdAt: '2026-12-22T01:00:00.000Z',
      },
    ],
    rooms: [{
      id: 'kitchen',
      label: 'Kitchen',
      category: 'kitchen',
      photo: '',
      blurb: 'Espresso and dishwasher',
      hotspots: [],
    }],
    householdMembers: [{
      id: 'mem-freddy',
      kind: 'pet',
      name: 'Freddy',
      detail: 'Golden retriever',
    }],
    ownerProfile: {
      name: 'Alex Owner',
      phone: '9175550148',
      email: 'owner@example.com',
      venmo: '',
      zelle: '',
      nickname: 'Chelsea apartment',
      entryNote: '',
    },
  };
}

function openCoOwnerHome(state: State) {
  localStorage.setItem(MODE_KEY, 'home');
  localStorage.setItem(META_KEY, JSON.stringify({
    key: '',
    homeId: 'home-1',
    name: 'Chelsea apartment',
    address: '412 West 22nd Street, Apt 4B',
    phone: '9175550148',
    profileUpdatedAt: '2026-12-22T01:00:00.000Z',
    tombstones: [],
    role: 'co_owner',
    isOwner: false,
    coOwner: true,
  }));
  localStorage.setItem(HOME_STORAGE_KEY, JSON.stringify(state));
}

function renderCoOwner(path: '/' | '/profile') {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial: syncedOwnerHome(), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            {path === '/profile' ? <ProfilePage /> : <CustomerHome />}
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('new co-owner home view', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('shows the inviting owner home and skips Quick Setup on a fresh browser', () => {
    openCoOwnerHome(syncedOwnerHome());
    renderCoOwner('/');

    expect(screen.getByTestId('own-home')).toBeTruthy();
    expect(screen.queryByTestId('quick-setup')).toBeNull();
    expect(screen.queryByTestId('welcome-onboarding')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Add your home' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'How will you use Homebook?' })).toBeNull();
    expect(screen.getByText('Chelsea apartment')).toBeTruthy();
    expect(screen.getByText('Maria Alvarez')).toBeTruthy();
    expect(screen.getByText(/Kitchen/)).toBeTruthy();
    expect(screen.getByText(/Freddy/)).toBeTruthy();
    expect(screen.getAllByText('How to run the laundry').length).toBeGreaterThan(0);
  });

  it('still hides Quick Setup when the owner dismissed it and the home is only partly filled', () => {
    const sparse = {
      ...emptyHomeState(),
      rooms: [{
        id: 'kitchen',
        label: 'Kitchen',
        category: 'kitchen' as const,
        photo: '',
        blurb: 'Espresso and dishwasher',
        hotspots: [],
      }],
      householdMembers: [{
        id: 'mem-freddy',
        kind: 'pet' as const,
        name: 'Freddy',
        detail: 'Golden retriever',
      }],
    };
    openCoOwnerHome(sparse);
    renderCoOwner('/');

    expect(screen.queryByTestId('quick-setup')).toBeNull();
    expect(screen.getByText(/Kitchen/)).toBeTruthy();
    expect(screen.getByText(/Freddy/)).toBeTruthy();
  });

  it('labels the invited owner profile uniformly as Owner', () => {
    openCoOwnerHome(syncedOwnerHome());
    renderCoOwner('/profile');

    expect(screen.getAllByText('Owner').length).toBeGreaterThan(0);
    expect(screen.queryByText('Co-owner')).toBeNull();
    expect(screen.queryByText('Primary Owner')).toBeNull();
  });
});
