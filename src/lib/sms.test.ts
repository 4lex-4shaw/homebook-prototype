import { describe, expect, it } from 'vitest';
import { normalizeProvider } from './providers';
import { confirmationText, hideDataDetectors, indefiniteArticle, smsHref } from './sms';
import type { Provider } from './types';

describe('confirmation texts', () => {
  it('points at one link and does not leave a date, time, or address for the phone to link', () => {
    const url = 'https://4lex-4shaw.github.io/homebook-prototype/#/yes/abc';
    const body = confirmationText({
      name: 'Jordan Hale',
      appointment: 'Cleaner',
      when: 'Thu, Dec 17, 9:00–10:00 AM',
      place: '12 Oak Street',
      yesUrl: url,
    });
    expect(body).toContain('tap the link below to confirm');
    expect(body.toLowerCase()).not.toContain('reply yes');
    expect(body.match(/https?:\/\/\S+/g)).toEqual([url]);
    expect(body).not.toContain('Dec 17');
    expect(body).not.toContain('9:00');
    expect(body).not.toContain('9AM');
    expect(body).not.toContain('12 Oak');
    expect(hideDataDetectors('Dec 14, 9AM-12PM, 412 West 22nd Street')).not.toMatch(/\d{2}/);
    expect(indefiniteArticle('HVAC')).toBe('an');
    expect(indefiniteArticle('Dog walker')).toBe('a');
    expect(indefiniteArticle('Other')).toBe('an');
  });

  it('uses the iOS text link on iPhone and a query on other phones', () => {
    expect(smsHref('(917) 555-0100', 'Hi Jordan', false)).toBe('sms:9175550100?body=Hi%20Jordan');
    expect(smsHref('917-555-0100', 'Hi Jordan', true)).toBe('sms:9175550100&body=Hi%20Jordan');
    expect(smsHref('555', 'Hi', false)).toBe('');
  });

  it('defaults a provider’s contact method to text', () => {
    const provider = normalizeProvider({
      id: 'sp-ada',
      name: 'Ada',
      kind: 'cleaner',
      service: 'Cleaner',
      bio: '',
      rate: 0,
      durationMin: 60,
      venmo: '',
      zelle: '',
      phone: '917-555-0100',
      active: true,
      bookable: true,
      color: '#1f4d3c',
      slotTemplates: [],
    } as Provider);
    expect(provider.preferredContact).toBe('text');
  });
});
