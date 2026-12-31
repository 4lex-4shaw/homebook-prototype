/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SenderPhoneGate } from './SenderPhoneGate';

const persistAccountPhone = vi.fn(async (phone: string) => phone);
const requestPhoneChange = vi.fn(async (_phone: string) => undefined);
const verifyPhoneChange = vi.fn(async (_phone: string, _token: string) => undefined);

vi.mock('../lib/signupPhone', async () => {
  const actual = await vi.importActual<typeof import('../lib/signupPhone')>('../lib/signupPhone');
  return {
    ...actual,
    persistAccountPhone: (phone: string) => persistAccountPhone(phone),
    sessionAccountPhone: vi.fn(async () => ''),
  };
});

vi.mock('../lib/account', async () => {
  const actual = await vi.importActual<typeof import('../lib/account')>('../lib/account');
  return {
    ...actual,
    requestPhoneChange: (phone: string) => requestPhoneChange(phone),
    verifyPhoneChange: (phone: string, token: string) => verifyPhoneChange(phone, token),
    sessionAuthPhone: vi.fn(async () => ''),
  };
});

describe('invite sender phone gate', () => {
  beforeEach(() => {
    persistAccountPhone.mockClear();
    requestPhoneChange.mockClear();
    verifyPhoneChange.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it('stays open through code entry and does not finish when the code is first sent', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    render(<SenderPhoneGate onSaved={onSaved} />);

    await user.type(screen.getByTestId('sender-phone-number'), '9174992203');
    await user.click(screen.getByTestId('sender-phone-send'));

    expect(await screen.findByTestId('sender-phone-code')).toBeTruthy();
    expect(screen.getByTestId('sender-phone-gate')).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
    expect(requestPhoneChange).toHaveBeenCalled();

    await user.type(screen.getByTestId('sender-phone-code'), '123456');
    await user.click(screen.getByTestId('sender-phone-confirm'));
    expect(verifyPhoneChange).toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalled();
  });
});
