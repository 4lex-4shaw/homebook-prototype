import { describe, expect, it } from 'vitest';
import { inviteChannelFor, inviteContactProblem, inviteEmailProblem, invitePhoneProblem } from './inviteContact';

describe('invite contact validators', () => {
  it('accepts a real email and rejects phones or malformed addresses in Email mode', () => {
    expect(inviteEmailProblem('maria@example.com')).toBeNull();
    expect(inviteEmailProblem('')).toBe('Add their email.');
    expect(inviteEmailProblem('9175550100')).toBe('Enter an email address, not a phone number.');
    expect(inviteEmailProblem('(555) 123-4567')).toBe('Enter an email address, not a phone number.');
    expect(inviteEmailProblem('maria@')).toBe('That email doesn’t look right.');
    expect(inviteEmailProblem('not-an-email')).toBe('That email doesn’t look right.');
    expect(inviteContactProblem('email', 'riley@example.com')).toBeNull();
  });

  it('accepts a 10–15 digit phone and rejects emails or bad numbers in WhatsApp mode', () => {
    expect(invitePhoneProblem('(555) 123-4567')).toBeNull();
    expect(invitePhoneProblem('+1 917 555 0100')).toBeNull();
    expect(invitePhoneProblem('+44 7700 900123')).toBeNull();
    expect(invitePhoneProblem('')).toBe('Add their phone number.');
    expect(invitePhoneProblem('riley@example.com')).toBe('Enter a phone number, not an email.');
    expect(invitePhoneProblem('555-0100')).toBe('That phone number looks short. Use 10 to 15 digits.');
    expect(invitePhoneProblem('1234567890123456')).toBe('That phone number looks too long. Use 10 to 15 digits.');
    expect(inviteContactProblem('whatsapp', '9175550199')).toBeNull();
    expect(inviteContactProblem('whatsapp', 'riley@example.com')).toBe('Enter a phone number, not an email.');
    expect(inviteChannelFor('riley@example.com')).toBe('email');
    expect(inviteChannelFor('9175550199')).toBe('whatsapp');
  });

  it('lets a QR invite skip phone and email', () => {
    expect(inviteContactProblem('qr', '')).toBeNull();
    expect(inviteChannelFor('qr-abc123')).toBe('qr');
  });
});
