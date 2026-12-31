import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pendingInviteLabel, whatsappInviteNotice, whatsappOpenedNotice } from './inviteSms';

describe('signup phone and honest invite confirmation', () => {
  it('requires a phone number on create-account and saves it when the home is created', () => {
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    expect(welcome).toContain('SignupContactFields');
    expect(welcome).toContain('signupContactsProblem({ email: contact, phone: signupPhone })');
    expect(welcome).toContain('persistAccountPhone');
    expect(welcome).toContain('phone: savedPhone');
    expect(welcome).toContain('signup-phone-step');
    expect(welcome).not.toContain("phone: ''");
  });

  it('does not claim a WhatsApp invite was sent before the share happens', () => {
    expect(whatsappInviteNotice('5083082958')).toBe('The invite was not sent. WhatsApp did not open. Tap WhatsApp below to send it to 5083082958.');
    const sheet = readFileSync(new URL('../components/MagicInviteSheet.tsx', import.meta.url), 'utf8');
    expect(sheet).toContain("useState<InviteChannel>('whatsapp')");
    expect(sheet).toContain('beginInviteHandoff');
    expect(sheet).toContain('finishInviteHandoff');
    expect(whatsappOpenedNotice('5083082958')).toContain('WhatsApp opened');
    expect(pendingInviteLabel('5083082958')).toBe('Invite created · not sent');
    expect(pendingInviteLabel('ana@example.com')).toBe('Invite created');
    expect(pendingInviteLabel('qr-abc123', 'qr')).toBe('QR invite created');
    const helper = readFileSync(new URL('../components/HelperInvitesPanel.tsx', import.meta.url), 'utf8');
    expect(helper).toContain('pendingInviteLabel');
    expect(helper).not.toContain('Invite sent');
    expect(sheet).toContain('SenderPhoneGate');
    expect(sheet).toContain('INVITE_NEEDS_PHONE_COPY');
    expect(sheet).toContain('useSenderPhone');
  });

  it('does not copy a cached personal phone into an empty home contact number', () => {
    const household = readFileSync(new URL('./householdContext.tsx', import.meta.url), 'utf8');
    expect(household).not.toContain('readSignupPhone');
    expect(household).not.toContain('adoptedSignupPhone');
    const invite = readFileSync(new URL('../pages/invitePerson.tsx', import.meta.url), 'utf8');
    const coOwner = readFileSync(new URL('../components/CoOwnerPanel.tsx', import.meta.url), 'utf8');
    expect(invite).toContain('useSenderPhone');
    expect(coOwner).toContain('useSenderPhone');
    expect(invite).not.toContain('knownAccountPhone()');
    expect(coOwner).not.toContain('knownAccountPhone()');
  });
});
