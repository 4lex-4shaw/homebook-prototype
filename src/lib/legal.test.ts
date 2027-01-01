import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEGAL_CONTACT_EMAIL, SMS_CODE_CONSENT, SMS_INVITE_CONSENT } from './legal';
import { serviceWorkerSource } from './serviceWorkerSource';

describe('public legal documents', () => {
  it('ships static Privacy and Terms pages a carrier reviewer can open directly', () => {
    const privacy = readFileSync(new URL('../../public/privacy.html', import.meta.url), 'utf8');
    const terms = readFileSync(new URL('../../public/terms.html', import.meta.url), 'utf8');
    expect(privacy).toContain('<h1>Privacy Policy</h1>');
    expect(privacy).toContain('January 1, 2027');
    expect(privacy).toContain('Supabase stores the passkey public key, credential id, name, and usage dates');
    expect(privacy).toContain('biometric data never leave the device');
    expect(privacy).toContain('Supabase');
    expect(privacy).toContain('Pingram');
    expect(privacy).toContain('Google Gmail');
    expect(privacy).toContain('OpenStreetMap');
    expect(privacy).not.toContain('Twilio');
    expect(privacy).not.toContain('OpenAI');
    expect(privacy).toContain('Mobile numbers and SMS opt-in consent are not sold or shared with third parties or affiliates');
    expect(privacy).toContain('locally saved feedback is kept');
    expect(privacy).toContain('Records marked deleted stay in the database');
    expect(privacy).toContain(LEGAL_CONTACT_EMAIL);
    expect(terms).toContain('<h1>Terms of Service</h1>');
    expect(terms).toContain('The program name is <strong>Homebook</strong>');
    expect(terms).toContain('Homebook sends one-time sign-in codes by text');
    expect(terms).toContain('own WhatsApp or Messages app');
    expect(terms).not.toContain('invitation and appointment request texts');
    expect(terms).toContain('Reply <strong>STOP</strong> to opt out and <strong>HELP</strong> for help');
    expect(terms).toContain('Carriers are not liable for delayed or undelivered messages');
    expect(terms).toContain('New York');
  });

  it('keeps the sign-in consent line short and linked to Terms and Privacy', () => {
    expect(SMS_CODE_CONSENT).toContain('one-time code by text');
    expect(SMS_CODE_CONSENT).toContain('Msg & data rates may apply');
    expect(SMS_CODE_CONSENT).toContain('Reply STOP to opt out');
    expect(SMS_INVITE_CONSENT).toContain('your own WhatsApp or Messages app');
    expect(SMS_INVITE_CONSENT).not.toContain('Homebook may send an invitation text');
    const footer = readFileSync(new URL('../components/LegalFooter.tsx', import.meta.url), 'utf8');
    expect(footer).toContain('target="_blank"');
    expect(footer).toContain('rel="noopener noreferrer"');
    expect(footer).toContain("legalStaticHref('privacy')");
    const sw = serviceWorkerSource('/homebook-prototype/', 'abc123');
    expect(sw).toContain("url.pathname === BASE + 'privacy.html'");
    expect(sw).toContain('cache.put(legalPage ? event.request : BASE, copy)');
  });
});
