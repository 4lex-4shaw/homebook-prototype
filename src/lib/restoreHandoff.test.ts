import { describe, expect, it } from 'vitest';
import {
  authStorageKey,
  decodeRestoreTicket,
  encodeRestoreTicket,
  holdAuthCodeWithoutVerifier,
  nativeRestoreUrl,
  ticketFromNativeUrl,
} from './restoreHold';
import { claimRestoreTicket, looksLikeInviteLink } from './restoreHandoff';
import { HOME_SCREEN_INVITE_LINK_PASTE_COPY } from './restoreHoldCopy';

describe('restore handoff from the browser to the app', () => {
  it('holds a PKCE code when this browser has no verifier', () => {
    const store = new Map<string, string>();
    let replaced = '';
    const held = holdAuthCodeWithoutVerifier({
      href: 'https://4lex-4shaw.github.io/homebook-prototype/?code=restore-code&next=reset',
      supabaseUrl: 'https://ffhmsxgqzmljpyyidfrz.supabase.co',
      storage: { getItem: () => null },
      session: {
        setItem: (key, value) => {
          store.set(key, value);
        },
      },
      replaceUrl: (next) => {
        replaced = next;
      },
    });
    expect(held).toEqual({ code: 'restore-code', next: 'reset' });
    expect(store.get('homebook.heldAuthCode')).toContain('restore-code');
    expect(replaced).toBe('/homebook-prototype/?next=reset');
  });

  it('holds the code even when a leftover verifier is still stored', () => {
    const store = new Map<string, string>();
    let replaced = '';
    const held = holdAuthCodeWithoutVerifier({
      href: 'https://4lex-4shaw.github.io/homebook-prototype/?code=restore-code&next=reset',
      supabaseUrl: 'https://ffhmsxgqzmljpyyidfrz.supabase.co',
      storage: {
        getItem: (key) => (key === `${authStorageKey('https://ffhmsxgqzmljpyyidfrz.supabase.co')}-code-verifier` ? 'stale-verifier' : null),
      },
      session: {
        setItem: (key, value) => {
          store.set(key, value);
        },
      },
      replaceUrl: (next) => {
        replaced = next;
      },
    });
    expect(held).toEqual({ code: 'restore-code', next: 'reset' });
    expect(replaced).toBe('/homebook-prototype/?next=reset');
  });

  it('round-trips a restore ticket and a native app URL', () => {
    const ticket = encodeRestoreTicket({ kind: 'pkce', code: 'restore-code', next: 'reset' });
    expect(decodeRestoreTicket(ticket)).toEqual({ kind: 'pkce', code: 'restore-code', next: 'reset' });
    const url = nativeRestoreUrl(ticket, 'reset');
    expect(url.startsWith('homebook://restore?')).toBe(true);
    expect(ticketFromNativeUrl(url)).toEqual({ ticket, next: 'reset' });
  });

  it('rejects a pasted invite URL with a Home Screen sign-in code hint', async () => {
    const inviteUrl = 'https://4lex-4shaw.github.io/homebook-prototype/#/invite/abc123';
    expect(looksLikeInviteLink(inviteUrl)).toBe(true);
    await expect(claimRestoreTicket(inviteUrl)).rejects.toThrow(HOME_SCREEN_INVITE_LINK_PASTE_COPY);
    await expect(claimRestoreTicket(inviteUrl)).rejects.toThrow('invite link');
    await expect(claimRestoreTicket(inviteUrl)).rejects.toThrow('Sign in with your email');
  });
});
