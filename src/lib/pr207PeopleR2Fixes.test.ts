import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('PR 207 round 2 people fixes', () => {
  it('labels the password sign-in screen as signing in', () => {
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    const signIn = readFileSync(new URL('../components/AccountSignIn.tsx', import.meta.url), 'utf8');
    expect(welcome).toContain('AccountSignIn');
    expect(welcome).toContain('Create your account');
    expect(signIn).toContain('Sign in');
    expect(signIn).toContain('Use the email and password for this account.');
    expect(signIn).toContain('welcome-password-signin');
    expect(signIn).toContain('Use a password');
  });

  it('does not offer Confirm on a dead visit confirmation link', () => {
    const page = readFileSync(new URL('../pages/confirmYes.tsx', import.meta.url), 'utf8');
    expect(page).toContain("preview?.status === 'pending' && !dead");
    expect(page).toContain("row.status !== 'no'");
    expect(page).toContain('This visit was changed or removed');
    expect(page).not.toContain('{!confirmed && summary ? (');
  });

  it('keeps the live provider_pull rate strip until the unapplied rate migrations', () => {
    const live = readFileSync(new URL('../../supabase/migrations/20261222191000_provider_privacy_and_leave_home.sql', import.meta.url), 'utf8');
    const rate = readFileSync(new URL('../../supabase/migrations/20261223182000_provider_rate_accepted_visit.sql', import.meta.url), 'utf8');
    const payout = readFileSync(new URL('../../supabase/migrations/20261223183000_provider_own_payout_pull.sql', import.meta.url), 'utf8');
    expect(live).toContain("r.payload - 'notes' - 'rate' - 'venmo' - 'zelle' - 'bio'");
    expect(rate).toContain("when r.kind = 'provider' then r.payload - 'notes'");
    expect(payout).toContain("when r.kind = 'provider' then r.payload - 'notes'");
    expect(rate).toContain('Do not run this from the coding agent against production');
    expect(payout).toContain('Do not run this from the coding agent against production');
  });
});
