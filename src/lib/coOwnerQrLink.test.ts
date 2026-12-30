import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { coOwnerInviteProblem } from './coOwner';
import { publicInviteOrigin, inviteUrl } from './magicInvite';
import { inviteContactLabel } from './inviteSms';
import { contactIsPhone } from './inviteSignIn';
import { prefillSignupContacts } from './signupContacts';

const migration = readFileSync(new URL('../../supabase/migrations/20261230201000_owner_coowner_provider_invites.sql', import.meta.url), 'utf8');
const helperInvite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
const invitePerson = readFileSync(new URL('../pages/invitePerson.tsx', import.meta.url), 'utf8');
const panel = readFileSync(new URL('../components/CoOwnerPanel.tsx', import.meta.url), 'utf8');
const ready = readFileSync(new URL('../components/InviteQrReady.tsx', import.meta.url), 'utf8');

describe('co-owner QR and share link', () => {
  it('lets a co-owner invite be created without a phone or email', () => {
    expect(coOwnerInviteProblem({ name: '', contact: '', channel: 'qr' })).toBeNull();
    expect(coOwnerInviteProblem({ name: '', contact: '', channel: 'link' })).toBeNull();
    expect(inviteContactLabel('', 'qr')).toBe('QR Code');
    expect(inviteContactLabel('', 'link')).toBe('Share link');
    expect(invitePerson).not.toContain('qrInviteContact');
    expect(panel).not.toContain('qrInviteContact');
    expect(panel).not.toContain('linkInviteContact');
    expect(ready).toContain('Link invite ready');
  });

  it('stores no placeholder contact and prefills only real invitee fields', () => {
    const invite = migration.slice(
      migration.indexOf('create or replace function public.invite_co_owner'),
      migration.indexOf('create or replace function public.create_account_invite'),
    );
    expect(migration).toContain('alter column contact drop not null');
    expect(migration).toContain("delivery in ('email', 'sms', 'whatsapp', 'qr', 'link')");
    expect(migration).toContain("contact like 'qr-%' or contact like 'link-%'");
    expect(invite).toContain('v_contact := null');
    expect(invite).not.toContain("v_contact := 'link-'");
    expect(invite).toContain("v_delivery in ('qr', 'link')");
    expect(helperInvite).toContain('invite?.inviteeEmail');
    expect(helperInvite).toContain('invite?.inviteePhone');
    expect(helperInvite).not.toContain("startsWith('qr-')");
    expect(contactIsPhone('qr-1234567890')).toBe(true);
    expect(prefillSignupContacts('', { email: 'ana@example.com', phone: '' })).toEqual({ email: 'ana@example.com', phone: '' });
  });

  it('builds public invite URLs for GitHub Pages and native shells', () => {
    expect(inviteUrl('abc', 'https://4lex-4shaw.github.io/homebook-prototype/')).toBe(
      'https://4lex-4shaw.github.io/homebook-prototype/#/invite/abc',
    );
    expect(publicInviteOrigin({
      origin: 'capacitor://localhost',
      pathname: '/',
      protocol: 'capacitor:',
      hostname: 'localhost',
    })).toBe('https://4lex-4shaw.github.io/homebook-prototype/');
  });
});
