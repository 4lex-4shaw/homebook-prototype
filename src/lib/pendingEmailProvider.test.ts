import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeHomeState } from './homeStateGuard';
import { recordsFromState } from './household';
import { emptyHomeState } from '../data/load';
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

describe('pending email provider marker', () => {
  it('marks the record on link and clears it when the provider joins', () => {
    expect(MIGRATION).toContain("'pendingEmailVerification', true");
    expect(MIGRATION).toContain("v_payload - 'pendingEmailVerification'");
    expect(MIGRATION).toContain("return 'pending_email'");
    expect(MIGRATION).toContain("in ('active', 'invited', 'pending_email')");
    expect(MIGRATION).toContain('create or replace function household.provider_directory_payload');
    expect(MIGRATION).toContain('create or replace function household.provider_access_status');
  });

  it('shows the waiting label only for that marker and keeps departed providers hidden', () => {
    expect(PEOPLE).toContain("if (status === 'left' || status === 'no_access') return false;");
    expect(PEOPLE).toContain('providerWaitingForEmail(status, provider.pendingEmailVerification)');
    expect(PEOPLE).toContain("providerAccessLabel('pending_email')");
    expect(PEOPLE).toContain('const archived = Boolean(!waitingEmail && (isDepartedProvider(provider)');
    expect(PEOPLE).not.toContain("serverStatus === 'no_access' && !past");
    expect(HOME).toContain('providerWaitingForEmail(access.statusFor(provider.id), provider.pendingEmailVerification)');
    expect(HOME).toContain("providerAccessLabel('pending_email')");
  });

  it('keeps the server marker through cache normalize and the next push', () => {
    const state = normalizeHomeState({
      ...emptyHomeState(),
      providers: [provider({ pendingEmailVerification: true })],
    });
    expect(state.providers[0]?.pendingEmailVerification).toBe(true);
    const pushed = recordsFromState(state, [], '2026-12-30T22:00:00.000Z');
    expect(pushed.records[0]?.payload).toMatchObject({ pendingEmailVerification: true });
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
