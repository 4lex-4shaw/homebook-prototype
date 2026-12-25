/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { writeMode } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { PROVIDER_INVITE_SESSION_KEY } from '../lib/providerInviteSession';
import { HelperInvitePage } from './helperInvite';
import { ProviderInviteCapturePage } from './providerInviteCapture';

vi.mock('../lib/account', async () => {
  const actual = await vi.importActual<typeof import('../lib/account')>('../lib/account');
  return {
    ...actual,
    sessionEmail: vi.fn(async () => null),
    requestEmailOtp: vi.fn(async () => undefined),
    listAccountHomes: vi.fn(async () => []),
    acceptInvites: vi.fn(async () => []),
  };
});

vi.mock('../lib/inviteRemote', async () => {
  const actual = await vi.importActual<typeof import('../lib/inviteRemote')>('../lib/inviteRemote');
  return {
    ...actual,
    lookupMagicInvite: vi.fn(async () => null),
    magicInviteHasEnded: vi.fn(async () => false),
    acceptLiveHelperInvite: vi.fn(async () => ({ homeId: '', spId: '' })),
  };
});

vi.mock('../lib/providerIdentityRemote', () => ({
  lookupProviderAccount: vi.fn(async () => null),
  linkProviderAccount: vi.fn(async () => null),
  ensureProviderAccount: vi.fn(async () => null),
  myProviderAccount: vi.fn(async () => null),
  pullProviderBusySlots: vi.fn(async () => []),
  pullProviderScheduleAcrossHomes: vi.fn(async () => []),
}));

function renderInvite(token: string) {
  return render(
    <HouseholdProvider>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/invite/${token}`]}>
          <Routes>
            <Route path="/invite/:token" element={<HelperInvitePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </HouseholdProvider>,
  );
}

const DEFAULT_UA = window.navigator.userAgent;

describe('invite-accepted Home Screen instructions', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      get: () => DEFAULT_UA,
    });
  });

  it('shows the shared Home Screen guide after a provider magic-link or QR packet opens', async () => {
    const user = userEvent.setup();
    renderInvite('demo-helper-maria');
    expect(await screen.findByTestId('helper-invite')).toBeTruthy();
    await user.type(screen.getByTestId('invite-phone-input'), '9175550148');
    await user.click(screen.getByTestId('invite-open-packet'));
    expect(await screen.findByTestId('helper-packet')).toBeTruthy();
    expect(screen.getByTestId('add-to-home-screen-guide')).toBeTruthy();
    await user.click(screen.getByTestId('open-my-home'));
    expect(await screen.findByTestId('invite-joined-homescreen')).toBeTruthy();
    expect(screen.getByTestId('add-to-home-screen-guide')).toBeTruthy();
    expect(screen.getByTestId('invite-joined-continue')).toBeTruthy();
  });

  it('shows the shared Home Screen guide after an SMS invite packet opens', async () => {
    const user = userEvent.setup();
    renderInvite('demo-helper-sms');
    expect(await screen.findByTestId('helper-invite')).toBeTruthy();
    await user.type(screen.getByTestId('invite-email-input'), 'jordan@example.com');
    await user.click(screen.getByTestId('invite-open-packet'));
    expect(await screen.findByTestId('helper-packet')).toBeTruthy();
    expect(screen.getByTestId('add-to-home-screen-guide')).toBeTruthy();
  });

  it('shows the shared Home Screen guide on the co-owner invite success state', async () => {
    const user = userEvent.setup();
    renderInvite('demo-co-owner');
    expect(await screen.findByTestId('helper-invite')).toBeTruthy();
    await user.type(screen.getByTestId('invite-phone-input'), '9175550199');
    await user.click(screen.getByTestId('invite-open-packet'));
    expect(await screen.findByTestId('co-owner-accepted')).toBeTruthy();
    expect(screen.getByTestId('add-to-home-screen-guide')).toBeTruthy();
    expect(screen.getByTestId('invite-joined-continue')).toBeTruthy();
  });

  it('shows Copy invite link for Safari on an iPhone Chrome invite landing', async () => {
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1',
    });
    renderInvite('demo-helper-maria');
    expect(await screen.findByTestId('helper-invite')).toBeTruthy();
    expect(screen.getByTestId('safari-handoff-pre')).toBeTruthy();
    expect(screen.getByTestId('copy-invite-for-safari')).toBeTruthy();
  });

  it('shows the shared Home Screen guide after a provider QR handshake succeeds', async () => {
    const user = userEvent.setup();
    writeMode('demo');
    const token = 'providerqrinvite01';
    localStorage.setItem(PROVIDER_INVITE_SESSION_KEY, JSON.stringify([{
      token,
      homeId: 'home-1',
      homeName: 'Chelsea apartment',
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      status: 'open',
    }]));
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
    await user.type(screen.getByLabelText('Email Address (required)'), 'gail@example.com');
    await user.click(screen.getByRole('button', { name: 'Cleaner' }));
    await user.click(screen.getByRole('button', { name: 'Share profile' }));
    expect(await screen.findByTestId('provider-invite-joined')).toBeTruthy();
    expect(screen.getByTestId('add-to-home-screen-guide')).toBeTruthy();
    expect(screen.getByTestId('invite-joined-continue')).toBeTruthy();
  });
});

