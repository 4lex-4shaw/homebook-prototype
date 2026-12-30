import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const url = process.env.HOMEBOOK_LOCAL_SUPABASE_URL || 'http://127.0.0.1:54321';
const anon = process.env.HOMEBOOK_LOCAL_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const service = process.env.HOMEBOOK_LOCAL_SUPABASE_SERVICE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

function sql(query: string): string {
  const raw = execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_homebook-prototype', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-t', '-A', '-c', query],
    { encoding: 'utf8' },
  );
  const out = raw.trim();
  const uuid = out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (uuid && /returning id/i.test(query)) return uuid[0];
  return out.split('\n').map((line) => line.trim()).filter((line) => line && !/^INSERT /i.test(line)).at(-1) ?? '';
}

async function signUp(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const created = await client.auth.signUp({ email, password });
  if (created.error) {
    const signed = await client.auth.signInWithPassword({ email, password });
    if (signed.error) throw signed.error;
  }
  return client;
}

describe('local event request booking', () => {
  it('creates one request for an owner booking without a client kind, answers YES/NO, and stays idempotent', async () => {
    if (!anon || !service) throw new Error('Local Supabase keys are missing.');
    const stamp = Date.now().toString(36);
    const owner = await signUp(`owner-${stamp}@example.test`, 'Password123!');
    const provider = await signUp(`provider-${stamp}@example.test`, 'Password123!');
    const ownerId = (await owner.auth.getUser()).data.user?.id;
    const providerId = (await provider.auth.getUser()).data.user?.id;
    if (!ownerId || !providerId) throw new Error('Local users were not created.');

    const homeId = sql(`
      insert into household.homes (id, key_hash, name, address, phone)
      values (gen_random_uuid(), 'local-test-${stamp}', 'Test Home ${stamp}', '${stamp} Test Street, New York, NY 10038', '2125550100')
      returning id
    `);
    sql(`
      insert into household.memberships (home_id, user_id, role, is_owner)
      values ('${homeId}', '${ownerId}', 'customer', true);
      insert into household.records (home_id, kind, record_id, payload, updated_at)
      values
        ('${homeId}', 'provider', 'sp-clean', '{"id":"sp-clean","name":"Riley Chen","kind":"cleaner","phone":"2125550199","email":"riley@example.test","rate":40}'::jsonb, now()),
        ('${homeId}', 'note', 'owner-profile', '{"id":"owner-profile","recordType":"owner_profile","name":"Alex Owner","title":"Alex Owner"}'::jsonb, now());
      insert into household.provider_memberships (home_id, user_id, sp_id)
      values ('${homeId}', '${providerId}', 'sp-clean');
    `);

    const start = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    start.setUTCMinutes(0, 0, 0);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    const visitId = `visit-${stamp}`;
    const named = await owner.rpc('save_my_person_name', { p_home_id: homeId, p_name: 'Alex Owner' });
    expect(named.error).toBeNull();

    const pushed = await owner.rpc('member_push', {
      p_home_id: homeId,
      p_records: [{
        kind: 'visit',
        id: visitId,
        payload: {
          id: visitId,
          spId: 'sp-clean',
          start: start.toISOString(),
          end: end.toISOString(),
          status: 'awaiting',
          timezone: 'America/Denver',
        },
        updated_at: new Date(Date.now() + 1000).toISOString(),
        deleted_at: null,
      }],
      p_profile: null,
    });
    expect(pushed.error).toBeNull();

    const requestCount = sql(`select count(*) from household.event_requests where home_id = '${homeId}' and visit_id = '${visitId}'`);
    expect(requestCount).toBe('1');
    const body = sql(`select body from household.home_messages where home_id = '${homeId}' and id = 'er-${visitId}'`);
    expect(body).toContain('Riley, Alex Owner has requested a one-time appointment for');
    expect(body).toContain('Please reply YES to confirm, or NO to reject.');
    expect(body).not.toContain('9 AM');
    const zone = sql(`select payload->>'timezone' from household.records where home_id = '${homeId}' and record_id = '${visitId}'`);
    expect(zone).toBe('America/New_York');

    const first = await provider.rpc('respond_event_request', {
      p_home_id: homeId,
      p_visit_id: visitId,
      p_action: 'confirm',
      p_as_provider: true,
    });
    const second = await provider.rpc('respond_event_request', {
      p_home_id: homeId,
      p_visit_id: visitId,
      p_action: 'reject',
      p_as_provider: true,
    });
    expect(first.error).toBeNull();
    expect(second.error).toBeNull();
    expect((first.data as { status: string }).status).toBe('confirmed');
    expect((second.data as { alreadyDecided: boolean }).alreadyDecided).toBe(true);
    const decisions = sql(`select count(*) from household.home_messages where home_id = '${homeId}' and id like 'ed-%'`);
    expect(decisions).toBe('1');

    const requested = await owner.rpc('request_provider_time', {
      p_home_id: homeId,
      p_sp_id: 'sp-clean',
      p_start: new Date(start.getTime() + 2 * 60 * 60 * 1000).toISOString(),
      p_end: new Date(end.getTime() + 2 * 60 * 60 * 1000).toISOString(),
      p_note: 'Could we book this time?',
      p_visit_id: `visit-req-${stamp}`,
    });
    expect(requested.error).toBeNull();
    const requestVisit = (requested.data as { visitId: string }).visitId;
    expect(sql(`select count(*) from household.event_requests where home_id = '${homeId}' and visit_id = '${requestVisit}'`)).toBe('1');

    sql(`
      insert into household.home_messages (home_id, id, thread_id, sp_id, author_role, author_user_id, body)
      values ('${homeId}', 'msg-no-${stamp}', 'thread-sp-clean', 'sp-clean', 'provider', '${providerId}', ' No. ')
    `);
    expect(sql(`select status from household.event_requests where home_id = '${homeId}' and visit_id = '${requestVisit}'`)).toBe('rejected');
  }, 60_000);

  it('leaves an existing visit unchanged and copies the provider rate and client id', async () => {
    const stamp = Date.now().toString(36);
    const owner = await signUp(`owner-dup-${stamp}@example.test`, 'Password123!');
    const provider = await signUp(`provider-dup-${stamp}@example.test`, 'Password123!');
    const ownerId = (await owner.auth.getUser()).data.user?.id;
    const providerId = (await provider.auth.getUser()).data.user?.id;
    if (!ownerId || !providerId) throw new Error('Local users were not created.');
    const homeId = sql(`
      insert into household.homes (id, key_hash, name, address, phone)
      values (gen_random_uuid(), 'local-dup-${stamp}', 'Dup Home ${stamp}', '${stamp} Dup Street, New York, NY 10038', '2125550100')
      returning id
    `);
    const visitId = `visit-dup-${stamp}`;
    const start = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString();
    const end = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000 + 60 * 60 * 1000).toISOString();
    sql(`
      insert into household.memberships (home_id, user_id, role, is_owner)
      values ('${homeId}', '${ownerId}', 'customer', true);
      insert into household.records (home_id, kind, record_id, payload, updated_at)
      values
        ('${homeId}', 'provider', 'sp-clean', '{"id":"sp-clean","name":"Riley Chen","kind":"cleaner","phone":"2125550199","email":"riley@example.test","rate":55,"clientId":"self"}'::jsonb, now()),
        ('${homeId}', 'note', 'owner-profile', '{"id":"owner-profile","recordType":"owner_profile","name":"Alex Owner"}'::jsonb, now()),
        ('${homeId}', 'visit', '${visitId}', '{"id":"${visitId}","spId":"sp-clean","clientId":"self","start":"${start}","end":"${end}","status":"scheduled","amount":55,"confirmStatus":"yes"}'::jsonb, now());
      insert into household.provider_memberships (home_id, user_id, sp_id)
      values ('${homeId}', '${providerId}', 'sp-clean');
    `);
    await owner.rpc('save_my_person_name', { p_home_id: homeId, p_name: 'Alex Owner' });

    const duplicate = await owner.rpc('request_provider_time', {
      p_home_id: homeId,
      p_sp_id: 'sp-clean',
      p_start: start,
      p_end: end,
      p_note: 'Should not overwrite',
      p_visit_id: visitId,
    });
    expect(duplicate.error).toBeNull();
    expect((duplicate.data as { unchanged?: boolean }).unchanged).toBe(true);
    expect(sql(`select payload->>'status' from household.records where home_id = '${homeId}' and record_id = '${visitId}'`)).toBe('scheduled');
    expect(sql(`select payload->>'confirmStatus' from household.records where home_id = '${homeId}' and record_id = '${visitId}'`)).toBe('yes');
    expect(sql(`select deleted_at is null from household.records where home_id = '${homeId}' and record_id = '${visitId}'`)).toBe('t');

    sql(`update household.records set deleted_at = now() where home_id = '${homeId}' and record_id = '${visitId}'`);
    const revived = await owner.rpc('request_provider_time', {
      p_home_id: homeId,
      p_sp_id: 'sp-clean',
      p_start: start,
      p_end: end,
      p_note: 'Should not revive',
      p_visit_id: visitId,
    });
    expect(revived.error?.message).toMatch(/visit was deleted/);
    expect(sql(`select deleted_at is not null from household.records where home_id = '${homeId}' and record_id = '${visitId}'`)).toBe('t');

    const freshId = `visit-fresh-${stamp}`;
    const created = await owner.rpc('request_provider_time', {
      p_home_id: homeId,
      p_sp_id: 'sp-clean',
      p_start: start,
      p_end: end,
      p_note: 'New request',
      p_visit_id: freshId,
    });
    expect(created.error).toBeNull();
    expect(sql(`select payload->>'amount' from household.records where home_id = '${homeId}' and record_id = '${freshId}'`)).toBe('55');
    expect(sql(`select payload->>'clientId' from household.records where home_id = '${homeId}' and record_id = '${freshId}'`)).toBe('self');

    const refused = await owner.rpc('post_home_message', {
      p_key: '',
      p_id: `er-${freshId}`,
      p_thread_id: 'thread-sp-clean',
      p_sp_id: 'sp-clean',
      p_role: 'customer',
      p_body: 'Riley, Alex Owner has requested a one-time appointment. Please reply YES to confirm, or NO to reject.',
      p_home_id: homeId,
    });
    expect(refused.error?.message).toMatch(/invalid record id/);
  }, 60_000);

  it('sets confirmStatus no only when the provider declines', async () => {
    const stamp = Date.now().toString(36);
    const owner = await signUp(`owner-revoke-${stamp}@example.test`, 'Password123!');
    const provider = await signUp(`provider-revoke-${stamp}@example.test`, 'Password123!');
    const ownerId = (await owner.auth.getUser()).data.user?.id;
    const providerId = (await provider.auth.getUser()).data.user?.id;
    if (!ownerId || !providerId) throw new Error('Local users were not created.');
    const homeId = sql(`
      insert into household.homes (id, key_hash, name, address, phone)
      values (gen_random_uuid(), 'local-revoke-${stamp}', 'Revoke Home ${stamp}', '${stamp} Revoke Street, New York, NY 10038', '2125550100')
      returning id
    `);
    const ownerVisit = `visit-owner-${stamp}`;
    const providerVisit = `visit-prov-${stamp}`;
    const start = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    const end = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000 + 60 * 60 * 1000).toISOString();
    sql(`
      insert into household.memberships (home_id, user_id, role, is_owner)
      values ('${homeId}', '${ownerId}', 'customer', true);
      insert into household.records (home_id, kind, record_id, payload, updated_at)
      values
        ('${homeId}', 'provider', 'sp-clean', '{"id":"sp-clean","name":"Riley Chen","kind":"cleaner","phone":"2125550199","email":"riley@example.test","rate":40}'::jsonb, now()),
        ('${homeId}', 'note', 'owner-profile', '{"id":"owner-profile","recordType":"owner_profile","name":"Alex Owner"}'::jsonb, now()),
        ('${homeId}', 'visit', '${ownerVisit}', '{"id":"${ownerVisit}","spId":"sp-clean","start":"${start}","end":"${end}","status":"awaiting","confirmStatus":"awaiting"}'::jsonb, now()),
        ('${homeId}', 'visit', '${providerVisit}', '{"id":"${providerVisit}","spId":"sp-clean","start":"${start}","end":"${end}","status":"awaiting","confirmStatus":"awaiting"}'::jsonb, now());
      insert into household.provider_memberships (home_id, user_id, sp_id)
      values ('${homeId}', '${providerId}', 'sp-clean');
      insert into household.confirmations (home_id, visit_id, token_hash, summary, status)
      values
        ('${homeId}', '${ownerVisit}', 'owner-token-${stamp}', 'Owner cancel', 'pending'),
        ('${homeId}', '${providerVisit}', 'provider-token-${stamp}', 'Provider decline', 'pending');
    `);

    const ownerRevoke = await owner.rpc('confirmation_revoke', {
      p_key: '',
      p_visit_id: ownerVisit,
      p_home_id: homeId,
    });
    expect(ownerRevoke.error).toBeNull();
    expect(sql(`select payload->>'confirmStatus' from household.records where home_id = '${homeId}' and record_id = '${ownerVisit}'`)).toBe('awaiting');
    expect(sql(`select status from household.confirmations where home_id = '${homeId}' and visit_id = '${ownerVisit}'`)).toBe('canceled');

    const providerRevoke = await provider.rpc('confirmation_revoke', {
      p_key: '',
      p_visit_id: providerVisit,
      p_home_id: homeId,
    });
    expect(providerRevoke.error).toBeNull();
    expect(sql(`select payload->>'confirmStatus' from household.records where home_id = '${homeId}' and record_id = '${providerVisit}'`)).toBe('no');

    const lockOrder = sql(`
      select (
        position('lock_home_for_event_decision' in def) > 0
        and position('lock_home_for_event_decision' in def) < position('from household.records' in def)
        and position('from household.records' in def) < position('from household.event_requests' in def)
        and position('from household.event_requests' in def) < position('from household.confirmations' in def)
      )
      from (select pg_get_functiondef('public.confirmation_revoke(text,text,uuid)'::regprocedure) as def) s
    `);
    expect(lockOrder).toBe('t');
  }, 60_000);
});
