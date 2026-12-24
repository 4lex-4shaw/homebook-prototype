import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('leave_home migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261224210000_leave_home.sql', import.meta.url), 'utf8');

  it('lets a provider or member leave without deleting the home', () => {
    expect(sql).toContain('create or replace function public.leave_home(p_home_id uuid)');
    expect(sql).toContain('security definer');
    expect(sql).toContain("set search_path = ''");
    expect(sql).toContain("v_member.role = 'customer' and v_member.is_owner");
    expect(sql).toContain("v_member.role = 'co_owner'");
    expect(sql).toContain('delete from household.memberships');
    expect(sql).not.toContain('delete from household.homes');
    expect(sql).toContain('revoke all on function public.leave_home(uuid) from public, anon');
    expect(sql).toContain('grant execute on function public.leave_home(uuid) to authenticated');
    expect(sql).toContain('Apply after 20261224190000_restore_co_owner_invite_membership.sql');
    expect(sql).toContain('Do not run this from the coding agent against production');
  });
});
