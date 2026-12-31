/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmedEmailGate, resetProviderHomeSyncForTests } from './ConfirmedEmailGate';

const syncMyProviderHomes = vi.fn(async () => undefined);
const listAccountHomes = vi.fn(async (_options?: { fresh?: boolean }) => []);
const forgetAccountHomesCache = vi.fn();
const sessionUserId = vi.fn(async () => 'phone-user');

const sessionSignedIn = vi.fn();
const sessionVerifiedEmail = vi.fn();
const getSession = vi.fn();

vi.mock('../lib/account', () => ({
  sessionSignedIn: (...args: unknown[]) => sessionSignedIn(...args),
  sessionVerifiedEmail: (...args: unknown[]) => sessionVerifiedEmail(...args),
  sessionPhoneAccount: async () => {
    const { data } = await getSession();
    const identities = data?.session?.user?.identities ?? [];
    return identities.length > 0 && identities.every((row: { provider?: string }) => row.provider === 'phone');
  },
  requestAccountEmail: vi.fn(async () => undefined),
  sessionUserId: () => sessionUserId(),
  listAccountHomes: (options?: { fresh?: boolean }) => listAccountHomes(options),
  forgetAccountHomesCache: () => forgetAccountHomesCache(),
  signOutAccount: vi.fn(async () => undefined),
  CONFIRM_EMAIL_COPY: 'Check your email.',
}));

vi.mock('../lib/providerIdentityRemote', () => ({
  syncMyProviderHomes: () => syncMyProviderHomes(),
}));

vi.mock('../lib/removeHome', () => ({
  notifyHomesChanged: vi.fn(),
}));

vi.mock('../lib/signupPhone', () => ({
  sessionAccountPhone: vi.fn(async () => ''),
}));

vi.mock('../lib/signupContacts', () => ({
  persistAccountContacts: vi.fn(async () => undefined),
  signupEmailProblem: vi.fn(() => ''),
}));

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
  },
}));

describe('ConfirmedEmailGate', () => {
  afterEach(() => {
    cleanup();
    sessionSignedIn.mockReset();
    sessionVerifiedEmail.mockReset();
    getSession.mockReset();
    syncMyProviderHomes.mockClear();
    listAccountHomes.mockClear();
    forgetAccountHomesCache.mockClear();
    sessionUserId.mockClear();
    resetProviderHomeSyncForTests();
  });

  it('never gates an email account, even when email_confirmed_at is empty', async () => {
    sessionSignedIn.mockResolvedValue(true);
    sessionVerifiedEmail.mockResolvedValue('');
    getSession.mockResolvedValue({ data: { session: { user: { id: 'email-user', email: 'legacy@example.com', identities: [{ provider: 'email' }] } } } });
    render(
      <ConfirmedEmailGate>
        <p>Home page</p>
      </ConfirmedEmailGate>,
    );
    expect(await screen.findByText('Home page')).toBeTruthy();
    expect(screen.queryByTestId('confirmed-email-gate')).toBeNull();
  });

  it('renders only the email step for a phone account without a confirmed email', async () => {
    sessionSignedIn.mockResolvedValue(true);
    sessionVerifiedEmail.mockResolvedValue('');
    getSession.mockResolvedValue({ data: { session: { user: { id: 'phone-user', phone: '19175550100', identities: [{ provider: 'phone' }] } } } });
    render(
      <ConfirmedEmailGate>
        <p>Home page</p>
      </ConfirmedEmailGate>,
    );
    expect(await screen.findByTestId('confirmed-email-gate')).toBeTruthy();
    expect(screen.getByTestId('log-out')).toBeTruthy();
    expect(screen.queryByText('Home page')).toBeNull();
  });

  it('lets a phone account through after the email is confirmed', async () => {
    sessionSignedIn.mockResolvedValue(true);
    sessionVerifiedEmail.mockResolvedValue('phone@example.com');
    getSession.mockResolvedValue({
      data: { session: { user: { id: 'phone-user', phone: '19175550100', email: 'phone@example.com', email_confirmed_at: '2026-12-30T00:00:00Z', identities: [{ provider: 'phone' }, { provider: 'email' }] } } },
    });
    render(
      <ConfirmedEmailGate>
        <p>Home page</p>
      </ConfirmedEmailGate>,
    );
    await waitFor(() => {
      expect(screen.getByText('Home page')).toBeTruthy();
    });
    expect(screen.queryByTestId('confirmed-email-gate')).toBeNull();
  });

  it('does not gate an email account that later verified a phone and still has an unconfirmed email', async () => {
    sessionSignedIn.mockResolvedValue(true);
    sessionVerifiedEmail.mockResolvedValue('');
    getSession.mockResolvedValue({
      data: { session: { user: { id: 'email-user', email: 'legacy@example.com', phone: '19175550100', identities: [{ provider: 'email' }, { provider: 'phone' }] } } },
    });
    render(
      <ConfirmedEmailGate>
        <p>Home page</p>
      </ConfirmedEmailGate>,
    );
    expect(await screen.findByText('Home page')).toBeTruthy();
    expect(screen.queryByTestId('confirmed-email-gate')).toBeNull();
  });

  it('syncs provider homes when a confirmed phone account reloads already ready', async () => {
    sessionSignedIn.mockResolvedValue(true);
    sessionVerifiedEmail.mockResolvedValue('phone@example.com');
    sessionUserId.mockResolvedValue('phone-user');
    getSession.mockResolvedValue({
      data: { session: { user: { id: 'phone-user', phone: '19175550100', email: 'phone@example.com', email_confirmed_at: '2026-12-30T00:00:00Z', identities: [{ provider: 'phone' }, { provider: 'email' }] } } },
    });
    render(
      <ConfirmedEmailGate>
        <p>Home page</p>
      </ConfirmedEmailGate>,
    );
    expect(await screen.findByText('Home page')).toBeTruthy();
    await waitFor(() => {
      expect(syncMyProviderHomes).toHaveBeenCalledTimes(1);
    });
    expect(forgetAccountHomesCache).toHaveBeenCalled();
    expect(listAccountHomes).toHaveBeenCalledWith({ fresh: true });
  });
});
