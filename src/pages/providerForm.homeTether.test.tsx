/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY, STORAGE_KEY } from '../data/load';
import { loadHomeState, META_KEY, MODE_KEY, writeMeta } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import { ensureV3State } from '../lib/v3State';
import type { Provider, State } from '../lib/types';
import { ProviderFormPage } from './providerForm';
import { RemoveProviderPage } from './v3';

vi.mock('../lib/homeMessages', async () => {
  const actual = await vi.importActual<typeof import('../lib/homeMessages')>('../lib/homeMessages');
  return {
    ...actual,
    inviteProviderNow: vi.fn(async () => 'Provider updated'),
    revokeProviderAccess: vi.fn(async () => null),
  };
});

const HOME_NAME = '130 Fulton St 6A';
const HOME_ID = 'home-fulton-6a';

function anaProvider(): Provider {
  return {
    id: 'sp-ana',
    name: 'Ana Ruiz',
    kind: 'house_manager',
    kinds: ['house_manager', 'cleaner', 'babysitter', 'teacher'],
    service: 'House manager · Cleaner · Babysitter · Teacher',
    bio: 'House manager for the apartment.',
    rate: 50,
    durationMin: 60,
    venmo: '',
    zelle: '',
    phone: '',
    active: true,
    bookable: true,
    color: '#1f4d3c',
    slotTemplates: [{ days: [1, 2, 3, 4, 5], start: '09:00', end: '12:00' }],
    trade: 'house_manager',
    language: 'en',
  };
}

function signedInHomeState(): State {
  return { ...emptyHomeState(), providers: [anaProvider()] };
}

function openSignedInHome() {
  localStorage.setItem(MODE_KEY, 'home');
  writeMeta({
    key: 'fulton-recovery-key',
    homeId: HOME_ID,
    name: HOME_NAME,
    address: '130 Fulton Street, Apt 6A',
    phone: '',
    profileUpdatedAt: '2026-12-25T00:00:00.000Z',
    tombstones: [],
    role: 'customer',
    isOwner: true,
  });
  localStorage.setItem(HOME_STORAGE_KEY, JSON.stringify(signedInHomeState()));
}

function renderProviderRoutes(path: string, initial: State) {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/providers/:spId/edit" element={<ProviderFormPage />} />
              <Route path="/providers/:spId/remove" element={<RemoveProviderPage />} />
              <Route path="/providers/:spId" element={<div>Provider saved</div>} />
              <Route path="/people" element={<div>People list</div>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('provider edit stays tethered to the signed-in home', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('shows the real home name on edit and remove, never Chelsea Apt 4B', async () => {
    openSignedInHome();
    renderProviderRoutes('/providers/sp-ana/edit', signedInHomeState());

    expect(screen.getByRole('heading', { name: 'Edit Ana Ruiz' })).toBeTruthy();
    const removeLink = screen.getByRole('link', { name: `Remove Ana from ${HOME_NAME}` });
    expect(removeLink.getAttribute('href')).toBe('/providers/sp-ana/remove');
    expect(document.body.textContent).not.toContain('Chelsea Apt 4B');
    expect(document.body.textContent).not.toContain('Chelsea apartment');
  });

  it('saves Ana onto the active home store and keeps that home id on meta', async () => {
    const user = userEvent.setup();
    openSignedInHome();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ leftover: 'demo-should-stay' }));
    renderProviderRoutes('/providers/sp-ana/edit', signedInHomeState());

    const rate = screen.getByLabelText('Hourly Rate');
    await user.clear(rate);
    await user.type(rate, '55');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(screen.getByText('Provider saved')).toBeTruthy();
    });

    const stored = JSON.parse(localStorage.getItem(HOME_STORAGE_KEY) || '{}') as State;
    const saved = stored.providers.find((row) => row.id === 'sp-ana');
    expect(saved?.name).toBe('Ana Ruiz');
    expect(saved?.rate).toBe(55);
    expect(saved?.removedAt).toBeUndefined();

    const meta = JSON.parse(localStorage.getItem(META_KEY) || '{}') as { homeId?: string; name?: string };
    expect(meta.homeId).toBe(HOME_ID);
    expect(meta.name).toBe(HOME_NAME);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(JSON.stringify({ leftover: 'demo-should-stay' }));
  });

  it('removes Ana from the active home only', async () => {
    const user = userEvent.setup();
    openSignedInHome();
    renderProviderRoutes('/providers/sp-ana/edit', signedInHomeState());

    await user.click(screen.getByRole('link', { name: `Remove Ana from ${HOME_NAME}` }));
    expect(await screen.findByRole('heading', { name: 'Remove Ana Ruiz?' })).toBeTruthy();
    expect(screen.getByText(`Remove from ${HOME_NAME}`)).toBeTruthy();
    expect(document.body.textContent).not.toContain('Chelsea Apt 4B');

    await user.click(screen.getByRole('button', { name: 'Revoke Access & Remove Ana' }));
    await waitFor(() => {
      expect(screen.getByText('People list')).toBeTruthy();
    });

    const stored = loadHomeState();
    const removed = stored.providers.find((row) => row.id === 'sp-ana');
    expect(removed?.removedAt).toBeTruthy();
    expect(removed?.active).toBe(false);
    const meta = JSON.parse(localStorage.getItem(META_KEY) || '{}') as { homeId?: string };
    expect(meta.homeId).toBe(HOME_ID);
  });

  it('does not hardcode the demo apartment on the signed-in provider screens', () => {
    const form = readFileSync(resolve('src/pages/providerForm.tsx'), 'utf8');
    const removePage = readFileSync(resolve('src/pages/v3.tsx'), 'utf8');
    const revoke = readFileSync(resolve('src/lib/homeMessages.ts'), 'utf8');
    const save = readFileSync(resolve('src/lib/homeMessages.ts'), 'utf8');

    expect(form).not.toContain('Chelsea Apt 4B');
    expect(form).toContain('activeHomeName');
    expect(form).toContain('removeProviderFromHomeLabel');
    expect(removePage).toContain('activeHomeName');
    expect(revoke).toContain('p_home_id: meta.homeId');
    expect(save).toContain('homeId = meta.homeId');
    expect(save).toContain('p_home_id: meta.homeId');
  });

  it('does not seed demo apartment metadata onto a real home', () => {
    const real = ensureV3State(emptyHomeState(), false);
    expect(real.ownerProfile?.nickname ?? '').toBe('');
    expect(real.ownerProfile?.nickname ?? '').not.toContain('Chelsea');
    expect(real.providers).toEqual([]);
    const demo = ensureV3State(emptyHomeState(), true);
    expect(demo.ownerProfile?.nickname).toBe('Chelsea Apt 4B');
  });
});
