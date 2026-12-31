import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEGAL_CONTACT_EMAIL, LEGAL_LAST_UPDATED, SMS_CODE_CONSENT } from './legal';

describe('public legal documents', () => {
  it('ships static Privacy and Terms pages a carrier reviewer can open directly', () => {
    const privacy = readFileSync(new URL('../../public/privacy.html', import.meta.url), 'utf8');
    const terms = readFileSync(new URL('../../public/terms.html', import.meta.url), 'utf8');
    expect(privacy).toContain('<h1>Privacy Policy</h1>');
    expect(privacy).toContain(LEGAL_LAST_UPDATED);
    expect(privacy).toContain('Supabase');
    expect(privacy).toContain('Pingram');
    expect(privacy).toContain('Twilio');
    expect(privacy).toContain('Mobile numbers and SMS opt-in consent are not sold or shared with third parties or affiliates');
    expect(privacy).toContain(LEGAL_CONTACT_EMAIL);
    expect(terms).toContain('<h1>Terms of Service</h1>');
    expect(terms).toContain('The program name is <strong>Homebook</strong>');
    expect(terms).toContain('Reply <strong>STOP</strong> to opt out and <strong>HELP</strong> for help');
    expect(terms).toContain('Carriers are not liable for delayed or undelivered messages');
    expect(terms).toContain('New York');
  });

  it('keeps the sign-in consent line short and linked to Terms and Privacy', () => {
    expect(SMS_CODE_CONSENT).toContain('one-time code by text');
    expect(SMS_CODE_CONSENT).toContain('Msg & data rates may apply');
    expect(SMS_CODE_CONSENT).toContain('Reply STOP to opt out');
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
    expect(app).toContain('path="/privacy"');
    expect(app).toContain('path="/terms"');
    expect(app).toContain("location.pathname === '/privacy'");
  });
});
