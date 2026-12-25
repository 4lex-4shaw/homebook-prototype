import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { mergeHousehold } from './household';
import {
  captureLocalProviderInviteSession,
  createLocalProviderInviteSession,
  draftFromInviteProfile,
  formatInviteCountdown,
  PROVIDER_INVITE_TTL_MS,
  providerInviteUrl,
  readLocalProviderInviteSession,
  remainingInviteMs,
  sessionIsOpen,
} from './providerInviteSession';
import { providerInviteTokenFromScan } from './pendingProviderInvite';
import type { Provider } from './types';

const MIGRATION = readFileSync(new URL('../../supabase/migrations/20261225210000_provider_invite_qr_handshake.sql', import.meta.url), 'utf8');

describe('15-minute provider invite QR handshake', () => {
  it('creates a local session that expires in 15 minutes', () => {
    const now = Date.parse('2026-12-25T18:00:00.000Z');
    const session = createLocalProviderInviteSession({ homeId: 'home-a', homeName: '130 Fulton St', now, token: 'a'.repeat(36) });
    expect(Date.parse(session.expiresAt) - now).toBe(PROVIDER_INVITE_TTL_MS);
    expect(sessionIsOpen(session, now + PROVIDER_INVITE_TTL_MS - 1000)).toBe(true);
    expect(sessionIsOpen(session, now + PROVIDER_INVITE_TTL_MS + 1)).toBe(false);
    expect(formatInviteCountdown(session.expiresAt, now)).toBe('15:00');
    expect(remainingInviteMs(session.expiresAt, now + 60_000)).toBe(PROVIDER_INVITE_TTL_MS - 60_000);
  });

  it('rejects expired and reused tokens and never returns Hourly Rate', () => {
    const now = Date.parse('2026-12-25T18:00:00.000Z');
    const session = createLocalProviderInviteSession({ homeId: 'home-a', homeName: 'Home A', now, token: 'b'.repeat(36) });
    const captured = captureLocalProviderInviteSession(session.token, {
      name: 'Gail Rivera',
      phone: '2125550101',
      email: 'gail@example.com',
      kinds: ['cleaner'],
      rate: 48,
    }, now + 1000);
    expect(captured.profile?.name).toBe('Gail Rivera');
    expect(captured.profile?.rate).toBeUndefined();
    expect(() => captureLocalProviderInviteSession(session.token, { name: 'Other', phone: '2125550101' }, now + 2000)).toThrow(/already used/);

    const expired = createLocalProviderInviteSession({ homeId: 'home-a', homeName: 'Home A', now, token: 'c'.repeat(36) });
    expect(() => captureLocalProviderInviteSession(expired.token, { name: 'Gail', phone: '2125550101', email: 'gail@example.com' }, now + PROVIDER_INVITE_TTL_MS + 5)).toThrow(/expired/);
    const missingEmail = createLocalProviderInviteSession({ homeId: 'home-a', homeName: 'Home A', now, token: 'd'.repeat(36) });
    expect(() => captureLocalProviderInviteSession(missingEmail.token, { name: 'Gail', phone: '2125550101' }, now + 1000)).toThrow(/email address and a valid phone/);
    const missingPhone = createLocalProviderInviteSession({ homeId: 'home-a', homeName: 'Home A', now, token: 'e'.repeat(36) });
    expect(() => captureLocalProviderInviteSession(missingPhone.token, { name: 'Gail', email: 'gail@example.com' }, now + 1000)).toThrow(/email address and a valid phone/);
    expect(readLocalProviderInviteSession(expired.token, now + PROVIDER_INVITE_TTL_MS + 5)?.status).toBe('expired');
  });

  it('prefills Add Provider fields from a scan and leaves Hourly Rate blank', () => {
    const draft = draftFromInviteProfile({
      name: 'Gail Rivera',
      kinds: ['cleaner', 'dog_walker'],
      phone: '9175550148',
      email: 'gail@example.com',
      rate: 48,
      bio: 'Chelsea and Fulton homes.',
    });
    expect(draft.name).toBe('Gail Rivera');
    expect(draft.trades).toEqual(['cleaner', 'dog_walker']);
    expect(draft.phone).toBe('9175550148');
    expect(draft.email).toBe('gail@example.com');
    expect(draft.rate).toBeUndefined();
    expect(draft.bio).toBe('Chelsea and Fulton homes.');
  });

  it('reads the invite token from a QR URL and keeps home rates isolated', () => {
    expect(providerInviteTokenFromScan('https://example.test/homebook-prototype/#/provider-invite/abc123def456abc123def456')).toBe('abc123def456abc123def456');
    expect(providerInviteUrl('abc123', 'https://example.test/app/')).toContain('#/provider-invite/abc123');

    const homeA: Provider = {
      id: 'sp-gail',
      name: 'Gail',
      kind: 'cleaner',
      service: 'Cleaner',
      bio: '',
      rate: 40,
      durationMin: 60,
      venmo: '',
      zelle: '',
      phone: '2125550101',
      email: 'gail@example.com',
      active: true,
      bookable: true,
      color: '#1f4d3c',
      slotTemplates: [],
    };
    const homeB = { ...homeA, rate: 65 };
    const mergedA = mergeHousehold({ ...emptyHomeState(), providers: [homeA] }, [{
      kind: 'provider',
      id: 'sp-gail',
      payload: { ...homeA },
      updated_at: '2026-12-25T18:00:00.000Z',
      deleted_at: null,
    }]);
    const mergedB = mergeHousehold({ ...emptyHomeState(), providers: [homeB] }, [{
      kind: 'provider',
      id: 'sp-gail',
      payload: { ...homeB },
      updated_at: '2026-12-25T18:00:00.000Z',
      deleted_at: null,
    }]);
    expect(mergedA.providers[0]?.rate).toBe(40);
    expect(mergedB.providers[0]?.rate).toBe(65);
  });

  it('ships an idempotent handshake migration with RLS, realtime, and rate isolation', () => {
    expect(MIGRATION).toContain('create table if not exists household.provider_invite_sessions');
    expect(MIGRATION).toContain("now() + interval '15 minutes'");
    expect(MIGRATION).toContain('alter publication supabase_realtime add table household.provider_invite_sessions');
    expect(MIGRATION).toContain('grant select on table household.provider_invite_sessions to authenticated');
    expect(MIGRATION).toContain('replica identity full');
    expect(MIGRATION).toContain('provider_share_profile');
    expect(MIGRATION).toContain("provider_public_profile(coalesce(p_profile, '{}'::jsonb)) - 'rate'");
    expect(MIGRATION).toContain('provider_add_problem');
    expect(MIGRATION).toContain('Add the hourly rate for this home.');
    expect(MIGRATION).toContain("'rate', v_payload->'rate'");
    expect(MIGRATION).toContain('Do not run this from the coding');
  });
});
