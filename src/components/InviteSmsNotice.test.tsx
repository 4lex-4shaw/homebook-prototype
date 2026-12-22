import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InviteSmsNotice } from './InviteSmsNotice';

describe('InviteSmsNotice', () => {
  it('renders a calm WhatsApp confirmation for the phone invite', () => {
    const html = renderToStaticMarkup(createElement(InviteSmsNotice, {
      phone: '5083082958',
    }));
    expect(html).toContain('Invite ready — tap WhatsApp below to send it to 5083082958.');
    expect(html).not.toContain("Couldn't text automatically");
    expect(html).not.toContain('Text sent to');
  });
});
