import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { coOwnerInviteProblem } from './coOwner';
import { publicInviteOrigin, inviteUrl } from './magicInvite';
import { openInviteContact } from './inviteContact';

const migration = readFileSync(new URL('../../supabase/migrations/20261230201000_owner_coowner_provider_invites.sql', import.meta.url), 'utf8');
const helperInvite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
const invitePerson = readFileSync(new URL('../pages/invitePerson.tsx', import.meta.url), 'utf8');
const panel = readFileSync(new URL('../components/CoOwnerPanel.tsx', import.meta.url), 'utf8');

describe('co-owner QR and share link', () => {
  it('lets a co-owner invite be created without a phone or email', () => {
    expect(coOwnerInviteProblem({ name: '', contact: '', channel: 'qr' })).toBeNull();
    expect(coOwnerInviteProblem({ name: '', contact: '', channel: 'link' })).toBeNull();
    expect(openInviteContact('qr-abc')).toBe(true);
    expect(openInviteContact('link-abc')).toBe(true);
    expect(invitePerson).toContain('includeLink={kind === \'co_owner\'}');
    expect(panel).toContain('includeLink');
    expect(panel).toContain('linkInviteContact');
  });

  it('keeps open-link co-owner invites single-use, expiring, and revocable', () => {
    const invite = migration.slice(
      migration.indexOf('create or replace function public.invite_co_owner'),
      migration.indexOf('create or replace function public.create_account_invite'),
    );
    expect(invite).toContain("left(v_contact, 5) = 'link-'");
    expect(invite).toContain("interval '14 days'");
    expect(invite).toContain('caller_is_home_admin');
    const accept = migration.slice(migration.indexOf('create or replace function public.accept_co_owner'));
    expect(accept.indexOf('lock_home_for_event_decision')).toBeLessThan(accept.indexOf('for update'));
    expect(accept).toContain('invite ended');
    expect(helperInvite).toContain('acceptLiveCoOwner');
    expect(helperInvite).toContain('Sign in or create an account');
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
    expect(inviteUrl('abc', publicInviteOrigin({
      origin: 'https://4lex-4shaw.github.io',
      pathname: '/homebook-prototype/',
      protocol: 'https:',
      hostname: '4lex-4shaw.github.io',
    }))).toBe('https://4lex-4shaw.github.io/homebook-prototype/#/invite/abc');
  });
});
