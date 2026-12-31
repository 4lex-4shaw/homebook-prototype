/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { HouseholdProvider } from '../lib/householdContext';
import { HelperInvitePage } from './helperInvite';
import { Onboarding } from './welcome';

vi.mock('../lib/account', async () => {
  const actual = await vi.importActual<typeof import('../lib/account')>('../lib/account');
  return {
    ...actual,
    sessionEmail: vi.fn(async () => null),
    requestEmailOtp: vi.fn(async () => undefined),
    listAccountHomes: vi.fn(async () => []),
    acceptInvites: vi.fn(async () => []),
  };
});

vi.mock('../lib/inviteRemote', async () => {
  const actual = await vi.importActual<typeof import('../lib/inviteRemote')>('../lib/inviteRemote');
  return {
    ...actual,
    lookupMagicInvite: vi.fn(async () => null),
    magicInviteHasEnded: vi.fn(async () => false),
    acceptLiveHelperInvite: vi.fn(async () => ({ homeId: '', spId: '' })),
  };
});

function renderWelcome() {
  return render(
    <HouseholdProvider>
      <ToastProvider>
        <MemoryRouter initialEntries={['/']}>
          <Onboarding />
        </MemoryRouter>
      </ToastProvider>
    </HouseholdProvider>,
  );
}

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

describe('signup screens require both email and phone', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('blocks new owner account creation until both contacts are valid', async () => {
    const user = userEvent.setup();
    renderWelcome();
    await user.click(await screen.findByRole('button', { name: 'New to Homebook? Create an account' }));
    await user.click(screen.getByRole('button', { name: 'Continue as Homeowner →' }));
    const send = screen.getByRole('button', { name: 'Send link' });
    expect(send).toHaveProperty('disabled', true);
    await user.type(screen.getByTestId('signup-email'), 'owner@example.com');
    expect(send).toHaveProperty('disabled', true);
    await user.type(screen.getByTestId('signup-phone'), '12');
    expect(send).toHaveProperty('disabled', true);
    await user.clear(screen.getByTestId('signup-phone'));
    await user.type(screen.getByTestId('signup-phone'), '9175550148');
    expect(send).toHaveProperty('disabled', false);
  });

  it('blocks new provider account creation until both contacts are valid', async () => {
    const user = userEvent.setup();
    renderWelcome();
    await user.click(await screen.findByRole('button', { name: 'New to Homebook? Create an account' }));
    await user.click(screen.getByRole('button', { name: /Service Provider/ }));
    await user.click(screen.getByRole('button', { name: 'Continue as Provider →' }));
    const send = screen.getByRole('button', { name: 'Send link' });
    expect(send).toHaveProperty('disabled', true);
    await user.type(screen.getByTestId('signup-phone'), '9175550148');
    expect(send).toHaveProperty('disabled', true);
    await user.type(screen.getByTestId('signup-email'), 'provider@example.com');
    expect(send).toHaveProperty('disabled', false);
  });

  it('keeps sign-in available with email only', async () => {
    renderWelcome();
    expect(await screen.findByTestId('phone-sign-in')).toBeTruthy();
    expect(screen.queryByTestId('signup-phone')).toBeNull();
    await userEvent.setup().click(screen.getByTestId('use-email-sign-in'));
    expect(screen.getByTestId('welcome-email-signin')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send link' })).toHaveProperty('disabled', false);
  });

  it('prefills a provider invite email and blocks accept until a valid phone is added', async () => {
    const user = userEvent.setup();
    renderInvite('demo-helper-maria');
    expect(await screen.findByTestId('helper-invite')).toBeTruthy();
    expect(screen.getByTestId('invite-email-input')).toHaveProperty('value', 'maria@cleanpro.co');
    expect(screen.getByTestId('invite-open-packet')).toHaveProperty('disabled', true);
    await user.type(screen.getByTestId('invite-phone-input'), '9175550148');
    expect(screen.getByTestId('invite-open-packet')).toHaveProperty('disabled', false);
    await user.click(screen.getByTestId('invite-open-packet'));
    expect(await screen.findByTestId('helper-packet')).toBeTruthy();
  });

  it('prefills an SMS invite phone and blocks accept until a valid email is added', async () => {
    const user = userEvent.setup();
    renderInvite('demo-helper-sms');
    expect(await screen.findByTestId('helper-invite')).toBeTruthy();
    expect(screen.getByTestId('invite-phone-input')).toHaveProperty('value', '+15550109999');
    expect(screen.getByTestId('invite-open-packet')).toHaveProperty('disabled', true);
    await user.type(screen.getByTestId('invite-email-input'), 'jordan@example.com');
    expect(screen.getByTestId('invite-open-packet')).toHaveProperty('disabled', false);
  });

  it('requires both contacts before a demo owner invite can continue', async () => {
    const user = userEvent.setup();
    renderInvite('demo-co-owner');
    expect(await screen.findByTestId('helper-invite')).toBeTruthy();
    expect(screen.getByTestId('invite-email-input')).toHaveProperty('value', 'jamie@example.com');
    expect(screen.getByTestId('invite-open-packet')).toHaveProperty('disabled', true);
    await user.type(screen.getByTestId('invite-phone-input'), '9175550199');
    expect(screen.getByTestId('invite-open-packet')).toHaveProperty('disabled', false);
  });
});
