/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoOwnerPanel } from '../components/CoOwnerPanel';
import { MagicInviteSheet } from '../components/MagicInviteSheet';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import { supabase } from '../lib/supabaseClient';
import { InvitePersonPage } from './invitePerson';

const createLiveAccountInvite = vi.fn();
const createLiveMagicInvite = vi.fn();
const inviteLiveCoOwner = vi.fn();

vi.mock('../lib/account', async () => {
  const actual = await vi.importActual<typeof import('../lib/account')>('../lib/account');
  return {
    ...actual,
    listAccountHomes: vi.fn(async () => []),
    sessionAuthPhone: vi.fn(async () => ''),
  };
});

vi.mock('../lib/inviteRemote', () => ({
  createLiveAccountInvite: (...args: unknown[]) => createLiveAccountInvite(...args),
  createLiveMagicInvite: (...args: unknown[]) => createLiveMagicInvite(...args),
  inviteLiveCoOwner: (...args: unknown[]) => inviteLiveCoOwner(...args),
  listLiveSentInvites: vi.fn(async () => []),
  listLiveCoOwnerInvites: vi.fn(async () => []),
  revokeLiveAccountInvite: vi.fn(),
  revokeLiveCoOwnerInvite: vi.fn(),
  removeLiveCoOwner: vi.fn(),
  leaveLiveCoOwner: vi.fn(),
  sessionUserId: vi.fn(async () => 'user-1'),
}));

vi.mock('../lib/homeOwners', () => ({
  loadLiveHomeOwners: vi.fn(async () => []),
  notifyHomeOwnersChanged: vi.fn(),
  watchForeground: vi.fn(() => () => undefined),
  watchHomeOwnerMemberships: vi.fn(() => () => undefined),
}));

vi.mock('../lib/providerIdentityRemote', () => ({
  readdHomeProvider: vi.fn(async (provider: { id: string }) => ({ status: 'ok', spId: provider.id })),
  readdWaitingOnEmail: vi.fn(() => false),
  providerEmailPendingNotice: vi.fn(() => ''),
}));

vi.mock('../lib/openInviteChannel', async () => {
  const actual = await vi.importActual<typeof import('../lib/openInviteChannel')>('../lib/openInviteChannel');
  return {
    ...actual,
    finishInviteHandoff: vi.fn(async () => 'blocked'),
  };
});

vi.mock('../lib/homeRealtime', () => ({
  homeIdFilter: (homeId: string) => `home_id=eq.${homeId}`,
  watchHomeTables: () => ({ unsubscribe: () => undefined }),
}));

function wrap(node: React.ReactNode) {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial: emptyHomeState(), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter>{node}</MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

function signedIn(user: Record<string, unknown>) {
  vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
    data: { session: { user } },
    error: null,
  } as never);
}

describe('invite sender phone from the signed-in session', () => {
  beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView = () => undefined;
    vi.restoreAllMocks();
    createLiveAccountInvite.mockReset();
    createLiveMagicInvite.mockReset();
    inviteLiveCoOwner.mockReset();
    createLiveAccountInvite.mockResolvedValue({ url: 'https://example.test/invite/owner', emailed: true, emailError: '' });
    createLiveMagicInvite.mockResolvedValue({
      invite: { token: 'helper-token', helperName: 'Riley Chen', contact: '9175550199' },
      emailed: true,
      emailError: '',
    });
    inviteLiveCoOwner.mockResolvedValue({
      token: 'owner-token',
      url: 'https://example.test/invite/co',
      emailed: true,
      emailError: '',
      texted: false,
      smsError: '',
      smsSid: '',
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('lets a confirmed Auth phone send WhatsApp, SMS, and email invites with empty localStorage', async () => {
    const user = userEvent.setup();
    signedIn({
      id: 'user-1',
      email: 'alex.forshaw@gmail.com',
      phone: '19174992203',
      phone_confirmed_at: '2026-12-31T00:00:00Z',
      user_metadata: {},
    });

    wrap(<InvitePersonPage />);
    expect(await screen.findByTestId('invite-person-page')).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByTestId('sender-phone-gate')).toBeNull();
    });
    expect(localStorage.getItem('homebook.signupPhone')).toBe('19174992203');

    await user.type(screen.getByLabelText('Email address'), 'owner@example.com');
    await user.type(screen.getByLabelText('Phone number'), '9175550199');
    await user.click(screen.getByRole('button', { name: 'Invite Owner' }));
    expect(await screen.findByTestId('invite-person-share')).toBeTruthy();
    expect(screen.getByTestId('invite-share-notice')).toBeTruthy();
    expect(createLiveAccountInvite).toHaveBeenCalled();

    cleanup();
    wrap(<InvitePersonPage />);
    await waitFor(() => {
      expect(screen.queryByTestId('sender-phone-gate')).toBeNull();
    });
    await user.click(await screen.findByTestId('invite-channel-email'));
    await user.type(screen.getByLabelText('Email address'), 'owner@example.com');
    await user.type(screen.getByLabelText('Phone number'), '9175550199');
    await user.click(screen.getByRole('button', { name: 'Invite Owner' }));
    expect(await screen.findByTestId('invite-person-share')).toBeTruthy();
    expect(createLiveAccountInvite).toHaveBeenCalledTimes(2);

    cleanup();
    wrap(
      <MagicInviteSheet homeName="Home" address="130 Fulton St" onClose={() => undefined} onSent={() => undefined} />,
    );
    await waitFor(() => {
      expect(screen.queryByTestId('sender-phone-gate')).toBeNull();
    });
    await user.type(screen.getByLabelText('Name'), 'Riley Chen');
    await user.type(screen.getByLabelText('Phone number'), '9175550188');
    await user.type(screen.getByTestId('invite-provider-rate'), '45');
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(await screen.findByTestId('invite-whatsapp-ready')).toBeTruthy();
    expect(createLiveMagicInvite).toHaveBeenCalled();

    cleanup();
    wrap(<CoOwnerPanel demo={false} />);
    await waitFor(() => {
      expect(screen.queryByTestId('sender-phone-gate')).toBeNull();
    });
    await user.type(screen.getByLabelText('Owner name'), 'Pat Owner');
    await user.type(screen.getByLabelText('Phone number'), '9175550177');
    await user.click(screen.getByRole('button', { name: 'Invite Co-Owner' }));
    expect(await screen.findByTestId('co-owner-share')).toBeTruthy();
    expect(inviteLiveCoOwner).toHaveBeenCalled();
  });

  it('lets a metadata-only phone send WhatsApp and email invites with empty localStorage', async () => {
    const user = userEvent.setup();
    signedIn({
      id: 'user-1',
      email: 'alex.forshaw@gmail.com',
      user_metadata: { phone: '9175550148' },
    });

    wrap(<InvitePersonPage />);
    await waitFor(() => {
      expect(screen.queryByTestId('sender-phone-gate')).toBeNull();
    });
    expect(localStorage.getItem('homebook.signupPhone')).toBe('9175550148');

    await user.type(screen.getByLabelText('Email address'), 'owner@example.com');
    await user.type(screen.getByLabelText('Phone number'), '9175550199');
    await user.click(screen.getByRole('button', { name: 'Invite Owner' }));
    expect(await screen.findByTestId('invite-person-share')).toBeTruthy();

    cleanup();
    wrap(<InvitePersonPage />);
    await waitFor(() => {
      expect(screen.queryByTestId('sender-phone-gate')).toBeNull();
    });
    await user.click(await screen.findByTestId('invite-channel-email'));
    await user.type(screen.getByLabelText('Email address'), 'owner@example.com');
    await user.type(screen.getByLabelText('Phone number'), '9175550199');
    await user.click(screen.getByRole('button', { name: 'Invite Owner' }));
    expect(await screen.findByTestId('invite-person-share')).toBeTruthy();
    expect(createLiveAccountInvite).toHaveBeenCalledTimes(2);

    cleanup();
    wrap(
      <MagicInviteSheet homeName="Home" address="130 Fulton St" onClose={() => undefined} onSent={() => undefined} />,
    );
    await waitFor(() => {
      expect(screen.queryByTestId('sender-phone-gate')).toBeNull();
    });
    expect(screen.getByRole('button', { name: 'Send invite' })).toBeTruthy();

    cleanup();
    wrap(<CoOwnerPanel demo={false} />);
    await waitFor(() => {
      expect(screen.queryByTestId('sender-phone-gate')).toBeNull();
    });
    expect(screen.getByRole('button', { name: 'Invite Co-Owner' })).toBeTruthy();
  });
});
