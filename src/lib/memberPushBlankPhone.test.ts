import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('member_push blank phone migration', () => {
  const sql = readFileSync(
    new URL('../../supabase/migrations/20261222190000_member_push_coalesce_fix.sql', import.meta.url),
    'utf8',
  );
  const broken = readFileSync(
    new URL('../../supabase/migrations/20261222160000_member_push_blank_phone.sql', import.meta.url),
    'utf8',
  );
  const homeSync = readFileSync(new URL('./homeSync.tsx', import.meta.url), 'utf8');
  const sharedPhoto = readFileSync(new URL('./sharedPhoto.ts', import.meta.url), 'utf8');

  it('treats a blank co-owner phone as unchanged and keeps the existing security checks', () => {
    expect(sql).toContain('function public.member_push');
    expect(sql).toContain("set search_path = ''");
    expect(sql).toContain('v_uid uuid := auth.uid()');
    expect(sql).toContain("raise exception 'sign in first'");
    expect(sql).toContain("role = 'co_owner'");
    expect(sql).toContain("raise exception 'not allowed'");
    expect(broken).toContain('pg_catalog.coalesce');
    expect(sql).toContain("btrim(coalesce(p_profile->>'phone', ''))");
    expect(sql).not.toMatch(/pg_catalog\.coalesce\s*\(/);
    expect(sql).toContain('phone = coalesce(v_phone, phone)');
    expect(sql).not.toContain("phone = coalesce(p_profile->>'phone', phone)");
    expect(sql).toContain('revoke all on function public.member_push(uuid, jsonb, jsonb) from public, anon');
    expect(sql).toContain('grant execute on function public.member_push(uuid, jsonb, jsonb) to authenticated');
    expect(sql).toContain('Apply after merge');
  });

  it('builds co-owner photo and sync profiles without a blank phone field', () => {
    expect(homeSync).toContain('profileForPush({');
    expect(homeSync).toContain('await memberPush(meta.homeId, built.records, profileForPush({');
    expect(sharedPhoto).toContain('await memberPush(meta.homeId, built.records, profileForPush({');
    expect(sharedPhoto).toContain('await homePush(meta.key, chunk, profileForPush({');
  });
});
