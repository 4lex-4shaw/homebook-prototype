import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { providerAccessLabel, providerHasHomeAccess, providerNeedsReinvite } from './providerAccess';

const MIGRATION = readFileSync(new URL('../../supabase/migrations/20261230170000_provider_leave_and_access.sql', import.meta.url), 'utf8');

describe('provider access labels', () => {
  it('names the four server states', () => {
    expect(providerAccessLabel('active')).toBe('Active');
    expect(providerAccessLabel('invited')).toBe('Invited');
    expect(providerAccessLabel('left')).toBe('Left');
    expect(providerAccessLabel('no_access')).toBe('No access');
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
  it('starts from the live leave_home body and records the leave', () => {
    expect(MIGRATION).toContain('create or replace function public.leave_home(p_home_id uuid)');
    expect(MIGRATION).toContain("perform household.hit_limit('leave-home:' || v_uid::text, 30, interval '1 hour');");
    expect(MIGRATION).toContain('perform household.lock_home_for_event_decision(p_home_id);');
    expect(MIGRATION).toContain("if v_member.role = 'customer' and v_member.is_owner then");
    expect(MIGRATION).toContain("if v_member.role = 'co_owner' then");
    expect(MIGRATION).toContain('perform household.record_provider_leave(p_home_id, v_member.sp_id);');
    expect(MIGRATION).toContain('delete from household.memberships');
    expect(MIGRATION).not.toContain('create or replace function household.note_group_for_payload');
    expect(MIGRATION).not.toContain('create or replace function household.kind_allowed_for_note_group');
    expect(MIGRATION).not.toContain('create or replace function household.note_visible_to_provider');
    expect(MIGRATION).not.toContain('create or replace function household.drop_provider_home_access');
  });

  it('blocks auto sync from restoring a provider who left', () => {
    expect(MIGRATION).toContain('create or replace function household.sync_provider_account_homes(p_user uuid)');
    expect(MIGRATION).toContain('perform household.lock_home_for_event_decision(v_locked);');
    expect(MIGRATION).toContain("if household.provider_access_status(v_home, v_sp) = 'left' then");
    expect(MIGRATION).toContain("and not household.provider_has_membership(v_home, v_sp) then");
    expect(MIGRATION).toContain('create or replace function public.home_provider_access(p_home_id uuid)');
    expect(MIGRATION).toContain('perform household.clear_provider_departure(p_home_id, p_sp_id);');
    expect(MIGRATION).toContain('create or replace function public.home_task_assignees(p_home_id uuid)');
    expect(MIGRATION).toContain("household.provider_access_status(p_home_id, r.record_id) = 'active'");
    expect(MIGRATION).toContain('perform household.lock_home_for_event_decision(p_home_id);');
    expect(MIGRATION).toContain("select r.home_id, r.record_id, now(), 'left'");
    expect(MIGRATION).toContain("return 'no_access';");
  });
});
