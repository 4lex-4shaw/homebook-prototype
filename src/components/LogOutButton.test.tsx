/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LogOutButton } from './LogOutButton';

const signOutAccount = vi.fn(async (_scope?: 'local' | 'global') => undefined);
const goToSignInAfterLogout = vi.fn();

vi.mock('../lib/account', () => ({
  signOutAccount: (scope?: 'local' | 'global') => signOutAccount(scope),
}));

vi.mock('../lib/sessionCleanup', () => ({
  goToSignInAfterLogout: () => goToSignInAfterLogout(),
}));

describe('LogOutButton', () => {
  afterEach(() => {
    cleanup();
    signOutAccount.mockReset();
    goToSignInAfterLogout.mockReset();
    signOutAccount.mockResolvedValue(undefined);
  });

  it('asks for confirmation, then signs out this device', async () => {
    const user = userEvent.setup();
    render(<LogOutButton />);
    await user.click(screen.getByTestId('log-out'));
    expect(screen.getByRole('dialog', { name: 'Log out of Homebook?' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Log out of Homebook?' })).toBeTruthy();
    await user.click(screen.getByTestId('log-out-this-device'));
    expect(signOutAccount).toHaveBeenCalledWith('local');
    expect(goToSignInAfterLogout).toHaveBeenCalled();
  });

  it('can sign out of all devices', async () => {
    const user = userEvent.setup();
    render(<LogOutButton />);
    await user.click(screen.getByTestId('log-out'));
    await user.click(screen.getByTestId('log-out-all-devices'));
    expect(signOutAccount).toHaveBeenCalledWith('global');
  });
});
