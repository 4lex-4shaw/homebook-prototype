import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BOOKED_IN_APP_LABEL,
  busySlotProblem,
  consolidateProviderSchedule,
  draftFromProviderAccount,
  normalizeEmailKey,
  normalizePhoneKey,
  providerKeysMatch,
  publicBusySlot,
  shareCodeFromScan,
  slotTakenByBusy,
  visitsWithBusySlots,
} from './providerIdentity';
import { overlapProblem } from './schedule';
import { rememberProviderBusySlots, cachedBusySlotProblem, clearProviderBusySlots } from './providerBusy';

describe('cross-home provider identity', () => {
  it('normalizes phone and email keys so the same provider matches across homes', () => {
    expect(normalizePhoneKey('+1 (917) 555-0148')).toBe('9175550148');
    expect(normalizePhoneKey('917-555-0148')).toBe('9175550148');
    expect(normalizeEmailKey(' Gail@Example.COM ')).toBe('gail@example.com');
    expect(providerKeysMatch(
      { phone: '9175550148', email: '' },
      { phone: '+1 917-555-0148', email: 'other@example.com' },
    )).toBe(true);
    expect(providerKeysMatch(
      { phone: '', email: 'Gail@Example.com' },
      { phone: '2125550100', email: 'gail@example.com' },
    )).toBe(true);
    expect(providerKeysMatch(
      { phone: '9175550148', email: 'gail@example.com' },
      { phone: '2125550100', email: 'other@example.com' },
    )).toBe(false);
  });

  it('reads a provider share code from a QR payload or link', () => {
    expect(shareCodeFromScan('homebook-provider:abc123def456')).toBe('abc123def456');
    expect(shareCodeFromScan('https://example.test/homebook-prototype/#/provider-card/abc123def456')).toBe('abc123def456');
    expect(shareCodeFromScan('ABC123DEF456')).toBe('abc123def456');
  });

  it('autofills Add Provider fields from an existing provider account', () => {
    const draft = draftFromProviderAccount({
      shareCode: 'abc123def456',
      phone: '9175550148',
      email: 'gail@example.com',
      profile: {
        name: 'Gail Rivera',
        kinds: ['cleaner', 'dog_walker'],
        trade: 'cleaner',
        bio: 'Chelsea and Fulton homes.',
        rate: 48,
        durationMin: 90,
        phone: '9175550148',
        email: 'gail@example.com',
        slotTemplates: [{ days: [1, 3, 5], start: '10:00', end: '13:00' }],
      },
    });
    expect(draft.name).toBe('Gail Rivera');
    expect(draft.trades).toEqual(['cleaner', 'dog_walker']);
    expect(draft.phone).toBe('9175550148');
    expect(draft.email).toBe('gail@example.com');
    expect(draft.rate).toBeUndefined();
    expect(draft.durationMin).toBe(90);
    expect(draft.bio).toBe('Chelsea and Fulton homes.');
    expect(draft.slotTemplates).toEqual([{ days: [1, 3, 5], start: '10:00', end: '13:00' }]);
    expect(draft.notes).toBe('');
  });

  it('consolidates visits and appointments from every home onto one provider schedule', () => {
    const jobs = consolidateProviderSchedule([
      {
        homeId: 'home-fulton',
        homeName: '130 Fulton St',
        homeAddress: '130 Fulton St',
        spId: 'sp-gail-fulton',
        visits: [{ id: 'v1', spId: 'sp-gail-fulton', start: '2026-12-26T14:00:00.000Z', end: '2026-12-26T15:00:00.000Z', status: 'scheduled', title: 'Clean' }],
        appointments: [],
      },
      {
        homeId: 'home-chelsea',
        homeName: 'Chelsea Apt 4B',
        homeAddress: 'Chelsea Apt 4B',
        spId: 'sp-gail-chelsea',
        visits: [{ id: 'v2', spId: 'sp-gail-chelsea', start: '2026-12-26T16:00:00.000Z', end: '2026-12-26T17:00:00.000Z', status: 'scheduled', title: 'Walk' }],
        appointments: [{ id: 'a1', providerId: 'sp-gail-chelsea', date: '2026-12-27', startTime: '09:00', endTime: '10:00', title: 'Keys' }],
      },
    ], 'home-chelsea');
    expect(jobs.map((job) => job.homeName)).toEqual(['130 Fulton St', 'Chelsea Apt 4B', 'Chelsea Apt 4B']);
    expect(jobs[0]?.currentHome).toBe(false);
    expect(jobs[1]?.currentHome).toBe(true);
    expect(jobs[2]?.source).toBe('appointment');
  });

  it('excludes booking slots that overlap another home’s in-app booking', () => {
    const slots = [{ start: '2026-12-28T15:00:00.000Z', end: '2026-12-28T16:00:00.000Z', label: BOOKED_IN_APP_LABEL }];
    expect(slotTakenByBusy(slots, '2026-12-28T15:30:00.000Z', '2026-12-28T16:30:00.000Z')).toBe(true);
    expect(busySlotProblem(slots, '2026-12-28T16:00:00.000Z', '2026-12-28T17:00:00.000Z')).toBeNull();
    const visits = visitsWithBusySlots([], slots, 'sp-gail');
    expect(overlapProblem(visits, '2026-12-28T15:00:00.000Z', '2026-12-28T16:00:00.000Z')).toMatch(/overlaps/);
    rememberProviderBusySlots('sp-gail', slots);
    expect(cachedBusySlotProblem('sp-gail', '2026-12-28T15:15:00.000Z', '2026-12-28T15:45:00.000Z')).toMatch(/in-app booking/);
    clearProviderBusySlots();
  });

  it('shows other in-app bookings to an owner without private household fields', () => {
    const visible = publicBusySlot({
      start: '2026-12-28T15:00:00.000Z',
      end: '2026-12-28T16:00:00.000Z',
      label: 'Booked in-app',
    });
    expect(visible).toEqual({
      start: '2026-12-28T15:00:00.000Z',
      end: '2026-12-28T16:00:00.000Z',
      label: BOOKED_IN_APP_LABEL,
    });
    expect(JSON.stringify(visible)).not.toMatch(/door|wifi|note|address/i);
  });

  it('ships an idempotent cross-home provider identity migration', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261225180000_cross_home_provider_identity.sql', import.meta.url), 'utf8');
    expect(sql).toContain('create table if not exists household.provider_accounts');
    expect(sql).toContain('provider_accounts_phone_digits_idx');
    expect(sql).toContain('provider_accounts_email_idx');
    expect(sql).toContain('lookup_provider_account');
    expect(sql).toContain('link_provider_account');
    expect(sql).toContain('provider_schedule_across_homes');
    expect(sql).toContain('provider_busy_slots');
    expect(sql).toContain('Booked in-app');
    expect(sql).toContain('ensure_account_from_membership');
    expect(sql).not.toContain('p_profile->>\'notes\'');
    expect(sql).toContain('Do not run this from the coding');
  });
});
