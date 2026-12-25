/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { writeMode } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import { ProviderFormPage } from './providerForm';

vi.mock('../lib/providerIdentityRemote', () => ({
  lookupProviderAccount: vi.fn(async () => ({
    shareCode: 'abc123def456',
    phone: '9175550148',
    email: 'gail@example.com',
    profile: {
      name: 'Gail Rivera',
      kinds: ['cleaner'],
      trade: 'cleaner',
      bio: 'Existing provider account.',
      rate: 42,
      durationMin: 75,
      phone: '9175550148',
      email: 'gail@example.com',
      slotTemplates: [{ days: [2, 4], start: '09:00', end: '12:00' }],
    },
  })),
  linkProviderAccount: vi.fn(async () => null),
  ensureProviderAccount: vi.fn(async () => null),
  myProviderAccount: vi.fn(async () => null),
  pullProviderBusySlots: vi.fn(async () => []),
  pullProviderScheduleAcrossHomes: vi.fn(async () => []),
}));

vi.mock('../lib/homeMessages', async () => {
  const actual = await vi.importActual<typeof import('../lib/homeMessages')>('../lib/homeMessages');
  return {
    ...actual,
    inviteProviderNow: vi.fn(async () => 'Provider added'),
    ensureProviderOnServer: vi.fn(async () => ''),
  };
});

function renderForm() {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial: emptyHomeState(), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/providers/new']}>
            <Routes>
              <Route path="/providers/new" element={<ProviderFormPage />} />
              <Route path="/invite-qr" element={<p>Invite QR</p>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('Add Provider QR toggle', () => {
  beforeEach(() => {
    localStorage.clear();
    writeMode('home');
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('defaults to the existing form and autofills every field from a provider QR share code', async () => {
    const user = userEvent.setup();
    renderForm();
    expect(screen.getByRole('button', { name: 'Enter details' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('Name')).toBeTruthy();

    await user.click(screen.getByTestId('add-provider-qr-toggle'));
    expect(screen.getByTestId('add-provider-qr')).toBeTruthy();
    await user.type(screen.getByTestId('provider-share-code'), 'homebook-provider:abc123def456');
    await user.click(screen.getByRole('button', { name: 'Fill from QR' }));

    expect(await screen.findByDisplayValue('Gail Rivera')).toBeTruthy();
    expect(screen.getByLabelText('Phone number')).toHaveProperty('value', '9175550148');
    expect(screen.getByLabelText('Email')).toHaveProperty('value', 'gail@example.com');
    expect(screen.getByLabelText('Rate')).toHaveProperty('value', '42.00');
    expect(screen.getByRole('button', { name: 'Cleaner' }).getAttribute('aria-pressed')).toBe('true');
  });
});
