import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Provider } from './types';

const homePush = vi.fn(async () => undefined);
const linkProviderAccount = vi.fn();

vi.mock('./householdCache', () => ({
  readMeta: () => ({ homeId: 'home-1', key: 'recovery', name: 'Home', address: '1 St', phone: '', profileUpdatedAt: '', tombstones: [] }),
  readMode: () => 'home',
  writeMeta: vi.fn(),
}));

vi.mock('./householdRemote', () => ({
  homeCreate: vi.fn(),
  homePush: () => homePush(),
  memberPush: vi.fn(),
}));

vi.mock('./providerIdentityRemote', async () => {
  const actual = await vi.importActual<typeof import('./providerIdentityRemote')>('./providerIdentityRemote');
  return {
    ...actual,
    linkProviderAccount: () => linkProviderAccount(),
  };
});

vi.mock('./supabaseClient', () => ({
  supabase: { rpc: vi.fn(), auth: { getSession: vi.fn() } },
}));

import { ensureProviderOnServer } from './homeMessages';

const MIGRATION = readFileSync(new URL('../../supabase/migrations/20261230220000_phone_otp_signin.sql', import.meta.url), 'utf8');
const PEOPLE = readFileSync(new URL('../pages/people.tsx', import.meta.url), 'utf8');
const HOME = readFileSync(new URL('../pages/houseHome.tsx', import.meta.url), 'utf8');
const ACCESS = readFileSync(new URL('./providerAccess.ts', import.meta.url), 'utf8');
const STORE = readFileSync(new URL('./store.tsx', import.meta.url), 'utf8');

function provider(partial: Partial<Provider> = {}): Provider {
  return {
    id: 'sp-pat',
    name: 'Pat',
    kind: 'cleaner',
    service: 'Cleaner',
    bio: '',
    rate: 40,
    durationMin: 60,
    phone: '9175550101',
    venmo: '',
    zelle: '',
    active: true,
    bookable: true,
    color: '#1f4d3c',
    slotTemplates: [],
    email: 'pat@example.com',
    ...partial,
  };
}

describe('pending email provider table', () => {
  it('keeps the wait on the server table and off the provider record', () => {
    expect(MIGRATION).toContain('create table if not exists household.provider_pending_email');
    expect(MIGRATION).toContain('grant select on table household.provider_pending_email to authenticated');
    expect(MIGRATION).toContain('alter publication supabase_realtime add table household.provider_pending_email');
    expect(MIGRATION).toContain("return 'pending_email'");
    expect(MIGRATION).toContain('reconcile_provider_pending_email');
    expect(MIGRATION).toContain('pending.account_user_id = v_account.user_id');
    expect(MIGRATION).not.toContain('pendingEmailVerification');
    expect(STORE).not.toContain('pendingEmailVerification');
    expect(PEOPLE).not.toContain('pendingEmailVerification');
    expect(ACCESS).toContain("table: 'provider_pending_email'");
  });

  it('shows the waiting label only for the server status and keeps departed providers hidden', () => {
    expect(PEOPLE).toContain("if (status === 'left' || status === 'no_access') return false;");
    expect(PEOPLE).toContain('providerWaitingForEmail(status)');
    expect(PEOPLE).toContain("providerAccessLabel('pending_email')");
    expect(PEOPLE).toContain('const archived = Boolean(!waitingEmail && (isDepartedProvider(provider)');
    expect(HOME).toContain('providerWaitingForEmail(access.statusFor(provider.id))');
    expect(HOME).toContain("providerAccessLabel('pending_email')");
  });
});

describe('ensureProviderOnServer link errors', () => {
  beforeEach(() => {
    homePush.mockClear();
    linkProviderAccount.mockReset();
  });

  it('ignores a link failure so the provider save still succeeds', async () => {
    linkProviderAccount.mockRejectedValue(new Error('provider keys conflict'));
    await expect(ensureProviderOnServer(provider())).resolves.toBe('');
    expect(homePush).toHaveBeenCalled();
  });

  it('returns the pending notice only for the email-wait result', async () => {
    linkProviderAccount.mockResolvedValue({ pendingEmail: true });
    await expect(ensureProviderOnServer(provider())).resolves.toBe(
      'Saved. Pat will join this home after they add and verify their email.',
    );
  });
});
