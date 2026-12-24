import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InviteContactField } from './InviteContactField';

describe('InviteContactField', () => {
  it('puts WhatsApp on the left and Email on the right', () => {
    const html = renderToStaticMarkup(createElement(InviteContactField, {
      channel: 'whatsapp',
      value: '',
      onChannel: () => undefined,
      onValue: () => undefined,
    }));
    const whatsappAt = html.indexOf('data-testid="invite-channel-whatsapp"');
    const emailAt = html.indexOf('data-testid="invite-channel-email"');
    expect(whatsappAt).toBeGreaterThan(-1);
    expect(emailAt).toBeGreaterThan(whatsappAt);
    expect(html).toContain('>WhatsApp<');
    expect(html).toContain('>Email<');
    expect(html).not.toContain('>SMS<');
    expect(html).toContain('Phone number');
    expect(html).toContain('type="tel"');
    expect(html).toContain('required');
  });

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
    expect(html).toContain('Email Address');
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
    expect(html).toContain('Phone number');
    expect(html).not.toContain('type="email"');
  });
});
