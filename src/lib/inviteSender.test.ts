import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  coOwnerInviteShareText,
  helperInviteShareText,
  inviteSenderName,
  nameFromEmail,
  resolveInviteSender,
} from './inviteSender';
import { inviteShareText, makeMagicInvite } from './magicInvite';

describe('invite sender name', () => {
  it('uses an explicit user_metadata.full_name', () => {
    expect(inviteSenderName({
      user: {
        email: 'fv5z2nvm@mail.grokbot.com',
        user_metadata: { full_name: 'Alex Forshaw' },
      },
    })).toBe('Alex Forshaw');
  });

  it('derives a title-cased name from a human-looking email', () => {
    expect(nameFromEmail('alex.forshaw@gmail.com')).toBe('Alex Forshaw');
    expect(inviteSenderName({
      user: { email: 'alex.forshaw@gmail.com', user_metadata: {} },
    })).toBe('Alex Forshaw');
  });

  it('falls back to I when the email local-part is not a name', () => {
    expect(nameFromEmail('fv5z2nvm+hbowner@mail.grokbot.com')).toBeNull();
    expect(inviteSenderName({
      user: { email: 'fv5z2nvm+hbowner@mail.grokbot.com', user_metadata: { email: 'fv5z2nvm+hbowner@mail.grokbot.com' } },
    })).toBe('I');
  });

  it('uses the demo owner name in demo mode', async () => {
    expect(inviteSenderName({ demo: true, demoOwnerName: 'Alex Chen' })).toBe('Alex Chen');
    expect(inviteSenderName({ demo: true })).toBe('I');
    await expect(resolveInviteSender({ demo: true })).resolves.toBe('Alex Chen');
  });

  it('formats the co-owner share message with the sender name', () => {
    expect(coOwnerInviteShareText('Alex Forshaw')).toBe('Alex Forshaw invited you to share Homebook as a co-owner. A co-owner can manage the home and can delete or transfer it.');
    expect(coOwnerInviteShareText('I')).toBe('I invited you to share Homebook as a co-owner. A co-owner can manage the home and can delete or transfer it.');
  });

  it('formats the helper share message with the sender name', () => {
    const invite = makeMagicInvite({
      homeName: 'Home',
      address: '1 Main Street',
      helperName: 'Maria Alvarez',
      role: 'Cleaner',
      language: 'en',
      contact: 'maria@example.com',
    });
    expect(invite.homeName).toBe('Home');
    expect(inviteShareText('Alex Forshaw')).toBe('Alex Forshaw invited you to Homebook. Open this link to see the home packet. No password needed.');
    expect(helperInviteShareText('I')).toBe('I invited you to Homebook. Open this link to see the home packet. No password needed.');
  });

  it('keeps co-owner share text on the sender helper', () => {
    const panel = readFileSync(new URL('../components/CoOwnerPanel.tsx', import.meta.url), 'utf8');
    expect(panel).toContain('coOwnerInviteShareText');
    expect(panel).toContain('resolveInviteSender');
    expect(panel).not.toContain('invited you to share Homebook as a co-owner.');
    expect(panel).not.toContain('${name.trim()}, ${homeName');
  });
});
