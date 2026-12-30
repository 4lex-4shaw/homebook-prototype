/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { writeMode } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { captureLocalProviderInviteSession, PROVIDER_INVITE_SESSION_KEY } from '../lib/providerInviteSession';
import { StoreProvider } from '../lib/store';
import { ProviderFormPage } from './providerForm';
import { ProviderInviteCapturePage } from './providerInviteCapture';

vi.mock('../lib/providerIdentityRemote', () => ({
  lookupProviderAccount: vi.fn(async () => null),
  linkProviderAccount: vi.fn(async () => null),
  relinkProviderAccount: vi.fn(async () => null),
  readdHomeProvider: vi.fn(async (provider: { id: string }) => ({ spId: provider.id, status: 'invited' })),
  readdWaitingOnEmail: (status: string) => status === 'pending_email' || status === 'add_email_required',
  providerEmailPendingNotice: (name: string) => `Saved. ${name.trim() || 'This person'} will join this home after they add and verify their email.`,
  ensureProviderAccount: vi.fn(async () => null),
  myProviderAccount: vi.fn(async () => null),
  pullProviderBusySlots: vi.fn(async () => []),
  pullProviderScheduleAcrossHomes: vi.fn(async () => []),
}));

vi.mock('../lib/homeMessages', async () => {
  const actual = await vi.importActual<typeof import('../lib/homeMessages')>('../lib/homeMessages');
  return {
    ...actual,
    inviteProviderNow: vi.fn(async () => 'Invite sent!'),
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
              <Route path="/people" element={<p>People</p>} />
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

  it('shows a 15-minute invite QR and returns to the form without copying Hourly Rate', async () => {
    const user = userEvent.setup();
    renderForm();
    expect(screen.getByRole('button', { name: 'Send Invite' })).toBeTruthy();

    await user.click(screen.getByTestId('add-provider-qr-toggle'));
    expect(screen.getByRole('button', { name: 'Show Invite QR' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Show Invite QR' }));

    expect(await screen.findByTestId('owner-invite-qr')).toBeTruthy();
    expect(screen.getByTestId('owner-invite-qr-countdown').textContent).toMatch(/Expires in 1[45]:/);

    const stored = JSON.parse(localStorage.getItem(PROVIDER_INVITE_SESSION_KEY) || '[]') as Array<{ token: string }>;
    const token = stored[0]?.token ?? '';
    expect(token).toBeTruthy();
    captureLocalProviderInviteSession(token, {
      name: 'Gail Rivera',
      kinds: ['cleaner'],
      trade: 'cleaner',
      bio: 'Existing provider account.',
      rate: 42,
      durationMin: 75,
      phone: '9175550148',
      email: 'gail@example.com',
    });

    expect(await screen.findByDisplayValue('Gail Rivera')).toBeTruthy();
    expect(screen.getByLabelText('Phone number')).toHaveProperty('value', '9175550148');
    expect(screen.getByLabelText('Email Address')).toHaveProperty('value', 'gail@example.com');
    expect(screen.getByLabelText('Hourly Rate')).toHaveProperty('value', '');
    expect(screen.getByRole('button', { name: 'Cleaner' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Send Invite' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send Invite' })).toHaveProperty('disabled', true);

    await user.type(screen.getByLabelText('Hourly Rate'), '55');
    await user.click(screen.getByRole('button', { name: 'Send Invite' }));
    expect(await screen.findByTestId('invite-sent-copy')).toHaveProperty('textContent', 'Invite sent!');
  });

  it('lets a provider share a profile from the capture page', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByTestId('add-provider-qr-toggle'));
    await user.click(screen.getByRole('button', { name: 'Show Invite QR' }));
    await screen.findByTestId('owner-invite-qr');
    const stored = JSON.parse(localStorage.getItem(PROVIDER_INVITE_SESSION_KEY) || '[]') as Array<{ token: string }>;
    const token = stored[0]?.token ?? '';
    cleanup();
    writeMode('demo');

    render(
      <HouseholdProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={[`/provider-invite/${token}`]}>
            <Routes>
              <Route path="/provider-invite/:token" element={<ProviderInviteCapturePage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </HouseholdProvider>,
    );
    expect(await screen.findByTestId('provider-invite-capture')).toBeTruthy();
    await user.type(await screen.findByLabelText('Name'), 'Gail Rivera');
    await user.type(screen.getByLabelText('Phone number (required)'), '9175550148');
    expect(screen.getByRole('button', { name: 'Share profile' })).toHaveProperty('disabled', true);
    await user.type(screen.getByLabelText('Email Address (required)'), 'gail@example.com');
    await user.click(screen.getByRole('button', { name: 'Cleaner' }));
    await user.click(screen.getByRole('button', { name: 'Share profile' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Profile shared' })).toBeTruthy();
    });
  });
});
