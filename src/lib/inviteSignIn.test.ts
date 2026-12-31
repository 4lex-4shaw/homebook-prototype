import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { PHONE_CODES_OFF_COPY } from './account';
import {
  contactIsPhone,
  inviteAuthError,
  MAGIC_LINK_COPY,
  OTP_ALTERNATE_LABEL,
  smsInviteAction,
} from './inviteSignIn';

describe('SMS invite sign-in', () => {
  it('opens the packet or emails a magic link and never asks for a phone code', () => {
    expect(contactIsPhone('+15550109999')).toBe(true);
    expect(contactIsPhone('jamie@example.com')).toBe(false);
    expect(smsInviteAction({ intent: 'packet', email: '', code: '' })).toEqual({ kind: 'packet' });
    expect(smsInviteAction({ intent: 'email', email: 'jamie@example.com', code: '' })).toEqual({
      kind: 'email-link',
      email: 'jamie@example.com',
    });
    expect(smsInviteAction({ intent: 'email', email: '+15550109999', code: '' }).kind).toBe('invalid');
    expect(smsInviteAction({ intent: 'code', email: 'jamie@example.com', code: '123456' })).toEqual({
      kind: 'email-code',
      email: 'jamie@example.com',
      code: '123456',
    });
    expect(JSON.stringify(smsInviteAction({ intent: 'packet', email: '+15550109999', code: '' }))).not.toContain('phone');
  });

  it('surfaces phone_provider_disabled instead of hiding the HTTP 400', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const message = inviteAuthError({
      status: 400,
      code: 'phone_provider_disabled',
      message: 'Unsupported phone provider',
    });
    expect(message).toBe(PHONE_CODES_OFF_COPY);
    expect(message).not.toContain('If this invite is live');
    expect(message).not.toContain('000000');
    expect(message.toLowerCase()).toContain('email');
    const page = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    expect(page).toContain('AccountSignIn');
    expect(page).not.toContain('signInWithOtp');
    expect(page).not.toContain('If this invite is live');
    expect(page).toContain('Open the home packet');
    expect(page).toContain('acceptOneTapCoOwner');
    expect(page).toContain('rememberPendingInvite');
    expect(page).toContain('invite-email-input');
    expect(page).toContain('MAGIC_LINK_COPY');
    expect(page).toContain('OTP_ALTERNATE_LABEL');
    const signIn = readFileSync(new URL('../components/AccountSignIn.tsx', import.meta.url), 'utf8');
    expect(signIn).toContain('MAGIC_LINK_COPY');
    expect(signIn).toContain('Paste restore ticket');
    expect(welcome).toContain('AccountSignIn');
    expect(welcome).not.toContain('OTP_ALTERNATE_LABEL');
    expect(welcome).not.toContain('Check your email for the code');
    expect(MAGIC_LINK_COPY).toBe('Check your email and tap the sign-in link. If it is not in your inbox, check Spam or Junk.');
    expect(OTP_ALTERNATE_LABEL).toBe('Have a 6-digit code instead?');
  });
});
