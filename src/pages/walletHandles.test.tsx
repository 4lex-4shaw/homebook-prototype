/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { loadHomeState } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import { WalletPage } from './v3';
import { WalletHandlesPage } from './walletHandles';

vi.mock('../lib/sharedPhoto', async () => {
  const actual = await vi.importActual<typeof import('../lib/sharedPhoto')>('../lib/sharedPhoto');
  return {
    ...actual,
    pushSharedHomeNow: vi.fn(async () => undefined),
  };
});

function renderWallet(path = '/wallet') {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial: emptyHomeState(), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/wallet" element={<WalletPage />} />
              <Route path="/wallet/handles" element={<WalletHandlesPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('Wallet payment handles', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('lets a homeowner add Venmo and Zelle handles and shows them on Wallet', async () => {
    const user = userEvent.setup();
    renderWallet();

    expect(document.querySelector('.wallet-methods')?.textContent).toBe('My Methods: Venmo — · Zelle —');
    await user.click(screen.getByTestId('wallet-handles-link'));

    await user.type(screen.getByLabelText('Venmo Handle'), 'wallet-owner');
    await user.type(screen.getByLabelText('Zelle Email or Phone'), 'owner@email.test');
    await user.click(screen.getByRole('button', { name: 'Save handles' }));

    await waitFor(() => {
      expect(document.querySelector('.wallet-methods')?.textContent).toBe('My Methods: Venmo @wallet-owner · Zelle owner@email.test');
    });
    expect(screen.getByTestId('wallet-handles-link').textContent).toContain('Venmo @wallet-owner · Zelle owner@email.test');

    const stored = JSON.parse(localStorage.getItem(HOME_STORAGE_KEY) || '{}') as { ownerProfile?: { venmo?: string; zelle?: string } };
    expect(stored.ownerProfile?.venmo).toBe('wallet-owner');
    expect(stored.ownerProfile?.zelle).toBe('owner@email.test');
  });

  it('reloads saved handles from household storage', async () => {
    const saved = emptyHomeState();
    saved.ownerProfile = {
      name: '',
      phone: '',
      email: '',
      venmo: 'wallet-owner',
      zelle: 'owner@email.test',
      nickname: '',
      entryNote: '',
      updatedAt: '2026-12-24T15:00:00.000Z',
    };
    localStorage.setItem(HOME_STORAGE_KEY, JSON.stringify(saved));

    render(
      <HouseholdProvider>
        <StoreProvider boot={{ initial: loadHomeState(), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
          <ToastProvider>
            <MemoryRouter initialEntries={['/wallet']}>
              <Routes>
                <Route path="/wallet" element={<WalletPage />} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </StoreProvider>
      </HouseholdProvider>,
    );

    expect(document.querySelector('.wallet-methods')?.textContent).toBe('My Methods: Venmo @wallet-owner · Zelle owner@email.test');
  });
});
