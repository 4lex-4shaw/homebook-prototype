import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InviteSmsNotice } from './InviteSmsNotice';

describe('InviteSmsNotice', () => {
  it('renders Text sent to the phone after Twilio succeeds', () => {
    const html = renderToStaticMarkup(createElement(InviteSmsNotice, {
      texted: true,
      phone: '5083082958',
    }));
    expect(html).toContain('Text sent to 5083082958');
    expect(html).not.toContain("Couldn't text automatically");
  });

  it('renders the fallback notice when Twilio could not send', () => {
    const html = renderToStaticMarkup(createElement(InviteSmsNotice, {
      texted: false,
      smsError: 'The number +15083082958 is unverified. (21608)',
      phone: '5083082958',
    }));
    expect(html).toContain('Couldn&#x27;t text automatically — The number +15083082958 is unverified. (21608). Use Open in Messages or Copy link below.');
    expect(html).not.toContain('Text sent to');
  });
});
