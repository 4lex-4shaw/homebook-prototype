import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const getSession = vi.fn();
vi.mock('./supabaseClient', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    auth: { getSession: () => getSession() },
  },
}));

import { createOwnHomeScreenInvite, inviteStartsOnHomeScreen, shouldOfferInviteHomeScreenPrompt } from './inviteHomeScreen';

describe('invite Home Screen steps', () => {
  beforeEach(() => {
    rpc.mockReset();
    getSession.mockReset();
  });

  it('offers the prompt in a phone browser and hides it in the installed app', () => {
    expect(shouldOfferInviteHomeScreenPrompt({ standalone: false, native: false, phone: true })).toBe(true);
    expect(shouldOfferInviteHomeScreenPrompt({ standalone: true, native: false, phone: true })).toBe(false);
    expect(shouldOfferInviteHomeScreenPrompt({ standalone: false, native: true, phone: true })).toBe(false);
    expect(shouldOfferInviteHomeScreenPrompt({ standalone: false, native: false, phone: false })).toBe(false);
  });

  it('starts on the Home Screen steps only in an iPhone browser', () => {
    expect(inviteStartsOnHomeScreen({ standalone: false, native: false, ios: true })).toBe(true);
    expect(inviteStartsOnHomeScreen({ standalone: true, native: false, ios: true })).toBe(false);
    expect(inviteStartsOnHomeScreen({ standalone: false, native: true, ios: true })).toBe(false);
    expect(inviteStartsOnHomeScreen({ standalone: false, native: false, ios: false })).toBe(false);
  });

  it('drops the manifest for iPhone invite addresses before the app loads', () => {
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? '';
    const removed = (hash: string, userAgent: string) => {
      const remove = vi.fn();
      new Function('location', 'navigator', 'document', script)(
        { hash },
        { userAgent, platform: 'iPhone', maxTouchPoints: 5 },
        { querySelector: () => ({ remove }) },
      );
      return remove.mock.calls.length === 1;
    };
    expect(html.indexOf('rel="manifest"')).toBeLessThan(html.indexOf('<script>'));
    expect(removed('#/invite/abc12345', 'iPhone')).toBe(true);
    expect(removed('#/i/abc12345', 'iPhone')).toBe(true);
    expect(removed('#/', 'iPhone')).toBe(false);
    expect(removed('#/invite-hub', 'iPhone')).toBe(false);
    expect(removed('#/invite/abc12345', 'Android')).toBe(false);
  });

  it('makes a one-time link for the account already signed in', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { email: 'coowner-inv-1@invite.homebook.local' } } } });
    rpc.mockResolvedValue({ data: { ok: true, token: 'fresh-token' }, error: null });
    await expect(createOwnHomeScreenInvite('home-1', 'Ana Forshaw')).resolves.toBe('fresh-token');
    expect(rpc).toHaveBeenCalledWith('invite_co_owner', { p_home_id: 'home-1', p_email: 'coowner-inv-1@invite.homebook.local', p_name: 'Ana Forshaw' });
  });

  it('does not make a link without a sign-in', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    await expect(createOwnHomeScreenInvite('home-1', 'Ana Forshaw')).rejects.toThrow('Sign in to this home first.');
    expect(rpc).not.toHaveBeenCalled();
  });
});
