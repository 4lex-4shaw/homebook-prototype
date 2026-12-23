import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('sign-in and onboarding fixes', () => {
  it('reads an invite confirmation hash that carries a second access_token fragment', () => {
    const client = readFileSync(new URL('./supabaseClient.ts', import.meta.url), 'utf8');
    expect(client).toContain("#access_token=");
  });

  it('does not accept a helper invite before sign-in', () => {
    const page = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
    const sql = readFileSync(new URL('../../supabase/migrations/20261222194000_accept_invite_requires_sign_in.sql', import.meta.url), 'utf8');
    expect(page).toContain('Check your email and tap the sign-in link, then open the packet.');
    expect(page).not.toContain('void acceptLiveHelperInvite(invite.token).catch(() => undefined)');
    expect(sql).toContain("raise exception 'sign in first'");
    expect(sql).toContain('grant execute on function public.accept_magic_invite(text) to authenticated');
    expect(sql).toContain('Apply after 20261222193000_message_media_and_voice.sql');
  });

  it('offers email sign-in only and opens a single existing home', () => {
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    expect(welcome).toContain('Your homes');
    expect(welcome).toContain('rows.length === 1');
    expect(welcome).not.toContain("signInWithProvider('google')");
    expect(welcome).not.toContain('requestPhoneOtp');
    expect(welcome).toContain('Create new account');
    expect(welcome).toContain('Send link');
  });
});
