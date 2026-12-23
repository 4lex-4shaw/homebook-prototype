import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyProviderView, ownProviderView } from './household';
import { emptyHomeState } from '../data/load';
import type { Provider } from './types';
import { MAGIC_LINK_COPY } from './inviteSignIn';

const helper = {
  id: 'sp-pat',
  name: 'Pat',
  kind: 'cleaner',
  venmo: 'hb207pat',
  zelle: 'pat@example.com',
  rate: 41,
  bio: 'Evenings',
  phone: '9175550101',
} as Provider;

describe('PR 207 auth and provider profile fixes', () => {
  it('tells the user to open the emailed sign-in link and keeps the optional code path available', () => {
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    expect(welcome).toContain('Open the sign-in link in that email');
    expect(welcome).toContain('Resend sign-in link');
    expect(welcome).toContain('data-testid="show-email-code"');
    expect(welcome).not.toContain('data-testid="show-email-code" hidden');
    expect(welcome).not.toContain("if (step === 'code' && kind === 'email' && !showCode) return;");
    expect(welcome).toContain('MAGIC_LINK_COPY');
    expect(MAGIC_LINK_COPY).toBe('Check your email and tap the sign-in link. If it is not in your inbox, check Spam or Junk.');
    expect(welcome).toContain('Waiting for a home invite');
    expect(welcome).toContain('signupRedirect(role)');
  });

  it('keeps a helper\'s own Venmo and Zelle after a provider pull that omitted those fields', () => {
    const view = applyProviderView(
      { ...emptyHomeState(), persona: 'provider', activeSpId: helper.id, providers: [helper] },
      [{
        kind: 'provider',
        id: helper.id,
        payload: { id: helper.id, name: helper.name, kind: helper.kind, phone: helper.phone },
        updated_at: '2026-12-23T00:00:00.000Z',
        deleted_at: null,
      }],
      helper,
    );
    expect(view.providers[0]?.venmo).toBe('hb207pat');
    expect(view.providers[0]?.zelle).toBe('pat@example.com');
    expect(view.providers[0]?.phone).toBe('9175550101');
    expect(ownProviderView({ ...helper, venmo: '', zelle: '' }, helper).venmo).toBe('hb207pat');
  });

  it('ships a provider_pull migration that returns the caller\'s own payout fields', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261223183000_provider_own_payout_pull.sql', import.meta.url), 'utf8');
    expect(sql).toContain("when r.kind = 'provider' then r.payload - 'notes'");
    expect(sql).not.toContain("r.payload - 'notes' - 'rate' - 'venmo' - 'zelle' - 'bio'");
    expect(sql).toContain('Do not run this from the coding agent against production');
    expect(sql).toContain('Apply after 20261223160000_e2e_sync_confirm_invoice_proposal.sql');
  });
});
