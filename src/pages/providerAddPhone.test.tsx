/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BookVisitModal } from '../components/BookVisitModal';
import { MagicInviteSheet } from '../components/MagicInviteSheet';
import { QuickSetupCard } from '../components/QuickSetup';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { writeMode } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { PROVIDER_PHONE_REQUIRED_COPY } from '../lib/providers';
import { quickSetupItems } from '../lib/quickSetup';
import { StoreProvider } from '../lib/store';
import type { Provider, State } from '../lib/types';
import { CustomerHome } from './home';
import { MessagesPage } from './messages';
import { ProviderPage, ProvidersPage } from './people';
import { ProviderFormPage } from './providerForm';
import { InviteHubPage } from './v3';

function phonelessProvider(): Provider {
  return {
    id: 'sp-nophone',
    name: 'Riley Chen',
    kind: 'cleaner',
    service: 'Cleaner',
    bio: 'Weekly clean',
    rate: 40,
    durationMin: 60,
    venmo: '',
    zelle: '',
    phone: '',
    active: true,
    bookable: true,
    color: '#165B33',
    slotTemplates: [],
    trade: 'cleaner',
  };
}

function homeWith(providers: Provider[] = []): State {
  return { ...emptyHomeState(), providers };
}

function renderApp(path: string, initial: State = homeWith()) {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/" element={<CustomerHome />} />
              <Route path="/people" element={<ProvidersPage />} />
              <Route path="/providers/new" element={<ProviderFormPage />} />
              <Route path="/providers/:spId" element={<ProviderPage />} />
              <Route path="/providers/:spId/edit" element={<ProviderFormPage />} />
              <Route path="/invite-qr" element={<p>Invite QR</p>} />
              <Route path="/invite-hub" element={<InviteHubPage />} />
              <Route path="/messages" element={<MessagesPage />} />
              <Route
                path="/invite-sheet"
                element={(
                  <MagicInviteSheet
                    homeName="Test home"
                    address="12 Oak"
                    onClose={() => undefined}
                    onSent={() => undefined}
                  />
                )}
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

async function fillAddForm(user: ReturnType<typeof userEvent.setup>, phone: string) {
  await user.type(screen.getByLabelText('Name'), 'Riley Chen');
  await user.click(screen.getByRole('button', { name: 'Cleaner' }));
  if (phone) await user.type(screen.getByLabelText('Phone number'), phone);
}

describe('required phone when adding a provider', () => {
  beforeEach(() => {
    localStorage.clear();
    writeMode('home');
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('blocks the add-provider form on click and Enter when the phone is missing or invalid', async () => {
    const user = userEvent.setup();
    renderApp('/providers/new');

    expect(screen.getByLabelText('Phone number')).toHaveProperty('required', true);
    expect(screen.queryByText(/optional/i)).toBeNull();
    expect(screen.queryByText('Phone or Email')).toBeNull();

    await fillAddForm(user, '');
    await user.click(screen.getByRole('button', { name: 'Save & Show Invite QR' }));
    expect(await screen.findByText(PROVIDER_PHONE_REQUIRED_COPY, { selector: '#provider-phone-error' })).toBeTruthy();
    expect(screen.queryByText('Invite QR')).toBeNull();

    await user.type(screen.getByLabelText('Phone number'), '555');
    await user.click(screen.getByRole('button', { name: 'Save & Show Invite QR' }));
    expect(await screen.findByText(/looks short/, { selector: '#provider-phone-error' })).toBeTruthy();
    expect(screen.queryByText('Invite QR')).toBeNull();

    await user.clear(screen.getByLabelText('Phone number'));
    screen.getByRole('button', { name: 'Save & Show Invite QR' }).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText(PROVIDER_PHONE_REQUIRED_COPY, { selector: '#provider-phone-error' })).toBeTruthy();
    expect(screen.queryByText('Invite QR')).toBeNull();
  });

  it('saves a new provider from the add form when the phone is valid', async () => {
    const user = userEvent.setup();
    renderApp('/providers/new');
    await fillAddForm(user, '917-555-0199');
    await user.click(screen.getByRole('button', { name: 'Save & Show Invite QR' }));
    expect(await screen.findByText('Invite QR')).toBeTruthy();
  });

  it('saves a new provider when Enter submits the add form with a valid phone', async () => {
    const user = userEvent.setup();
    renderApp('/providers/new');
    await fillAddForm(user, '(212) 555-0148');
    screen.getByRole('button', { name: 'Save & Show Invite QR' }).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Invite QR')).toBeTruthy();
  });

  it('still lists and opens a saved provider that has no phone number', async () => {
    renderApp('/people', homeWith([phonelessProvider()]));
    expect(await screen.findByText('Riley Chen')).toBeTruthy();
    cleanup();
    renderApp('/providers/sp-nophone', homeWith([phonelessProvider()]));
    expect(await screen.findByText('Riley Chen')).toBeTruthy();
    expect(screen.getByText('📞 Call')).toBeTruthy();
  });

  it('lets an existing provider without a phone stay editable', async () => {
    const user = userEvent.setup();
    renderApp('/providers/sp-nophone/edit', homeWith([phonelessProvider()]));
    expect(await screen.findByRole('button', { name: 'Save Changes' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(screen.getByText('Riley Chen')).toBeTruthy();
    });
  });
});

describe('required phone on invite and quick-setup add-provider flows', () => {
  beforeEach(() => {
    localStorage.clear();
    writeMode('demo');
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  async function openInvite(user: ReturnType<typeof userEvent.setup>) {
    renderApp('/invite-sheet');
    await user.type(screen.getByLabelText('Name'), 'Riley Chen');
  }

  it('blocks a WhatsApp invite on click and Enter when the phone is missing or invalid', async () => {
    const user = userEvent.setup();
    await openInvite(user);
    expect(screen.getByLabelText('Phone number')).toHaveProperty('required', true);
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(await screen.findByText(PROVIDER_PHONE_REQUIRED_COPY)).toBeTruthy();
    expect(screen.queryByTestId('invite-whatsapp-ready')).toBeNull();

    await user.type(screen.getByLabelText('Phone number'), '555-0100');
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(await screen.findByText(/looks short/)).toBeTruthy();

    await user.clear(screen.getByLabelText('Phone number'));
    screen.getByLabelText('Phone number').focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText(PROVIDER_PHONE_REQUIRED_COPY)).toBeTruthy();
    expect(screen.queryByTestId('invite-whatsapp-ready')).toBeNull();
  });

  it('sends a WhatsApp invite when the phone is valid', async () => {
    const user = userEvent.setup();
    await openInvite(user);
    await user.type(screen.getByLabelText('Phone number'), '9175550199');
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(await screen.findByTestId('invite-whatsapp-ready')).toBeTruthy();
  });

  it('blocks an email invite until a valid provider phone is entered', async () => {
    const user = userEvent.setup();
    await openInvite(user);
    await user.click(screen.getByTestId('invite-channel-email'));
    await user.type(screen.getByLabelText('Email Address'), 'riley@example.com');
    expect(screen.getByTestId('invite-provider-phone')).toHaveProperty('required', true);
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(await screen.findByText(PROVIDER_PHONE_REQUIRED_COPY)).toBeTruthy();
    expect(screen.queryByTestId('invite-email-ready')).toBeNull();

    await user.type(screen.getByTestId('invite-provider-phone'), '555');
    await user.keyboard('{Enter}');
    expect(await screen.findByText(/looks short/)).toBeTruthy();

    await user.clear(screen.getByTestId('invite-provider-phone'));
    await user.type(screen.getByTestId('invite-provider-phone'), '917-555-0164');
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(await screen.findByTestId('invite-email-ready')).toBeTruthy();
  });

  it('blocks a QR invite until a valid provider phone is entered', async () => {
    const user = userEvent.setup();
    await openInvite(user);
    await user.click(screen.getByTestId('invite-channel-qr'));
    expect(screen.getByTestId('invite-provider-phone')).toHaveProperty('required', true);
    expect(screen.queryByText(/No phone number or email is needed/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(await screen.findByText(PROVIDER_PHONE_REQUIRED_COPY)).toBeTruthy();
    expect(screen.queryByTestId('invite-qr-ready-sheet')).toBeNull();

    await user.type(screen.getByTestId('invite-provider-phone'), '555');
    screen.getByTestId('invite-provider-phone').focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText(/looks short/)).toBeTruthy();

    await user.clear(screen.getByTestId('invite-provider-phone'));
    await user.type(screen.getByTestId('invite-provider-phone'), '646-555-0198');
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(await screen.findByTestId('invite-qr-ready-sheet')).toBeTruthy();
  });

  it('opens the helper invite sheet from Quick Setup', async () => {
    const items = quickSetupItems({ hasEntry: false, hasHelper: false, hasNote: false });
    expect(items.find((item) => item.id === 'helper')?.href).toBe('/people?invite=1');
    render(
      <HouseholdProvider>
        <StoreProvider boot={{ initial: homeWith(), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
          <ToastProvider>
            <MemoryRouter>
              <QuickSetupCard demo={false} />
            </MemoryRouter>
          </ToastProvider>
        </StoreProvider>
      </HouseholdProvider>,
    );
    expect(screen.getByRole('link', { name: /Invite First Helper/ }).getAttribute('href')).toBe('/people?invite=1');
  });
});

describe('other add-provider entry points', () => {
  beforeEach(() => {
    localStorage.clear();
    writeMode('home');
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('sends People, empty home, messages, and invite hub to an add-provider flow', async () => {
    const user = userEvent.setup();
    renderApp('/people');
    await user.click(screen.getByRole('button', { name: '+ Invite' }));
    expect(await screen.findByText('Add Service Provider')).toBeTruthy();
    expect(screen.getByLabelText('Phone number')).toHaveProperty('required', true);

    cleanup();
    renderApp('/');
    expect(screen.getByRole('link', { name: 'Add a provider' }).getAttribute('href')).toBe('/providers/new');

    cleanup();
    renderApp('/messages');
    expect(screen.getByRole('link', { name: 'Add a provider' }).getAttribute('href')).toBe('/providers/new');

    cleanup();
    renderApp('/invite-hub');
    expect(screen.getByRole('link', { name: 'Send via SMS / WhatsApp / Email' }).getAttribute('href')).toBe('/people?invite=1');

    cleanup();
    render(
      <HouseholdProvider>
        <StoreProvider boot={{ initial: homeWith(), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
          <ToastProvider>
            <MemoryRouter>
              <BookVisitModal onClose={() => undefined} />
            </MemoryRouter>
          </ToastProvider>
        </StoreProvider>
      </HouseholdProvider>,
    );
    expect(screen.getByRole('link', { name: 'Add a provider' }).getAttribute('href')).toBe('/providers/new');
  });
});
