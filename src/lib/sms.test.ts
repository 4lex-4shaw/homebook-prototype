import { describe, expect, it } from 'vitest';
import { normalizeProvider } from './providers';
import { confirmationText, indefiniteArticle, smsHref } from './sms';
import type { Provider } from './types';

describe('confirmation texts', () => {
  it('names the provider, the appointment, the time, and the address', () => {
    expect(
      confirmationText({
        name: 'Jordan Hale',
        appointment: 'Cleaner',
        when: 'Thu, Dec 17, 9:00–10:00 AM',
        place: '12 Oak',
      }),
    ).toBe(
      'Hi Jordan Hale, please confirm a Cleaner appointment for Thu, Dec 17, 9:00–10:00 AM at 12 Oak. Reply YES to confirm.',
    );
    expect(confirmationText({ name: '', appointment: 'Electrician', when: 'Tue, 3:00 PM' })).toBe(
      'Hi there, please confirm an Electrician appointment for Tue, 3:00 PM at your home. Reply YES to confirm.',
    );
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
