/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const homes = [
  { id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', role: 'customer', is_owner: true, recovery_key: 'owner-key' },
  { id: 'home-old', name: 'Home', address: '', phone: '', role: 'customer', is_owner: true, recovery_key: 'old-key' },
];

const listAccountHomes = vi.fn(async () => homes);
const sessionEmail = vi.fn(async () => 'alex@example.com');
const sessionSignedIn = vi.fn(async () => true);
const removeHomeFromAccount = vi.fn(async (_home: (typeof homes)[number]) => undefined);
const remainingAccountHomes = vi.fn(async () => [homes[0]]);
const openAccountHome = vi.fn(async () => undefined);
const leaveHome = vi.fn();

vi.mock('../lib/account', () => ({
  listAccountHomes: () => listAccountHomes(),
  sessionEmail: () => sessionEmail(),
  sessionSignedIn: () => sessionSignedIn(),
}));

vi.mock('../lib/householdContext', () => ({
  useHousehold: () => ({ demo: false, openAccountHome, leaveHome }),
}));

vi.mock('../lib/householdCache', () => ({
  readMeta: () => ({ homeId: 'home-fulton', role: 'customer', isOwner: true }),
}));

vi.mock('../lib/removeHome', async () => {
  const actual = await vi.importActual<typeof import('../lib/removeHome')>('../lib/removeHome');
  return {
    ...actual,
    removeHomeFromAccount: (home: (typeof homes)[number]) => removeHomeFromAccount(home),
    remainingAccountHomes: () => remainingAccountHomes(),
  };
});

import { ProfileHomes } from './ProfileHomes';

describe('ProfileHomes', () => {
  beforeEach(() => {
    listAccountHomes.mockClear();
    removeHomeFromAccount.mockClear();
    remainingAccountHomes.mockClear();
    openAccountHome.mockClear();
    leaveHome.mockClear();
    remainingAccountHomes.mockResolvedValue([homes[0]]);
  });

  afterEach(() => {
    cleanup();
  });

  it('lists account homes and asks for a named confirmation before removal', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ProfileHomes />
      </MemoryRouter>,
    );

    expect(await screen.findByText('130 Fulton St')).toBeTruthy();
    expect(screen.getByText('Home')).toBeTruthy();
    await user.click(screen.getByTestId('profile-home-remove-home-old-customer'));
    expect(screen.getByTestId('profile-home-confirm-copy').textContent).toContain('permanently deletes Home');
    expect(screen.getByRole('button', { name: 'Keep Home' })).toBeTruthy();
    await user.click(screen.getByTestId('profile-home-keep'));
    expect(removeHomeFromAccount).not.toHaveBeenCalled();
  });

  it('removes the chosen home only after confirmation', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ProfileHomes />
      </MemoryRouter>,
    );

    await screen.findByText('Home');
    await user.click(screen.getByTestId('profile-home-remove-home-old-customer'));
    await user.click(screen.getByTestId('profile-home-confirm'));
    await waitFor(() => {
      expect(removeHomeFromAccount).toHaveBeenCalledWith(homes[1]);
    });
    expect(leaveHome).not.toHaveBeenCalled();
    expect(openAccountHome).not.toHaveBeenCalled();
  });
});
