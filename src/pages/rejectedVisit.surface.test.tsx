/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { writeMeta, writeMode } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import { checkInVisit } from '../lib/visitLive';
import type { Provider, State, Visit } from '../lib/types';
import { VisitPage } from './visits';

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

const rejected: Visit = {
  id: 'visit-rejected',
  spId: cleaner.id,
  clientId: 'self',
  start: '2026-12-31T21:00:00.000Z',
  end: '2026-12-31T22:00:00.000Z',
  status: 'scheduled',
  paymentStatus: 'unpaid',
  amount: 40,
  kind: 'booking',
  eventStatus: 'rejected',
  confirmStatus: 'no',
};

function homeState(persona: State['persona']): State {
  return {
    ...emptyHomeState(),
    persona,
    activeSpId: persona === 'provider' ? cleaner.id : '',
    providers: [cleaner],
    visits: [rejected],
    threads: [{ id: 'thread-sp-clean', spId: cleaner.id, clientId: 'self' }],
  };
}

function renderVisit(persona: State['persona']) {
  writeMode('home');
  writeMeta({
    key: 'home-key',
    homeId: 'home-oak',
    name: 'Oak House',
    address: '12 Oak Street',
    phone: '',
    profileUpdatedAt: '',
    tombstones: [],
    role: persona === 'provider' ? 'provider' : 'customer',
    isOwner: persona !== 'provider',
    spId: persona === 'provider' ? cleaner.id : undefined,
  });
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial: homeState(persona), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/visits/visit-rejected']}>
            <Routes>
              <Route path="/visits/:id" element={<VisitPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('rejected visit page', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('shows Rejected and hides live visit actions for the provider', () => {
    renderVisit('provider');
    expect(screen.getAllByText('Rejected').length).toBeGreaterThan(0);
    expect(screen.queryByText('Scheduled')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark completed' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel visit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check in' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Add to Google Calendar' })).toBeNull();
  });

  it('shows Rejected and hides live visit actions for the owner', () => {
    renderVisit('customer');
    expect(screen.getAllByText('Rejected').length).toBeGreaterThan(0);
    expect(screen.queryByText('Scheduled')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark completed' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel visit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Request reschedule' })).toBeNull();
  });

  it('does not check in a rejected visit', () => {
    expect(checkInVisit(rejected).checkedInAt).toBeUndefined();
    expect(checkInVisit(rejected).status).toBe('scheduled');
  });
});
