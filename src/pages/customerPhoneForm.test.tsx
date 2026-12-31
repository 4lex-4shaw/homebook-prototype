/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomerPhoneForm } from './onboarding';

const savePhone = vi.fn(() => '');
const persistAccountPhone = vi.fn(async (phone: string) => phone);
const requestPhoneChange = vi.fn(async (_phone: string) => undefined);
const verifyPhoneChange = vi.fn(async (_phone: string, _token: string) => undefined);
const sessionAuthPhone = vi.fn(async () => '');

vi.mock('../lib/householdContext', () => ({
  useHousehold: () => ({ phone: '', savePhone }),
}));

vi.mock('../lib/signupPhone', async () => {
  const actual = await vi.importActual<typeof import('../lib/signupPhone')>('../lib/signupPhone');
  return {
    ...actual,
    persistAccountPhone: (phone: string) => persistAccountPhone(phone),
  };
});

vi.mock('../lib/account', async () => {
  const actual = await vi.importActual<typeof import('../lib/account')>('../lib/account');
  return {
    ...actual,
    requestPhoneChange: (phone: string) => requestPhoneChange(phone),
    verifyPhoneChange: (phone: string, token: string) => verifyPhoneChange(phone, token),
    sessionAuthPhone: () => sessionAuthPhone(),
  };
});

describe('personal phone stays off the home contact number', () => {
  beforeEach(() => {
    savePhone.mockClear();
    persistAccountPhone.mockClear();
    requestPhoneChange.mockClear();
    verifyPhoneChange.mockClear();
    sessionAuthPhone.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it('does not write homes.phone when the personal number is saved or verified', async () => {
    const user = userEvent.setup();
    render(<CustomerPhoneForm />);
    expect(screen.getByTestId('also-home-contact').querySelector('input')).toHaveProperty('checked', false);

    await user.type(screen.getByTestId('customer-own-phone-number'), '9174992203');
    await user.click(screen.getByTestId('customer-own-phone-skip'));
    expect((await screen.findByTestId('customer-own-phone-status')).textContent).toContain('Not verified for sign-in');
    expect(savePhone).not.toHaveBeenCalled();
    expect(persistAccountPhone).toHaveBeenCalled();

    await user.click(screen.getByTestId('customer-own-phone-send'));
    expect(await screen.findByTestId('customer-own-phone-code')).toBeTruthy();
    expect(savePhone).not.toHaveBeenCalled();

    await user.type(screen.getByTestId('customer-own-phone-code'), '123456');
    await user.click(screen.getByTestId('customer-own-phone-confirm'));
    expect(await screen.findByText('Phone verified for sign-in.')).toBeTruthy();
    expect(savePhone).not.toHaveBeenCalled();
  });

  it('writes the home contact number only from its own save or the explicit checkbox', async () => {
    const user = userEvent.setup();
    render(<CustomerPhoneForm />);
    await user.type(screen.getByTestId('customer-phone'), '9175550100');
    await user.click(screen.getByRole('button', { name: 'Save phone' }));
    expect(savePhone).toHaveBeenCalledWith('9175550100');

    savePhone.mockClear();
    await user.type(screen.getByTestId('customer-own-phone-number'), '9174992203');
    await user.click(screen.getByRole('checkbox', { name: /Also use as this home's contact number/ }));
    await user.click(screen.getByTestId('customer-own-phone-skip'));
    expect(savePhone).toHaveBeenCalledWith('9174992203');
  });
});
