/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { HouseholdProvider } from '../lib/householdContext';
import { rememberJoinedInvite } from '../lib/pendingInvite';
import { saveMagicInvite } from '../lib/magicInvite';
import { HelperInvitePage } from './helperInvite';

const lookupMagicInvite = vi.fn();
const magicInviteHasEnded = vi.fn();
const acceptOneTapCoOwner = vi.fn();
const verifyInviteSession = vi.fn();
const clearStaleDeletedUserSession = vi.fn();

vi.mock('../lib/account', async () => {
  const actual = await vi.importActual<typeof import('../lib/account')>('../lib/account');
  return {
    ...actual,
    sessionEmail: vi.fn(async () => 'ana@example.com'),
    listAccountHomes: vi.fn(async () => [{ id: 'home-1', name: 'Chelsea apartment', address: '412 West 22nd Street', role: 'co_owner', recovery_key: null }]),
    acceptInvites: vi.fn(async () => []),
  };
});

vi.mock('../lib/inviteRemote', async () => {
  const actual = await vi.importActual<typeof import('../lib/inviteRemote')>('../lib/inviteRemote');
  return {
    ...actual,
    lookupMagicInvite: (...args: unknown[]) => lookupMagicInvite(...args),
    magicInviteHasEnded: (...args: unknown[]) => magicInviteHasEnded(...args),
    acceptLiveHelperInvite: vi.fn(async () => ({ homeId: 'home-1', spId: 'sp-1' })),
  };
});

vi.mock('../lib/oneTapInvite', async () => {
  const actual = await vi.importActual<typeof import('../lib/oneTapInvite')>('../lib/oneTapInvite');
  return {
    ...actual,
    acceptOneTapCoOwner: (...args: unknown[]) => acceptOneTapCoOwner(...args),
    verifyInviteSession: (...args: unknown[]) => verifyInviteSession(...args),
  };
});

vi.mock('../lib/staleSession', async () => {
  const actual = await vi.importActual<typeof import('../lib/staleSession')>('../lib/staleSession');
  return {
    ...actual,
    clearStaleDeletedUserSession: (...args: unknown[]) => clearStaleDeletedUserSession(...args),
  };
});

vi.mock('../lib/signupContacts', async () => {
  const actual = await vi.importActual<typeof import('../lib/signupContacts')>('../lib/signupContacts');
  return {
    ...actual,
    persistAccountContacts: vi.fn(async (contacts: { email: string; phone: string }) => contacts),
    sessionAccountEmail: vi.fn(async () => ''),
  };
});

vi.mock('../lib/signupPhone', async () => {
  const actual = await vi.importActual<typeof import('../lib/signupPhone')>('../lib/signupPhone');
  return {
    ...actual,
    persistAccountPhone: vi.fn(async (phone: string) => phone),
    sessionAccountPhone: vi.fn(async () => ''),
  };
});

const liveInvite = {
  token: 'live-co-owner-token',
  homeName: 'Chelsea apartment',
  address: '412 West 22nd Street, Apt 4B',
  helperName: 'Ana Forshaw',
  role: 'co_owner',
  language: 'en' as const,
  contact: 'qr-ana',
  createdAt: '2026-12-25T00:00:00.000Z',
  expiresAt: '2027-01-08T00:00:00.000Z',
  homeId: 'home-1',
};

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

describe('invite accept guards', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    lookupMagicInvite.mockReset();
    magicInviteHasEnded.mockReset();
    acceptOneTapCoOwner.mockReset();
    verifyInviteSession.mockReset();
    clearStaleDeletedUserSession.mockReset();
    lookupMagicInvite.mockResolvedValue(liveInvite);
    magicInviteHasEnded.mockResolvedValue(false);
    acceptOneTapCoOwner.mockResolvedValue({
      homeId: 'home-1',
      tokenHash: 'otp-hash',
      alreadySignedIn: false,
      email: 'ana@example.com',
    });
    verifyInviteSession.mockResolvedValue(undefined);
    clearStaleDeletedUserSession.mockResolvedValue(false);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('keeps the Home Screen success state after accept even if the consumed token is looked up as ended', async () => {
    const user = userEvent.setup();
    const view = renderInvite(liveInvite.token);
    expect(await screen.findByTestId('helper-invite')).toBeTruthy();
    await user.type(screen.getByTestId('invite-email-input'), 'ana@example.com');
    await user.type(screen.getByTestId('invite-phone-input'), '9175550148');
    expect(acceptOneTapCoOwner).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Join as Owner' }));
    expect(await screen.findByTestId('invite-joined-homescreen')).toBeTruthy();
    expect(screen.getByTestId('add-to-home-screen-guide')).toBeTruthy();
    expect(screen.queryByTestId('invite-expired')).toBeNull();
    const lookupsAfterAccept = lookupMagicInvite.mock.calls.length;

    lookupMagicInvite.mockResolvedValue(null);
    magicInviteHasEnded.mockResolvedValue(true);
    view.unmount();
    renderInvite(liveInvite.token);

    expect(await screen.findByTestId('invite-joined-homescreen')).toBeTruthy();
    expect(screen.getByTestId('add-to-home-screen-guide')).toBeTruthy();
    expect(screen.queryByText('This invite has ended')).toBeNull();
    expect(screen.queryByText('This invite has already been used.')).toBeNull();
    expect(lookupMagicInvite.mock.calls.length).toBe(lookupsAfterAccept);
    expect(magicInviteHasEnded).not.toHaveBeenCalled();
  });

  it('does not reopen a consumed invite after an auth session settle remounts the page', async () => {
    rememberJoinedInvite(liveInvite.token);
    saveMagicInvite({ ...liveInvite, acceptedAt: '2026-12-25T21:00:00.000Z' });
    lookupMagicInvite.mockResolvedValue({ ...liveInvite, acceptedAt: '2026-12-25T21:00:00.000Z' });
    renderInvite(liveInvite.token);
    expect(await screen.findByTestId('invite-joined-homescreen')).toBeTruthy();
    expect(lookupMagicInvite).not.toHaveBeenCalled();
    expect(screen.queryByTestId('invite-expired')).toBeNull();
    expect(screen.getByTestId('add-to-home-screen-guide')).toBeTruthy();
  });

  it('clears a stale deleted-user JWT before the invite form is used', async () => {
    clearStaleDeletedUserSession.mockResolvedValue(true);
    renderInvite(liveInvite.token);
    await waitFor(() => {
      expect(clearStaleDeletedUserSession).toHaveBeenCalled();
    });
    expect(await screen.findByTestId('helper-invite')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Join as Owner' })).toBeTruthy();
  });

  it('does not accept a live co-owner invite while email and phone are still being typed', async () => {
    const user = userEvent.setup();
    renderInvite(liveInvite.token);
    expect(await screen.findByTestId('helper-invite')).toBeTruthy();
    await user.type(screen.getByTestId('invite-email-input'), 'ana@example.com');
    await user.type(screen.getByTestId('invite-phone-input'), '9175550148');
    expect(screen.getByRole('button', { name: 'Join as Owner' })).toHaveProperty('disabled', false);
    expect(acceptOneTapCoOwner).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Join as Owner' }));
    await waitFor(() => {
      expect(acceptOneTapCoOwner).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByTestId('invite-joined-homescreen')).toBeTruthy();
  });
});
