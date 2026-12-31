import { describe, expect, it } from 'vitest';
import { composeE164, formatDisplayPhone, phoneOtpProblem, phoneSignInProblem, signInPhoneStatusCopy, PHONE_NO_ACCOUNT_COPY } from './phoneSignIn';
import { readFileSync } from 'node:fs';

describe('phone sign-in helpers', () => {
  it('defaults US numbers to +1 E.164', () => {
    expect(composeE164('+1', '9175550100')).toBe('+19175550100');
    expect(composeE164('+1', '(917) 555-0100')).toBe('+19175550100');
    expect(composeE164('+1', '19175550100')).toBe('+19175550100');
    expect(composeE164('+44', '7700900123')).toBe('+447700900123');
    expect(composeE164('+1', '555')).toBeNull();
    expect(phoneSignInProblem('+1', '9175550100')).toBeNull();
    expect(phoneOtpProblem('123456')).toBeNull();
    expect(phoneOtpProblem('12')).toBe('Enter the 6-digit code.');
  });

  it('keeps email link, password, and restore flows on the welcome screen', () => {
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    const signIn = readFileSync(new URL('../components/AccountSignIn.tsx', import.meta.url), 'utf8');
    expect(signIn).toContain('Send link');
    expect(signIn).toContain('Use a password');
    expect(signIn).toContain('Forgot password');
    expect(signIn).toContain('Paste restore ticket');
    expect(welcome).toContain('AccountSignIn');
    expect(welcome).toContain('needsAccountEmail');
    expect(welcome).toContain('Add and verify an email address');
    expect(welcome).toContain('sessionVerifiedEmail');
    expect(welcome).not.toContain('prepare-phone-sign-in');
  });

  it('treats invite acceptance as signed-in for a phone session', () => {
    const invite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
    const qr = readFileSync(new URL('../pages/providerInviteCapture.tsx', import.meta.url), 'utf8');
    expect(invite).toContain('sessionSignedIn');
    expect(invite).toContain('onAuthStateChange');
    expect(invite).not.toContain('prepare-phone-sign-in');
    expect(qr).toContain('sessionSignedIn');
    expect(qr).toContain('onAuthStateChange');
  });

  it('formats a verified sign-in phone and never says someone else', () => {
    expect(formatDisplayPhone('9174992203')).toBe('(917) 499-2203');
    expect(signInPhoneStatusCopy('+19174992203')).toBe('Sign-in phone: (917) 499-2203 · Verified');
    expect(signInPhoneStatusCopy('')).toBe('Add a phone to sign in by text');
    expect(PHONE_NO_ACCOUNT_COPY).toContain('verify this phone in Account settings');
    expect(PHONE_NO_ACCOUNT_COPY.toLowerCase()).not.toContain('someone else');
    const account = readFileSync(new URL('./account.ts', import.meta.url), 'utf8');
    expect(account).toContain('shouldCreateUser: createUser, channel');
    expect(account).toContain('isUnpairedPhoneOtp');
    expect(account).not.toContain('already on another account');
    expect(account).not.toContain('someone else');
  });
});
