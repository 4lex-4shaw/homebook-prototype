/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState } from '../data/load';
import { forgetAccountHomesCache, type AccountHome } from '../lib/account';
import {
  forgetSideMeta,
  homeStateStorageKey,
  homeStoreBoot,
  META_KEY,
  MODE_KEY,
  readMeta,
  readSideMeta,
  rememberSideMeta,
  type HomeMeta,
} from '../lib/householdCache';
import { HouseholdProvider, useHousehold } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import type { State } from '../lib/types';
import { CustomerHome, HomeSwitch } from './home';
import { ProviderProfileSelfPage } from './v3';
import { SpGate, SpToday } from './work';

const backend = vi.hoisted(() => ({
  signedIn: true,
  homes: [] as unknown[],
  failHomes: false,
  failPull: '',
  account: null as null | Record<string, unknown>,
  calls: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock('../lib/supabaseClient', async (original) => {
  const user = { id: 'user-1', email: 'ana@example.com', user_metadata: { phone: '5083082958' } };
  const rpc = async (name: string, args: Record<string, unknown> = {}) => {
    backend.calls.push({ name, args });
    if (name === 'my_homes') return backend.failHomes ? { data: null, error: { message: 'Failed to fetch' } } : { data: backend.homes, error: null };
    if (name === 'member_pull' || name === 'provider_pull') {
      if (backend.failPull) return { data: null, error: { message: backend.failPull } };
      const id = String(args.p_home_id);
      const home = (backend.homes as { id: string; name: string }[]).find((row) => row.id === id);
      return { data: { home: { id, name: home?.name ?? 'Home', address: '1 Test St', phone: '9175550148', updated_at: '2026-12-25T00:00:00.000Z' }, records: [] }, error: null };
    }
    if (name === 'my_provider_account') return { data: backend.account, error: null };
    if (name === 'ensure_provider_account') {
      return { data: { id: 'acct-1', share_code: 'sharecode12345', email: args.p_email, phone: args.p_phone, profile: args.p_profile }, error: null };
    }
    return { data: [], error: null };
  };
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe: async () => 'ok' };
  return {
    ...(await original<typeof import('../lib/supabaseClient')>()),
    supabase: {
      rpc,
      auth: {
        getSession: async () => ({ data: { session: backend.signedIn ? { user } : null }, error: null }),
        getUser: async () => ({ data: { user: backend.signedIn ? user : null }, error: null }),
        updateUser: async () => ({ data: { user }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      },
      channel: () => channel,
      removeChannel: async () => 'ok',
    },
  };
});

const fulton: AccountHome = { id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', role: 'co_owner', is_owner: false, sp_id: null, recovery_key: null };
const chelsea: AccountHome = { ...fulton, id: 'home-chelsea', name: '412 West 22nd Street Apt 4B' };
const member: AccountHome = { ...fulton, id: 'home-member', name: 'Family house', role: 'customer' };
const client: AccountHome = { ...fulton, id: 'home-client', name: 'Client loft', role: 'provider', sp_id: 'sp-1' };

function metaFor(home: AccountHome): HomeMeta {
  return {
    key: '',
    homeId: home.id,
    role: home.role,
    isOwner: false,
    coOwner: home.role === 'co_owner',
    spId: home.sp_id ?? null,
    name: home.name,
    address: home.address,
    phone: '9175550148',
    profileUpdatedAt: '2026-12-25T00:00:00.000Z',
    tombstones: [],
  };
}

const wifi: State['items'][number] = {
  id: 'note-wifi',
  title: 'Unsent Wi-Fi note',
  body: 'Network 4B',
  category: 'wifi',
  audienceMode: 'auto',
  audience: ['all'],
  images: [],
  createdAt: '2026-12-25T00:00:00.000Z',
};

function openOn(home: AccountHome, state: Partial<State> = {}) {
  const meta = metaFor(home);
  localStorage.setItem(MODE_KEY, 'home');
  localStorage.setItem(META_KEY, JSON.stringify(meta));
  localStorage.setItem(homeStateStorageKey(meta), JSON.stringify({
    ...emptyHomeState(),
    persona: home.role === 'provider' ? 'provider' : 'customer',
    activeSpId: home.sp_id ?? '',
    cachedHomeId: home.id,
    ...state,
  }));
}

function App() {
  const { mode, epoch } = useHousehold();
  if (mode !== 'home') return <p>signed-out entry</p>;
  return (
    <StoreProvider key={`${mode}-${epoch}`} boot={{ ...homeStoreBoot(), fresh: emptyHomeState, trackUpdates: true, clientId: 'you' }}>
      <ToastProvider>
        <Routes>
          <Route path="/" element={<HomeSwitch />} />
          <Route path="/home" element={<CustomerHome />} />
          <Route path="/sp" element={<SpGate><SpToday /></SpGate>} />
          <Route path="/sp/profile" element={<ProviderProfileSelfPage />} />
          <Route path="*" element={<p>other page</p>} />
        </Routes>
      </ToastProvider>
    </StoreProvider>
  );
}

function open(path = '/') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <HouseholdProvider><App /></HouseholdProvider>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const role = () => screen.getByTestId('home-topbar-role').textContent;
const showsRole = (label: string) => waitFor(() => expect(role()).toBe(label));
const cachedState = (home: AccountHome) => JSON.parse(localStorage.getItem(homeStateStorageKey(metaFor(home))) ?? '{}') as State;

describe('Owner and Provider switch', () => {
  beforeEach(() => {
    localStorage.clear();
    forgetAccountHomesCache();
    Object.assign(backend, { signedIn: true, homes: [], failHomes: false, failPull: '', account: null, calls: [] });
  });
  afterEach(cleanup);

  it('takes an invited owner with no provider homes to Provider and back without losing home data', async () => {
    backend.homes = [fulton];
    openOn(fulton, { items: [wifi] });
    const user = open();
    expect(role()).toBe('Owner');

    await user.click(screen.getByTestId('role-toggle'));
    await showsRole('Provider');
    expect(await screen.findByTestId('unattached-provider')).toBeTruthy();
    expect(readMeta()).toMatchObject({ role: 'provider', unattached: true, homeId: null });

    await user.click(screen.getByTestId('role-toggle'));
    await showsRole('Owner');
    expect(await screen.findByTestId('own-home')).toBeTruthy();
    expect(readMeta()).toMatchObject({ homeId: fulton.id, role: 'co_owner' });
    expect(cachedState(fulton).items.map((item) => item.id)).toContain('note-wifi');
  });

  it('offers each home when an owner of two homes returns from Provider', async () => {
    backend.homes = [fulton, chelsea];
    openOn(fulton);
    const user = open();
    await user.click(screen.getByTestId('role-toggle'));
    await showsRole('Provider');
    await user.click(screen.getByTestId('role-toggle'));
    await user.click(await screen.findByRole('button', { name: `${chelsea.name} · Owner` }));
    await showsRole('Owner');
    expect(readMeta()?.homeId).toBe(chelsea.id);
  });

  it('takes a household member with no provider homes to Provider and back', async () => {
    backend.homes = [member];
    openOn(member);
    const user = open();
    const start = role();
    await user.click(screen.getByTestId('role-toggle'));
    await showsRole('Provider');
    await user.click(screen.getByTestId('role-toggle'));
    await showsRole(start ?? '');
    expect(readMeta()).toMatchObject({ homeId: member.id, role: 'customer' });
  });

  it('takes a provider with no owner homes to the add-home view and back to the client home', async () => {
    backend.homes = [client];
    openOn(client);
    const user = open('/sp');
    expect(role()).toBe('Provider');
    await user.click(screen.getByTestId('role-toggle'));
    await showsRole('Owner');
    expect(await screen.findByTestId('unattached-owner')).toBeTruthy();
    await user.click(screen.getByTestId('role-toggle'));
    await showsRole('Provider');
    expect(readMeta()).toMatchObject({ homeId: client.id, role: 'provider', spId: 'sp-1' });
  });

  it('keeps owner notes out of the provider cache for a dual-role account', async () => {
    backend.homes = [fulton, client];
    openOn(fulton, { items: [wifi] });
    const user = open();
    await user.click(screen.getByTestId('role-toggle'));
    await showsRole('Provider');
    expect(readMeta()).toMatchObject({ homeId: client.id, role: 'provider' });
    expect(cachedState(client).items).toEqual([]);
    await user.click(screen.getByTestId('role-toggle'));
    await showsRole('Owner');
    expect(readMeta()).toMatchObject({ homeId: fulton.id, role: 'co_owner' });
    expect(cachedState(fulton).items.map((item) => item.id)).toContain('note-wifi');
  });

  it('still switches both ways, and says so, when the phone has lost its session', async () => {
    backend.signedIn = false;
    openOn(fulton);
    const user = open();
    expect((await screen.findByTestId('signed-out-notice')).textContent).toContain('signed out on this device');
    await user.click(screen.getByTestId('role-toggle'));
    await showsRole('Provider');
    await user.click(screen.getByTestId('role-toggle'));
    await showsRole('Owner');
    expect(readMeta()?.homeId).toBe(fulton.id);
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('signed-out entry')).toBeTruthy();
  });

  it('still switches both ways when the home list cannot load', async () => {
    backend.failHomes = true;
    openOn(fulton);
    const user = open();
    await user.click(screen.getByTestId('role-toggle'));
    await showsRole('Provider');
    await user.click(screen.getByTestId('role-toggle'));
    await showsRole('Owner');
    expect(readMeta()?.homeId).toBe(fulton.id);
  });

  it('shows why a home did not open instead of ignoring the tap', async () => {
    backend.homes = [fulton, client];
    backend.failPull = 'Failed to fetch';
    openOn(fulton);
    const user = open();
    await user.click(screen.getByTestId('role-toggle'));
    expect((await screen.findByTestId('role-switch-error')).textContent).toContain('Could not open Client loft');
    expect(role()).toBe('Owner');
  });

  it('lets a person with no provider homes create a profile with both contacts and then share it', async () => {
    backend.homes = [fulton];
    backend.account = { id: 'acct-1', share_code: 'sharecode12345', email: '', phone: '', profile: {} };
    openOn(fulton);
    const user = open();
    await user.click(screen.getByTestId('role-toggle'));
    await user.click(await screen.findByRole('link', { name: 'Your provider profile and QR' }));
    const email = await screen.findByTestId('signup-email');
    await waitFor(() => expect(email).toHaveProperty('value', 'ana@example.com'));
    expect(screen.queryByTestId('provider-qr-share')).toBeNull();

    await user.type(screen.getByLabelText('Name'), 'Ana Forshaw');
    await user.click(screen.getByRole('button', { name: 'Cleaner' }));
    await user.clear(screen.getByTestId('signup-phone'));
    await user.click(screen.getByRole('button', { name: 'Save provider profile' }));
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(backend.calls.some((call) => call.name === 'ensure_provider_account')).toBe(false);

    await user.type(screen.getByTestId('signup-phone'), '5083082958');
    await user.click(screen.getByRole('button', { name: 'Save provider profile' }));
    expect(await screen.findByText('Profile saved.')).toBeTruthy();
    const saved = backend.calls.find((call) => call.name === 'ensure_provider_account')?.args;
    expect(saved?.p_profile).toMatchObject({ name: 'Ana Forshaw', email: 'ana@example.com', kinds: ['cleaner'] });
    expect(String((saved?.p_profile as { phone: string }).phone)).toContain('508');
  });
});

describe('saved home per role', () => {
  beforeEach(() => localStorage.clear());

  it('keeps one home per side and forgets a home the account has lost', () => {
    rememberSideMeta(metaFor(fulton));
    rememberSideMeta(metaFor(client));
    expect(readSideMeta('owner')?.homeId).toBe(fulton.id);
    expect(readSideMeta('provider')?.homeId).toBe(client.id);
    forgetSideMeta(client.id);
    expect(readSideMeta('provider')).toBeNull();
    expect(readSideMeta('owner')?.homeId).toBe(fulton.id);
  });
});
