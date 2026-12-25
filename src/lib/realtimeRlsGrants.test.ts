import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(new URL('../../supabase/migrations/20261225230000_realtime_rls_helper_grants.sql', import.meta.url), 'utf8');

describe('realtime RLS helper grants', () => {
  it('lets authenticated Realtime evaluate home admin policies without opening anon execute', () => {
    expect(sql).toContain('grant execute on function household.caller_is_home_admin(uuid) to authenticated');
    expect(sql).toContain('grant execute on function household.caller_sp_id(uuid) to authenticated');
    expect(sql).toContain('grant execute on function household.caller_is_home_member(uuid) to authenticated');
    expect(sql).toContain('grant execute on function household.can_read_home_message(uuid, text) to authenticated');
    expect(sql).toContain('revoke execute on function household.caller_is_home_admin(uuid) from public, anon');
    expect(sql).not.toContain('to anon');
    expect(sql).toContain('Do not apply this from the coding agent against production');
  });
});
