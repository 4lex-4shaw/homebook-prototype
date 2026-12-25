/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { HouseholdProvider } from '../lib/householdContext';
import { META_KEY, MODE_KEY } from '../lib/householdCache';
import { StoreProvider } from '../lib/store';
import { convergeHousehold, type RemoteRecord } from '../lib/household';
import { CustomerHome } from './home';

const FULTON = 'c56fe44e-b814-4ffa-8937-c95a383381f8';

const fultonRecords: RemoteRecord[] = [
  {
    kind: 'note',
    id: 'mem-1798129099936',
    updated_at: '2026-12-24T16:18:37.4+00:00',
    deleted_at: null,
    payload: {
      id: 'mem-1798129099936',
      body: '8.5',
      kind: 'pet',
      name: 'Freddy',
      photo: 'storage:c56fe44e-b814-4ffa-8937-c95a383381f8/members/member-mem-1798129099936-1798129116731.jpg',
      title: 'Freddy',
      detail: '8.5',
      images: [],
      audience: ['all'],
      category: 'general',
      updatedAt: '2026-12-24T16:18:37.4+00:00',
      recordType: 'household_member',
    },
  },
  {
    kind: 'note',
    id: 'room-kitchen',
    updated_at: '2026-12-25T02:02:07.141Z',
    deleted_at: null,
    payload: {
      id: 'room-kitchen',
      body: 'New room',
      blurb: 'New room',
      label: 'Kitchen',
      photo: 'storage:c56fe44e-b814-4ffa-8937-c95a383381f8/rooms/room-kitchen-1798164125692.jpg',
      title: 'Kitchen',
      images: [{ id: 'room-photo-kitchen', src: 'storage:c56fe44e-b814-4ffa-8937-c95a383381f8/rooms/room-kitchen-1798164125692.jpg', caption: 'Kitchen' }],
      photos: [{ id: 'room-photo-kitchen', src: 'storage:c56fe44e-b814-4ffa-8937-c95a383381f8/rooms/room-kitchen-1798164125692.jpg' }],
      roomId: 'kitchen',
      audience: ['all'],
      category: 'general',
      hotspots: [],
      createdAt: '2026-12-25T02:02:07.141Z',
      updatedAt: '2026-12-25T02:02:07.141Z',
      recordType: 'room',
      providerIds: ['all'],
      audienceMode: 'override',
    },
  },
  {
    kind: 'note',
    id: 'notify-prefs',
    updated_at: '2026-12-24T16:09:32.18+00:00',
    deleted_at: null,
    payload: {
      id: 'notify-prefs',
      body: '',
      title: 'Notifications',
      events: { door: 'immediate' },
      images: [],
      audience: ['all'],
      category: 'general',
      updatedAt: '2026-12-24T16:09:32.18+00:00',
      digestHour: 18,
      recordType: 'notify_prefs',
    },
  },
  {
    kind: 'provider',
    id: 'sp-anabanana-my1y3hx3',
    updated_at: '2026-12-25T17:59:21.487792+00:00',
    deleted_at: null,
    payload: {
      id: 'sp-anabanana-my1y3hx3',
      bio: 'House manager for the apartment.',
      kind: 'house_manager',
      name: 'Ana Banana',
      rate: 50,
      color: '#8a5a12',
      email: '',
      kinds: ['house_manager', 'cleaner', 'teacher', 'babysitter'],
      notes: '',
      phone: '5083082958',
      trade: 'house_manager',
      venmo: '',
      zelle: '',
      active: true,
      company: '',
      service: 'House manager · Cleaner · Teacher · Babysitter',
      website: '',
      bookable: true,
      language: 'en',
      updatedAt: '2026-12-25T17:59:21.487792+00:00',
      durationMin: 60,
      serviceArea: '',
      slotTemplates: [{ end: '12:00', days: [1, 2, 3, 4, 5], start: '09:00' }],
      preferredContact: 'text',
    },
  },
  {
    kind: 'visit',
    id: 'visit-oxu2feysg',
    updated_at: '2026-12-25T02:12:22.049Z',
    deleted_at: null,
    payload: {
      id: 'visit-oxu2feysg',
      end: '2026-12-25T17:00:00.000Z',
      spId: 'sp-anabanana-my1y3hx3',
      start: '2026-12-25T14:00:00.000Z',
      amount: 50,
      status: 'scheduled',
      clientId: 'self',
      updatedAt: '2026-12-25T02:12:22.049Z',
      paymentStatus: 'unpaid',
    },
  },
];

describe('signed-in owner boot after pull', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(MODE_KEY, 'home');
    localStorage.setItem(META_KEY, JSON.stringify({
      key: 'FULTONKEYFULTONKEYFULTONKEY12',
      homeId: FULTON,
      name: '130 Fulton St',
      address: '130 Fulton St, 6A, New York City, NY 10038',
      phone: '9174992203',
      profileUpdatedAt: '2026-12-25T00:00:00.000Z',
      tombstones: [],
      role: 'customer',
      isOwner: true,
    }));
    localStorage.setItem(HOME_STORAGE_KEY, JSON.stringify(emptyHomeState()));
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('renders the owner home after converging live Fulton records', () => {
    const merged = convergeHousehold(emptyHomeState(), fultonRecords, [], undefined);
    const again = convergeHousehold(merged, fultonRecords, [], '2026-12-25T19:50:00.000Z');
    render(
      <HouseholdProvider>
        <StoreProvider boot={{ initial: again, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
          <ToastProvider>
            <MemoryRouter>
              <CustomerHome />
            </MemoryRouter>
          </ToastProvider>
        </StoreProvider>
      </HouseholdProvider>,
    );
    expect(screen.getByTestId('own-home')).toBeTruthy();
    expect(screen.getByText('130 Fulton St')).toBeTruthy();
  });

  it('still renders when a pulled note is missing title, body, images, and audience', () => {
    const broken: RemoteRecord[] = [
      {
        kind: 'note',
        id: 'broken-note',
        updated_at: '2026-12-25T19:50:00.000Z',
        deleted_at: null,
        payload: { id: 'broken-note' },
      },
    ];
    const merged = convergeHousehold(emptyHomeState(), broken, [], '2026-12-25T19:49:00.000Z');
    render(
      <HouseholdProvider>
        <StoreProvider boot={{ initial: merged, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
          <ToastProvider>
            <MemoryRouter>
              <CustomerHome />
            </MemoryRouter>
          </ToastProvider>
        </StoreProvider>
      </HouseholdProvider>,
    );
    expect(screen.getByTestId('own-home')).toBeTruthy();
  });
});
