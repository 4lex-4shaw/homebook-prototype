/** @vitest-environment jsdom */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InviteHomeScreenClaim, InviteHomeScreenPrompt } from './InviteHomeScreenPrompt';
import { HOME_SCREEN_INVITE_LINK_PASTE_COPY, HOME_SCREEN_SIGN_IN_CODE_FAILED } from '../lib/restoreHoldCopy';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';

const auth = vi.hoisted(() => ({
  session: null as null | { access_token: string; refresh_token: string },
  listener: null as null | ((event: string, session: unknown) => void),
}));

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: auth.session }, error: null }),
      onAuthStateChange: (listener: (event: string, session: unknown) => void) => {
        auth.listener = listener;
        return { data: { subscription: { unsubscribe: () => { auth.listener = null; } } } };
      },
    },
  },
}));

vi.mock('../lib/restoreHandoff', async () => {
  const actual = await vi.importActual<typeof import('../lib/restoreHandoff')>('../lib/restoreHandoff');
  return {
    ...actual,
    buildRestoreTicket: vi.fn(async () => {
      if (!auth.session?.access_token || !auth.session.refresh_token) return null;
      return `hb1.signin-${auth.session.access_token}`;
    }),
    claimRestoreTicket: vi.fn(async (raw: string) => actual.claimRestoreTicket(raw)),
  };
});

function stubMatchMedia(standalone: boolean) {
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
}

describe('InviteHomeScreenPrompt session handoff', () => {
  const defaultUa = window.navigator.userAgent;

  beforeEach(() => {
    auth.session = null;
    auth.listener = null;
    stubMatchMedia(false);
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      get: () => IPHONE_SAFARI,
    });
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      get: () => defaultUa,
    });
  });

  it('shows the copyable Home Screen sign-in code after a SIGNED_IN event', async () => {
    render(<InviteHomeScreenPrompt />);
    expect(screen.getByTestId('invite-homescreen-prompt')).toBeTruthy();
    expect(screen.getByText('Copy sign-in code for Home Screen')).toBeTruthy();
    expect(screen.getByText('Preparing the Home Screen sign-in code.')).toBeTruthy();
    expect(screen.queryByTestId('invite-homescreen-ticket')).toBeNull();

    auth.session = { access_token: 'access-1', refresh_token: 'refresh-1' };
    await act(async () => {
      auth.listener?.('SIGNED_IN', auth.session);
    });

    await waitFor(() => {
      expect(screen.getByTestId('invite-homescreen-ticket')).toHaveProperty('value', 'hb1.signin-access-1');
    });
    expect(screen.getByTestId('invite-homescreen-copy').textContent).toBe('Copy sign-in code');
    expect(screen.queryByText('Preparing the Home Screen sign-in code.')).toBeNull();
  });

  it('refreshes the sign-in code when the session token rotates', async () => {
    auth.session = { access_token: 'access-1', refresh_token: 'refresh-1' };
    render(<InviteHomeScreenPrompt />);
    expect(await screen.findByTestId('invite-homescreen-ticket')).toHaveProperty('value', 'hb1.signin-access-1');

    auth.session = { access_token: 'access-2', refresh_token: 'refresh-2' };
    await act(async () => {
      auth.listener?.('TOKEN_REFRESHED', auth.session);
    });

    await waitFor(() => {
      expect(screen.getByTestId('invite-homescreen-ticket')).toHaveProperty('value', 'hb1.signin-access-2');
    });
  });
});

describe('InviteHomeScreenClaim', () => {
  afterEach(() => {
    cleanup();
  });

  it('asks for the Safari sign-in code, not the invite link, in the standalone app', () => {
    stubMatchMedia(true);
    Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: true });
    render(<InviteHomeScreenClaim />);
    expect(screen.getByTestId('invite-homescreen-claim')).toBeTruthy();
    expect(screen.getByText('Have a Home Screen sign-in code?')).toBeTruthy();
    expect(screen.getByText(/not the invite link/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Paste sign-in code' })).toBeTruthy();
    expect(screen.queryByText('Paste the invite ticket')).toBeNull();
  });

  it('explains an invite-link paste and a bad sign-in code without restore-ticket wording', async () => {
    const user = userEvent.setup();
    stubMatchMedia(true);
    Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: true });
    render(<InviteHomeScreenClaim />);
    await user.type(screen.getByTestId('invite-homescreen-paste'), 'https://4lex-4shaw.github.io/homebook-prototype/#/invite/abc123');
    await user.click(screen.getByRole('button', { name: 'Paste sign-in code' }));
    expect(await screen.findByText(HOME_SCREEN_INVITE_LINK_PASTE_COPY)).toBeTruthy();

    await user.clear(screen.getByTestId('invite-homescreen-paste'));
    await user.type(screen.getByTestId('invite-homescreen-paste'), 'garbage123');
    await user.click(screen.getByRole('button', { name: 'Paste sign-in code' }));
    expect(await screen.findByText(HOME_SCREEN_SIGN_IN_CODE_FAILED)).toBeTruthy();
    expect(screen.queryByText(/restore ticket/i)).toBeNull();
  });
});
