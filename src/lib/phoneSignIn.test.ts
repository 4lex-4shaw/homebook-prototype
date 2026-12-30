import { describe, expect, it } from 'vitest';
import { composeE164, phoneOtpProblem, phoneSignInProblem } from './phoneSignIn';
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
    expect(welcome).toContain('Send link');
    expect(welcome).toContain('Use a password');
    expect(welcome).toContain('Forgot password');
    expect(welcome).toContain('Paste restore ticket');
    expect(welcome).toContain('PhoneSignInPanel');
    expect(welcome).toContain('welcome-phone-signin');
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
});
