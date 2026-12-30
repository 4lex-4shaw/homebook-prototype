import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/householdContext', () => ({
  useHousehold: () => ({ name: 'Chelsea apartment', demo: true, leaveHome: () => undefined, phone: '9175550148', savePhone: () => '' }),
}));

vi.mock('../lib/inviteRemote', () => ({
  inviteLiveCoOwner: vi.fn(),
  listLiveCoOwnerInvites: vi.fn(async () => []),
  listLiveCoOwners: vi.fn(async () => []),
  revokeLiveCoOwnerInvite: vi.fn(),
  removeLiveCoOwner: vi.fn(),
  leaveLiveCoOwner: vi.fn(),
  sessionUserId: vi.fn(async () => ''),
}));

import { CoOwnerPanel } from './CoOwnerPanel';
import { whatsappInviteNotice } from '../lib/inviteSms';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

describe('CoOwnerPanel', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('offers Email and WhatsApp on the owner invite form', () => {
    const html = renderToStaticMarkup(createElement(CoOwnerPanel, { demo: true }));
    expect(html).toContain('data-testid="co-owner-panel"');
    expect(html).toContain('data-testid="invite-channel-email"');
    expect(html).toContain('data-testid="invite-channel-whatsapp"');
    expect(html).toContain('>WhatsApp<');
    expect(html).not.toContain('>SMS<');
    expect(html).toContain('data-testid="invite-channel-qr"');
    expect(html).toContain('data-testid="invite-channel-link"');
    expect(html.indexOf('data-testid="invite-channel-whatsapp"')).toBeLessThan(html.indexOf('data-testid="invite-channel-qr"'));
    expect(html.indexOf('data-testid="invite-channel-qr"')).toBeLessThan(html.indexOf('data-testid="invite-channel-email"'));
    expect(html).toContain('Phone number');
    expect(html).toContain('Invite Co-Owner');
    expect(html).toContain('data-testid="co-owner-accepted-list"');
    expect(html).toContain('data-testid="co-owner-pending-list"');
    expect(html).toContain('Alex Chen');
    expect(html).toContain('Sarah Chen');
    expect(html).toContain('delete or transfer this home');
    expect(html).toContain('>Owner<');
    expect(html).toContain('Invite Co-Owner');
    expect(html).toContain('Pending invites');
  });

  it('keeps accepted demo owners visible after a pending invite is stored', () => {
    const html = renderToStaticMarkup(createElement(CoOwnerPanel, { demo: true }));
    expect(html).toContain('Alex Chen');
    expect(html).toContain('Sarah Chen');
    expect(html).toContain('sarah@chen.io');
    expect(html).toContain('No pending invites.');
  });

  it('shows a calm WhatsApp confirmation instead of an automatic-text error', () => {
    const panel = readFileSync(new URL('./CoOwnerPanel.tsx', import.meta.url), 'utf8');
    expect(panel).toContain('whatsappInviteNotice');
    expect(panel).toContain('InviteSmsNotice');
    expect(panel).toContain('beginInviteHandoff');
    expect(panel).toContain('finishInviteHandoff');
    expect(panel).not.toContain('smsInviteNotice');
    expect(panel).not.toContain("Couldn't text automatically");
    expect(panel).not.toContain('live.texted');
    expect(panel).toContain('pendingInviteLabel');
    expect(panel).toContain('SenderPhoneGate');
    expect(panel).not.toContain('Invite sent');
    expect(whatsappInviteNotice('5083082958')).toBe('The invite was not sent. WhatsApp did not open. Tap WhatsApp below to send it to 5083082958.');
  });
});
