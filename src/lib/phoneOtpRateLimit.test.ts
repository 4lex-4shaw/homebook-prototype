import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(new URL('../../supabase/migrations/20261231170000_phone_otp_rate_limit.sql', import.meta.url), 'utf8');

describe('phone OTP lookup rate limits', () => {
  it('limits status and channel writes and deletes expired rows on every write', () => {
    expect(sql).toContain("phone_rpc_allow('status:' || v_digits, 10, interval '1 minute')");
    expect(sql).toContain("phone_rpc_allow('channel:' || v_digits, 5, interval '10 minutes')");
    expect(sql).toContain('delete from household.otp_channel_hints');
    expect(sql).toContain("interval '2 minutes'");
    expect(sql).toContain("'limited', true");
    expect(sql).not.toContain('user_id');
    expect(sql).not.toContain('email');
  });
});
