/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LogOutButton } from './LogOutButton';

const signOutAccount = vi.fn(async (_scope?: 'local' | 'global') => ({}));
const goToSignInAfterLogout = vi.fn();

vi.mock('../lib/account', () => ({
  signOutAccount: (scope?: 'local' | 'global') => signOutAccount(scope),
}));

vi.mock('../lib/sessionCleanup', () => ({
  goToSignInAfterLogout: () => goToSignInAfterLogout(),
}));

vi.mock('../lib/pendingSaves', () => ({
  waitForPendingSaves: async () => true,
  pendingSaveCount: () => 0,
}));

vi.mock('../lib/supabaseClient', () => ({
  rememberAuthNotice: () => undefined,
}));

describe('LogOutButton', () => {
  afterEach(() => {
    cleanup();
    signOutAccount.mockReset();
    goToSignInAfterLogout.mockReset();
    signOutAccount.mockResolvedValue({});
  });

  it('asks for confirmation, then signs out this device', async () => {
    const user = userEvent.setup();
    render(<LogOutButton />);
    await user.click(screen.getByTestId('log-out'));
    expect(await screen.findByRole('dialog', { name: 'Log out of Homebook?' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Log out of Homebook?' })).toBeTruthy();
    await user.click(screen.getByTestId('log-out-this-device'));
    expect(signOutAccount).toHaveBeenCalledWith('local');
    expect(goToSignInAfterLogout).toHaveBeenCalled();
  });

  it('can sign out of all devices', async () => {
    const user = userEvent.setup();
    render(<LogOutButton />);
    await user.click(screen.getByTestId('log-out'));
    await screen.findByTestId('log-out-all-devices');
    await user.click(screen.getByTestId('log-out-all-devices'));
    expect(signOutAccount).toHaveBeenCalledWith('global');
  });
});
