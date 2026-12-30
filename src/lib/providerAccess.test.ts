import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { providerAccessLabel, providerHasHomeAccess, providerNeedsReinvite, providerWaitingForEmail } from './providerAccess';

const MIGRATION = readFileSync(new URL('../../supabase/migrations/20261230170000_provider_leave_and_access.sql', import.meta.url), 'utf8');

describe('provider access labels', () => {
  it('names the four server states', () => {
    expect(providerAccessLabel('active')).toBe('Active');
    expect(providerAccessLabel('invited')).toBe('Invited');
    expect(providerAccessLabel('left')).toBe('Left');
    expect(providerAccessLabel('no_access')).toBe('No access');
    expect(providerAccessLabel('pending_email')).toBe('Pending · waiting for email');
  });

  it('treats only the email-wait marker as pending, and leaves departed providers needing a reinvite', () => {
    expect(providerWaitingForEmail('pending_email')).toBe(true);
    expect(providerWaitingForEmail('no_access', true)).toBe(true);
    expect(providerWaitingForEmail('no_access')).toBe(false);
    expect(providerWaitingForEmail('left', false)).toBe(false);
    expect(providerNeedsReinvite('pending_email')).toBe(false);
    expect(providerHasHomeAccess('pending_email')).toBe(false);
  });

  it('lets only an active provider be booked', () => {
    expect(providerHasHomeAccess('active')).toBe(true);
    expect(providerHasHomeAccess('invited')).toBe(false);
    expect(providerHasHomeAccess('left')).toBe(false);
    expect(providerHasHomeAccess('no_access')).toBe(false);
    expect(providerNeedsReinvite('left')).toBe(true);
    expect(providerNeedsReinvite('no_access')).toBe(true);
    expect(providerNeedsReinvite('active')).toBe(false);
  });
});

describe('provider leave and access migration', () => {
  it('does not redefine the Tasks note and removal functions', () => {
    expect(MIGRATION).not.toContain('create or replace function household.note_group_for_payload');
    expect(MIGRATION).not.toContain('create or replace function household.kind_allowed_for_note_group');
    expect(MIGRATION).not.toContain('create or replace function household.note_visible_to_provider');
    expect(MIGRATION).not.toContain('create or replace function household.drop_provider_home_access');
  });

  it('locks the home before the magic invite row', () => {
    const accept = MIGRATION.slice(MIGRATION.indexOf('create or replace function public.accept_magic_invite'));
    const lockAt = accept.indexOf('lock_home_for_event_decision');
    const inviteLockAt = accept.indexOf('for update');
    expect(lockAt).toBeGreaterThan(-1);
    expect(inviteLockAt).toBeGreaterThan(lockAt);
  });

  it('skips a refused booking and reports the record id', () => {
    expect(MIGRATION).toContain("'refused', v_refused");
    expect(MIGRATION).toContain("sqlerrm is distinct from 'provider does not have access'");
    expect(MIGRATION).toContain("occurrenceExceptions");
  });
});
