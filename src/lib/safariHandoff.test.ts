import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { iosBrowser, needsSafariHomeScreenHandoff } from './install';
import {
  cleanHomebookAppUrl,
  inviteLinkForSafari,
  POST_ACCEPT_SAFARI_STEPS,
  safariHandoffUrl,
} from './safariHandoff';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1';

describe('iOS Safari handoff', () => {
  it('detects iPhone Chrome separately from Safari and asks for a Safari handoff', () => {
    expect(iosBrowser(IPHONE_CHROME)).toBe('chrome');
    expect(iosBrowser(IPHONE_SAFARI)).toBe('safari');
    expect(needsSafariHomeScreenHandoff({ userAgent: IPHONE_CHROME, standalone: false, native: false })).toBe(true);
    expect(needsSafariHomeScreenHandoff({ userAgent: IPHONE_SAFARI, standalone: false, native: false })).toBe(false);
  });

  it('copies the unused invite link before accept and the clean app URL after accept', () => {
    const invite = 'https://4lex-4shaw.github.io/homebook-prototype/#/invite/live-token';
    expect(inviteLinkForSafari(invite)).toBe(invite);
    expect(safariHandoffUrl('pre-accept', invite)).toBe(invite);
    expect(cleanHomebookAppUrl(invite)).toBe('https://4lex-4shaw.github.io/homebook-prototype/');
    expect(safariHandoffUrl('post-accept', invite)).toBe('https://4lex-4shaw.github.io/homebook-prototype/');
    expect(cleanHomebookAppUrl('https://4lex-4shaw.github.io/homebook-prototype/?next=invite#/invite/used-token')).toBe(
      'https://4lex-4shaw.github.io/homebook-prototype/',
    );
    expect(cleanHomebookAppUrl(invite)).not.toContain('#/invite');
    expect(cleanHomebookAppUrl(invite)).not.toContain('live-token');
  });

  it('preserves co-owner, provider, QR, and magic-link tokens when copying from Chrome to Safari', () => {
    const origin = 'https://4lex-4shaw.github.io/homebook-prototype/';
    expect(inviteLinkForSafari(`${origin}?utm=chrome#/invite/co-owner-qr-token`)).toBe(`${origin}#/invite/co-owner-qr-token`);
    expect(inviteLinkForSafari(`${origin}#/invite/co-owner-magic-token`)).toBe(`${origin}#/invite/co-owner-magic-token`);
    expect(inviteLinkForSafari(`${origin}#/invite/provider-qr-token`)).toBe(`${origin}#/invite/provider-qr-token`);
    expect(inviteLinkForSafari(`${origin}#/invite/provider-magic-token`)).toBe(`${origin}#/invite/provider-magic-token`);
    expect(inviteLinkForSafari(`${origin}#/i/short-token`)).toBe(`${origin}#/invite/short-token`);
    expect(inviteLinkForSafari(`${origin}#/provider-invite/handshake01`)).toBe(`${origin}#/provider-invite/handshake01`);
    expect(inviteLinkForSafari(`${origin}?code=stale-pkce#/invite/live-token`)).toContain('#/invite/live-token');
    expect(inviteLinkForSafari(`${origin}?code=stale-pkce#/invite/live-token`)).not.toContain('stale-pkce');
  });

  it('strips path-based invite tokens so Safari opens the hash route at the app root', () => {
    const origin = 'https://4lex-4shaw.github.io/homebook-prototype/';
    expect(inviteLinkForSafari('https://4lex-4shaw.github.io/homebook-prototype/i/live-token')).toBe(`${origin}#/invite/live-token`);
    expect(inviteLinkForSafari('https://4lex-4shaw.github.io/homebook-prototype/invite/live-token')).toBe(`${origin}#/invite/live-token`);
    expect(inviteLinkForSafari('https://4lex-4shaw.github.io/homebook-prototype/provider-invite/handshake01')).toBe(`${origin}#/provider-invite/handshake01`);
    expect(new URL(inviteLinkForSafari('https://4lex-4shaw.github.io/homebook-prototype/i/live-token')).pathname).toBe('/homebook-prototype/');
    expect(new URL(inviteLinkForSafari('https://4lex-4shaw.github.io/homebook-prototype/invite/live-token')).pathname).toBe('/homebook-prototype/');
  });

  it('tells a signed-up Chrome user to paste the clean link, sign in, then add to Home Screen', () => {
    expect(POST_ACCEPT_SAFARI_STEPS[0]).toContain('Copy Homebook link');
    expect(POST_ACCEPT_SAFARI_STEPS[1]).toContain('Open Safari');
    expect(POST_ACCEPT_SAFARI_STEPS[2]).toMatch(/Sign in/);
    expect(POST_ACCEPT_SAFARI_STEPS[3]).toContain('Add to Home Screen');
  });

  it('lets Safari open the clean app URL and sign in without a leftover invite redirect', () => {
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    const pending = readFileSync(new URL('./pendingInvite.ts', import.meta.url), 'utf8');
    expect(welcome).toContain('Sign in');
    expect(welcome).toContain('listAccountHomes');
    expect(welcome).toContain('rows.length === 1 && !readPendingInvite()');
    expect(pending).toContain('homebook.pendingInvite.v1');
    expect(cleanHomebookAppUrl('https://4lex-4shaw.github.io/homebook-prototype/#/provider-invite/abc')).not.toContain('provider-invite');
  });
});
