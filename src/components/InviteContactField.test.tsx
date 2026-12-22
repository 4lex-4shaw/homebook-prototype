import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InviteContactField } from './InviteContactField';

describe('InviteContactField', () => {
  it('shows Email and WhatsApp as one-word toggle labels', () => {
    const html = renderToStaticMarkup(createElement(InviteContactField, {
      channel: 'email',
      value: '',
      onChannel: () => undefined,
      onValue: () => undefined,
    }));
    expect(html).toContain('data-testid="invite-channel-email"');
    expect(html).toContain('data-testid="invite-channel-whatsapp"');
    expect(html).toContain('>Email<');
    expect(html).toContain('>WhatsApp<');
    expect(html).not.toContain('>SMS<');
    expect(html).toContain('type="email"');
    expect(html).toContain('placeholder="name@example.com"');
  });

  it('shows a phone field when WhatsApp is selected', () => {
    const html = renderToStaticMarkup(createElement(InviteContactField, {
      channel: 'whatsapp',
      value: '9175550199',
      onChannel: () => undefined,
      onValue: () => undefined,
    }));
    expect(html).toContain('type="tel"');
    expect(html).toContain('inputMode="tel"');
    expect(html).toContain('placeholder="(555) 123-4567"');
    expect(html).toContain('value="9175550199"');
    expect(html).toContain('Phone');
    expect(html).not.toContain('type="email"');
  });
});
