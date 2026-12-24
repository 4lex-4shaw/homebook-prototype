import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InviteSmsNotice } from './InviteSmsNotice';

describe('InviteSmsNotice', () => {
  it('renders a calm WhatsApp confirmation for the phone invite', () => {
    const html = renderToStaticMarkup(createElement(InviteSmsNotice, {
      phone: '5083082958',
    }));
    expect(html).toContain('The invite was not sent. WhatsApp did not open. Tap WhatsApp below to send it to 5083082958.');
    expect(html).not.toContain("Couldn't text automatically");
    expect(html).not.toContain('Text sent to');
    expect(html).not.toContain('Invite sent');
  });
});
