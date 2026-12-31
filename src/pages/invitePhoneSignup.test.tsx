/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { HouseholdProvider } from '../lib/householdContext';
import { PENDING_INVITE_KEY } from '../lib/pendingInvite';
import { HelperInvitePage } from './helperInvite';
import { Onboarding } from './welcome';

const phoneEntryStatus = vi.fn();
const requestPhoneOtp = vi.fn();

vi.mock('../lib/account', async () => {
  const actual = await vi.importActual<typeof import('../lib/account')>('../lib/account');
  return {
    ...actual,
    sessionEmail: vi.fn(async () => null),
    sessionSignedIn: vi.fn(async () => false),
    listAccountHomes: vi.fn(async () => []),
    phoneEntryStatus: (...args: unknown[]) => phoneEntryStatus(...args),
    requestPhoneOtp: (...args: unknown[]) => requestPhoneOtp(...args),
  };
});

vi.mock('../lib/inviteRemote', async () => {
  const actual = await vi.importActual<typeof import('../lib/inviteRemote')>('../lib/inviteRemote');
  return {
    ...actual,
    lookupMagicInvite: vi.fn(async (token: string) => {
      if (token === 'live-co-owner') {
        return {
          token,
          homeName: '130 Fulton St',
          address: '130 Fulton St',
          helperName: 'Jamie Chen',
          role: 'co_owner',
          language: 'en',
          contact: 'jamie@example.com',
          inviteKind: 'co_owner',
          homeId: 'home-fulton',
          createdAt: '2026-12-21T00:00:00.000Z',
          expiresAt: '2027-12-21T00:00:00.000Z',
        };
      }
      if (token === 'live-helper') {
        return {
          token,
          homeName: '130 Fulton St',
          address: '130 Fulton St',
          helperName: 'Maria Alvarez',
          role: 'Cleaner',
          language: 'en',
          contact: 'maria@cleanpro.co',
          inviteKind: 'provider',
          homeId: 'home-fulton',
          createdAt: '2026-12-21T00:00:00.000Z',
          expiresAt: '2027-12-21T00:00:00.000Z',
        };
      }
      return null;
    }),
    magicInviteHasEnded: vi.fn(async () => false),
  };
});

function renderInvite(token: string) {
  return render(
    <HouseholdProvider>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/invite/${token}`]}>
          <Routes>
            <Route path="/invite/:token" element={<HelperInvitePage />} />
            <Route path="/" element={<p data-testid="signup-landing">Create account landing</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </HouseholdProvider>,
  );
}

describe('invite phone signup keeps the invite', () => {
  beforeEach(() => {
    localStorage.clear();
    phoneEntryStatus.mockReset();
    requestPhoneOtp.mockReset();
    phoneEntryStatus.mockResolvedValue({ paired: false, stored: false, limited: false });
    requestPhoneOtp.mockRejectedValue(Object.assign(new Error('unpaired'), { name: 'PhoneUnpairedError', stored: false }));
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('opens Create account from a co-owner invite with the phone and token kept', async () => {
    const user = userEvent.setup();
    const { PhoneUnpairedError } = await import('../lib/account');
    requestPhoneOtp.mockRejectedValue(new PhoneUnpairedError(false));
    renderInvite('live-co-owner');
    expect(await screen.findByTestId('helper-invite')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'New to Homebook? Create an account' }));
    expect(await screen.findByTestId('signup-landing')).toBeTruthy();
    expect(localStorage.getItem(PENDING_INVITE_KEY)).toBe('live-co-owner');
  });

  it('opens Create account from a helper invite after an unpaired phone', async () => {
    const user = userEvent.setup();
    const { PhoneUnpairedError } = await import('../lib/account');
    requestPhoneOtp.mockRejectedValue(new PhoneUnpairedError(false));
    renderInvite('live-helper');
    expect(await screen.findByTestId('helper-invite')).toBeTruthy();
    await user.type(screen.getByTestId('phone-sign-in-number'), '9175550199');
    await user.click(screen.getByTestId('phone-send-sms'));
    expect(await screen.findByTestId('signup-landing')).toBeTruthy();
    expect(localStorage.getItem(PENDING_INVITE_KEY)).toBe('live-helper');
    expect(localStorage.getItem('homebook.signupPhone')).toContain('9175550199');
  });
});

describe('create account phone check', () => {
  beforeEach(() => {
    localStorage.clear();
    phoneEntryStatus.mockReset();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('tells a paired number to sign in instead of signing in silently', async () => {
    const user = userEvent.setup();
    phoneEntryStatus.mockResolvedValue({ paired: true, stored: true, limited: false });
    render(
      <HouseholdProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={['/']}>
            <Onboarding />
          </MemoryRouter>
        </ToastProvider>
      </HouseholdProvider>,
    );
    await user.click(await screen.findByRole('button', { name: 'New to Homebook? Create an account' }));
    await user.click(screen.getByRole('button', { name: 'Continue as Homeowner →' }));
    await user.click(screen.getByTestId('use-phone-sign-in'));
    await user.type(screen.getByTestId('phone-sign-in-number'), '9175550100');
    await user.click(screen.getByTestId('phone-send-sms'));
    expect(await screen.findByText('This number already has an account')).toBeTruthy();
    expect(screen.getByTestId('phone-sign-in-instead')).toBeTruthy();
    expect(screen.queryByTestId('phone-otp-code')).toBeNull();
  });

  it('continues signup with an unpaired phone prefilled', async () => {
    const user = userEvent.setup();
    phoneEntryStatus.mockResolvedValue({ paired: false, stored: false, limited: false });
    render(
      <HouseholdProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={['/']}>
            <Onboarding />
          </MemoryRouter>
        </ToastProvider>
      </HouseholdProvider>,
    );
    await user.click(await screen.findByRole('button', { name: 'New to Homebook? Create an account' }));
    await user.click(screen.getByRole('button', { name: 'Continue as Homeowner →' }));
    await user.click(screen.getByTestId('use-phone-sign-in'));
    await user.type(screen.getByTestId('phone-sign-in-number'), '9175550199');
    await user.click(screen.getByTestId('phone-send-whatsapp'));
    expect(await screen.findByTestId('signup-phone')).toHaveProperty('value', '+19175550199');
  });
});
