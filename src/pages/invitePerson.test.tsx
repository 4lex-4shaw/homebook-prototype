/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import { InvitePersonPage } from './invitePerson';

vi.mock('../lib/account', async () => {
  const actual = await vi.importActual<typeof import('../lib/account')>('../lib/account');
  return {
    ...actual,
    listAccountHomes: vi.fn(async () => []),
  };
});

vi.mock('../lib/inviteRemote', () => ({
  createLiveAccountInvite: vi.fn(),
  inviteLiveCoOwner: vi.fn(),
  listLiveSentInvites: vi.fn(async () => []),
  revokeLiveAccountInvite: vi.fn(),
  sessionUserId: vi.fn(async () => ''),
}));

afterEach(() => {
  cleanup();
});

describe('InvitePersonPage', () => {
  it('lets an owner invite an Owner without an Hourly Rate field, and hides Co-Owner until a home is owned', async () => {
    render(
      <HouseholdProvider>
        <StoreProvider boot={{ initial: emptyHomeState(), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
          <ToastProvider>
            <MemoryRouter>
              <InvitePersonPage />
            </MemoryRouter>
          </ToastProvider>
        </StoreProvider>
      </HouseholdProvider>,
    );
    expect(await screen.findByTestId('invite-person-page')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Owner' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Provider' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Co-Owner' })).toBeNull();
    expect(screen.getByLabelText('Email address')).toBeTruthy();
    expect(screen.getByLabelText('Phone number')).toBeTruthy();
    expect(screen.getByTestId('invite-channel-whatsapp')).toBeTruthy();
    expect(screen.queryByLabelText('Hourly Rate')).toBeNull();
    expect(screen.getByTestId('sent-invite-list')).toBeTruthy();
  });
});
