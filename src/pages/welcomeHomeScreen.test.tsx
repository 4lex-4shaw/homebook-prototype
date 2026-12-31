/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { HouseholdProvider } from '../lib/householdContext';
import { Onboarding } from './welcome';

vi.mock('../lib/account', async () => {
  const actual = await vi.importActual<typeof import('../lib/account')>('../lib/account');
  return {
    ...actual,
    sessionSignedIn: vi.fn(async () => false),
    sessionEmail: vi.fn(async () => null),
    listAccountHomes: vi.fn(async () => []),
    acceptInvites: vi.fn(async () => []),
  };
});

vi.mock('../lib/supabaseClient', async () => {
  const actual = await vi.importActual<typeof import('../lib/supabaseClient')>('../lib/supabaseClient');
  return {
    ...actual,
    supabase: {
      ...actual.supabase,
      auth: {
        ...actual.supabase.auth,
        getSession: async () => ({ data: { session: null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      },
    },
  };
});

function stubStandalone(standalone: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: standalone && query.includes('standalone'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
      onchange: null,
    }),
  });
  Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: standalone });
}

function renderWelcome() {
  return render(
    <HouseholdProvider>
      <ToastProvider>
        <MemoryRouter initialEntries={['/']}>
          <Onboarding />
        </MemoryRouter>
      </ToastProvider>
    </HouseholdProvider>,
  );
}

describe('standalone Home Screen welcome', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
    stubStandalone(false);
  });

  it('shows email sign-in beside the optional Home Screen sign-in code box', async () => {
    stubStandalone(true);
    renderWelcome();
    expect(await screen.findByTestId('welcome-onboarding')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Sign in with email' })).toBeTruthy();
    });
    expect(screen.getByTestId('welcome-email-signin')).toBeTruthy();
    expect(screen.getByLabelText('Email')).toBeTruthy();
    expect(screen.getByTestId('invite-homescreen-claim')).toBeTruthy();
    expect(screen.getByText('Have a Home Screen sign-in code?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Paste sign-in code' })).toBeTruthy();
    expect(screen.queryByText('New to Homebook? Create an account')).toBeTruthy();
    expect(screen.queryByText('Paste the invite ticket')).toBeNull();
  });

  it('lands a normal signed-out browser on Sign in first', async () => {
    stubStandalone(false);
    renderWelcome();
    expect(await screen.findByTestId('welcome-email-signin')).toBeTruthy();
    expect(screen.getByText('New to Homebook? Create an account')).toBeTruthy();
    expect(screen.queryByTestId('invite-homescreen-claim')).toBeNull();
  });
});
