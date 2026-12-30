/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InviteArrival } from '../App';
import { OwnerSetupGate } from '../components/OwnerSetupGate';
import { ToastProvider } from '../components/ui';
import { HouseholdProvider } from '../lib/householdContext';
import { rememberPendingProviderInvite } from '../lib/pendingProviderInvite';
import { Onboarding } from './welcome';
import { ProviderInviteCapturePage } from './providerInviteCapture';

vi.mock('../lib/account', async () => {
  const actual = await vi.importActual<typeof import('../lib/account')>('../lib/account');
  return {
    ...actual,
    sessionSignedIn: vi.fn(async () => true),
    sessionEmail: vi.fn(async () => 'provider@example.com'),
    sessionUserId: vi.fn(async () => 'user-setup'),
    listAccountHomes: vi.fn(async () => [{
      id: 'home-provider',
      name: 'Client loft',
      address: '1 Test St',
      role: 'provider',
      is_owner: false,
      sp_id: 'sp-1',
      recovery_key: null,
    }]),
    acceptInvites: vi.fn(async () => []),
  };
});

vi.mock('../lib/inviteRemote', async () => {
  const actual = await vi.importActual<typeof import('../lib/inviteRemote')>('../lib/inviteRemote');
  return {
    ...actual,
    myOwnerSetupPending: vi.fn(async () => true),
    magicInviteHasEnded: vi.fn(async () => false),
  };
});

vi.mock('../lib/providerInviteSessionRemote', async () => {
  const actual = await vi.importActual<typeof import('../lib/providerInviteSessionRemote')>('../lib/providerInviteSessionRemote');
  return {
    ...actual,
    providerInviteSessionHasEnded: vi.fn(async () => true),
    peekProviderInviteCheck: vi.fn(async (token: string) => ({
      token,
      valid: false,
      ended: true,
      expiresAt: Date.now() - 1000,
      checkedAt: Date.now(),
      networkError: false,
    })),
    peekProviderInviteSession: vi.fn(async () => {
      throw new Error('invalid invite');
    }),
  };
});

vi.mock('../lib/joinHome', async () => {
  const actual = await vi.importActual<typeof import('../lib/joinHome')>('../lib/joinHome');
  return {
    ...actual,
    myJoinRequests: vi.fn(async () => []),
    myTransferOffers: vi.fn(async () => []),
  };
});

vi.mock('../lib/signupPhone', async () => {
  const actual = await vi.importActual<typeof import('../lib/signupPhone')>('../lib/signupPhone');
  return {
    ...actual,
    sessionAccountPhone: vi.fn(async () => '5083082958'),
  };
});

vi.mock('../lib/signupContacts', async () => {
  const actual = await vi.importActual<typeof import('../lib/signupContacts')>('../lib/signupContacts');
  return {
    ...actual,
    sessionAccountEmail: vi.fn(async () => 'provider@example.com'),
  };
});

vi.mock('../lib/supabaseClient', async () => {
  const actual = await vi.importActual<typeof import('../lib/supabaseClient')>('../lib/supabaseClient');
  const channel = { on: () => channel, subscribe: () => channel };
  return {
    ...actual,
    supabase: {
      ...actual.supabase,
      rpc: vi.fn(async (name: string) => {
        if (name === 'my_owner_setup_pending') return { data: true, error: null };
        return { data: null, error: null };
      }),
      auth: {
        ...actual.supabase.auth,
        getSession: async () => ({
          data: { session: { user: { id: 'user-setup', email: 'provider@example.com', email_confirmed_at: '2026-12-30T00:00:00Z', user_metadata: { phone: '5083082958' } } } },
          error: null,
        }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      },
      channel: () => channel,
      removeChannel: async () => 'ok',
    },
  };
});

describe('pending owner setup with a saved provider QR token', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    rememberPendingProviderInvite('expiredqrtoken');
    localStorage.setItem('homebook.signupPhone', '5083082958');
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('lets a pending-setup user with a saved QR token reach the home creation form', async () => {
    render(
      <HouseholdProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={['/']}>
            <OwnerSetupGate />
            <InviteArrival />
            <Routes>
              <Route path="/provider-invite/:token" element={<ProviderInviteCapturePage />} />
              <Route path="*" element={<Onboarding />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </HouseholdProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('welcome-onboarding')).toBeTruthy();
    });
    expect(await screen.findByText('Add your home')).toBeTruthy();
    expect(screen.queryByText('Checking this invite QR…')).toBeNull();
  });
});
