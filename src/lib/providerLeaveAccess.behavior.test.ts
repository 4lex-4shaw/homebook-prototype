import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { acceptedVisitSnapshot, markAccessRefused, recordsFromState, visitAfterWholeCancel } from './household';
import type { Visit } from './types';

const HOME = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01';
const OWNER = 'f33f554d-80c8-4970-b5b7-955ae48ec56a';
const GAIL = '84c9873f-d242-47c7-b9d5-68e7f66dcccf';
const COOWNER = '44444444-4444-4444-4444-444444444444';

function dbAvailable(): boolean {
  try {
    execFileSync('docker', ['exec', 'hb-pg', 'psql', '-U', 'postgres', '-Atc', 'select 1'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

function sql(script: string): string {
  return execFileSync('docker', ['exec', '-i', 'hb-pg', 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], {
    input: script,
    encoding: 'utf8',
  }).trim();
}

function asOwner(): string {
  return `
select set_config('request.jwt.claim.sub', '${OWNER}', true);
select set_config('request.jwt.claims', '{"sub":"${OWNER}","email":"owner.browser@example.com","role":"authenticated"}', true);
`;
}

function asGail(): string {
  return `
select set_config('request.jwt.claim.sub', '${GAIL}', true);
select set_config('request.jwt.claims', '{"sub":"${GAIL}","email":"gail.browser@example.com","role":"authenticated"}', true);
`;
}

function asCoOwner(): string {
  return `
select set_config('request.jwt.claim.sub', '${COOWNER}', true);
select set_config('request.jwt.claims', '{"sub":"${COOWNER}","email":"coowner-qa@example.com","role":"authenticated"}', true);
`;
}

function restoreGailMembership(): string {
  return `
delete from household.provider_access_revocations where home_id = '${HOME}' and sp_id = 'sp-gail';
update household.records
set payload = (payload - 'leftAt' - 'removedAt') || jsonb_build_object(
  'email', 'gail.browser@example.com',
  'phone', '2125550101',
  'accountUserId', '${GAIL}',
  'active', true
)
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
insert into household.memberships (home_id, user_id, role, is_owner, sp_id)
values ('${HOME}', '${GAIL}', 'provider', false, 'sp-gail')
on conflict (home_id, user_id) do update
  set role = 'provider', is_owner = false, sp_id = 'sp-gail';
`;
}

const ready = dbAvailable();

describe.skipIf(!ready)('provider leave access behavior', () => {
  it('closes leftover invites on leave and refuses a magic link created before departure', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
insert into household.invites (home_id, email, sp_id, created_at)
values ('${HOME}', 'gail.browser@example.com', 'sp-gail', now() - interval '2 days')
on conflict (home_id, email) do update set sp_id = excluded.sp_id, created_at = excluded.created_at;
insert into household.magic_invites (home_id, token_hash, helper_name, role_label, language, contact, sp_id, created_by, created_at, expires_at)
values ('${HOME}', household.token_hash('old-leave-token-01'), 'Gail', 'cleaner', 'en', '2125550101', 'sp-gail', '${OWNER}', now() - interval '2 days', now() + interval '7 days');
${asGail()}
select public.leave_home('${HOME}');
select case when exists (
  select 1 from household.invites where home_id = '${HOME}' and sp_id = 'sp-gail'
) then 'email-open' else 'email-closed' end;
select case when exists (
  select 1 from household.magic_invites
  where home_id = '${HOME}' and sp_id = 'sp-gail' and revoked_at is null and accepted_at is null
) then 'magic-open' else 'magic-closed' end;
select household.provider_access_status('${HOME}', 'sp-gail');
do $$
begin
  perform public.accept_magic_invite('old-leave-token-01', 'gail.browser@example.com', '2125550101');
  raise exception 'old invite was accepted';
exception
  when others then
    if sqlerrm = 'old invite was accepted' then
      raise;
    end if;
end $$;
select case when household.provider_has_membership('${HOME}', 'sp-gail') then 'restored' else 'still-out' end;
rollback;
`);
    expect(out).toContain('email-closed');
    expect(out).toContain('magic-closed');
    expect(out).toContain('left');
    expect(out).toContain('still-out');
    expect(out).not.toContain('old invite was accepted');
  });

  it('does not treat a pre-departure invite as Invited, and a new owner invite can re-admit', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asGail()}
select public.leave_home('${HOME}');
insert into household.magic_invites (home_id, token_hash, helper_name, role_label, language, contact, sp_id, created_by, created_at, expires_at, accepted_at, accepted_by)
values ('${HOME}', household.token_hash('accepted-before-leave'), 'Gail', 'cleaner', 'en', '2125550101', 'sp-gail', '${OWNER}', now() - interval '3 days', now() + interval '7 days', now() - interval '2 days', '${GAIL}');
insert into household.magic_invites (home_id, token_hash, helper_name, role_label, language, contact, sp_id, created_by, created_at, expires_at)
values ('${HOME}', household.token_hash('stale-open-token'), 'Gail', 'cleaner', 'en', '2125550101', 'sp-gail', '${OWNER}', now() - interval '2 days', now() + interval '7 days');
select household.provider_access_status('${HOME}', 'sp-gail');
${asOwner()}
select public.create_magic_invite('${HOME}', 'Gail', 'cleaner', 'en', '2125550101', 'sp-gail') ->> 'token';
select household.provider_access_status('${HOME}', 'sp-gail');
rollback;
`);
    const lines = out.split('\n').filter((line) => line && line !== 'BEGIN' && line !== 'ROLLBACK');
    expect(lines).toContain('left');
    expect(lines.at(-1)).toBe('invited');
  });

  it('refuses a new visit for a provider who is not active and still allows editing an existing visit', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asOwner()}
insert into household.records (home_id, kind, record_id, payload, updated_at)
values (
  '${HOME}', 'visit', 'visit-existing-gail',
  '{"id":"visit-existing-gail","spId":"sp-gail","status":"scheduled","start":"2026-12-31T14:00:00.000Z","end":"2026-12-31T15:00:00.000Z"}'::jsonb,
  now()
);
delete from household.memberships where home_id = '${HOME}' and user_id = '${GAIL}';
insert into household.provider_access_revocations (home_id, sp_id, revoked_at, reason)
values ('${HOME}', 'sp-gail', now(), 'left')
on conflict (home_id, sp_id) do update set reason = 'left', revoked_at = now();
select public.member_push(
  '${HOME}',
  '[
    {"kind":"note","id":"note-unrelated","updated_at":"2099-01-01T00:00:00Z","payload":{"id":"note-unrelated","title":"Keep this","body":"Saved with the batch"}},
    {"kind":"visit","id":"visit-new-gail","updated_at":"2099-01-01T00:00:00Z","payload":{"id":"visit-new-gail","spId":"sp-gail","status":"scheduled"}},
    {"kind":"appointment","id":"appt-new-gail","updated_at":"2099-01-01T00:00:00Z","payload":{"id":"appt-new-gail","providerId":"sp-gail","status":"scheduled"}}
  ]'::jsonb,
  null
)::text;
select public.member_push(
  '${HOME}',
  '[{"kind":"visit","id":"visit-existing-gail","updated_at":"2099-01-01T00:00:00Z","payload":{"id":"visit-existing-gail","spId":"sp-gail","status":"cancelled"}}]'::jsonb,
  null
) ->> 'ok';
select case when exists (
  select 1 from household.records where home_id = '${HOME}' and record_id = 'note-unrelated' and deleted_at is null
) then 'note-saved' else 'note-missing' end;
select case when exists (
  select 1 from household.records where home_id = '${HOME}' and record_id = 'visit-new-gail'
) then 'created' else 'blocked' end;
select case when exists (
  select 1 from household.records where home_id = '${HOME}' and record_id = 'appt-new-gail'
) then 'appt-created' else 'appt-blocked' end;
rollback;
`);
    expect(out).toContain('visit-new-gail');
    expect(out).toContain('appt-new-gail');
    expect(out).toContain('true');
    expect(out).toContain('note-saved');
    expect(out).toContain('blocked');
    expect(out).toContain('appt-blocked');
    expect(out).not.toContain('note-missing');
  });

  it('refuses a per-occurrence provider change when that provider is not active', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asOwner()}
insert into household.records (home_id, kind, record_id, payload, updated_at)
values (
  '${HOME}', 'visit', 'visit-series-active',
  '{"id":"visit-series-active","spId":null,"status":"scheduled","recurrence":"weekly","occurrenceExceptions":[]}'::jsonb,
  now()
);
delete from household.memberships where home_id = '${HOME}' and user_id = '${GAIL}';
insert into household.provider_access_revocations (home_id, sp_id, revoked_at, reason)
values ('${HOME}', 'sp-gail', now(), 'removed')
on conflict (home_id, sp_id) do update set reason = 'removed', revoked_at = now();
update household.records
set payload = payload || '{"removedAt":"2026-12-30T00:00:00Z","active":false}'::jsonb
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select household.provider_access_status('${HOME}', 'sp-gail');
select public.member_push(
  '${HOME}',
  '[{"kind":"visit","id":"visit-series-active","updated_at":"2099-01-01T00:00:00Z","payload":{"id":"visit-series-active","spId":null,"status":"scheduled","recurrence":"weekly","occurrenceExceptions":[{"date":"2026-12-31","slotId":"slot-1","spId":"sp-gail"}]}}]'::jsonb,
  null
)::text;
select case when exists (
  select 1 from household.records
  where home_id = '${HOME}'
    and record_id = 'visit-series-active'
    and payload->'occurrenceExceptions' @> '[{"spId":"sp-gail"}]'::jsonb
) then 'occurrence-saved' else 'occurrence-blocked' end;
rollback;
`);
    expect(out).toContain('no_access');
    expect(out).toContain('visit-series-active');
    expect(out).toContain('occurrence-blocked');
    expect(out).not.toContain('occurrence-saved');
  });

  it('reads Left after a provider leave and No access after an owner revocation', () => {
    const left = sql(`
begin;
${restoreGailMembership()}
${asGail()}
select public.leave_home('${HOME}');
select household.provider_access_status('${HOME}', 'sp-gail');
rollback;
`);
    expect(left).toContain('left');
    expect(left).not.toContain('no_access');

    const revoked = sql(`
begin;
${restoreGailMembership()}
delete from household.memberships where home_id = '${HOME}' and user_id = '${GAIL}';
insert into household.provider_access_revocations (home_id, sp_id, revoked_at, reason)
values ('${HOME}', 'sp-gail', now(), 'removed')
on conflict (home_id, sp_id) do update set reason = 'removed', revoked_at = now();
update household.records
set payload = payload || '{"removedAt":"2026-12-30T00:00:00Z","active":false}'::jsonb
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select household.provider_access_status('${HOME}', 'sp-gail');
rollback;
`);
    expect(revoked).toContain('no_access');
    expect(revoked).not.toMatch(/(^|\n)left(\n|$)/);
  });

  it('rolls relink back when the provider account is missing, and restores access when the account exists', () => {
    const failed = sql(`
begin;
${asOwner()}
insert into household.provider_access_revocations (home_id, sp_id, revoked_at, reason)
values ('${HOME}', 'sp-gail', now(), 'left')
on conflict (home_id, sp_id) do update set reason = 'left', revoked_at = excluded.revoked_at;
update household.records
set payload = payload || '{"leftAt":"2026-12-30T00:00:00Z","phone":"","email":""}'::jsonb
where home_id = '${HOME}' and record_id = 'sp-gail';
do $$
begin
  perform public.relink_provider_account('${HOME}', 'sp-gail');
  raise exception 'relink succeeded';
exception
  when others then
    if sqlerrm = 'relink succeeded' then raise; end if;
end $$;
select case when exists (
  select 1 from household.provider_access_revocations
  where home_id = '${HOME}' and sp_id = 'sp-gail'
) then 'marker-kept' else 'marker-cleared' end;
rollback;
`);
    expect(failed).toContain('marker-kept');
    expect(failed).not.toContain('relink succeeded');

    const restored = sql(`
begin;
${restoreGailMembership()}
${asGail()}
select public.leave_home('${HOME}');
${asOwner()}
select public.relink_provider_account('${HOME}', 'sp-gail') ->> 'linked';
select household.provider_access_status('${HOME}', 'sp-gail');
select case when household.provider_has_membership('${HOME}', 'sp-gail') then 'member' else 'missing' end;
rollback;
`);
    expect(restored).toContain('true');
    expect(restored).toContain('active');
    expect(restored).toContain('member');
  });

  it('does not backfill Left for a never-joined provider who still has a pending invite', () => {
    const out = sql(`
begin;
insert into household.records (home_id, kind, record_id, payload, updated_at)
values (
  '${HOME}', 'provider', 'sp-never-joined',
  '{"id":"sp-never-joined","name":"Never Joined","kind":"cleaner","trade":"cleaner","rate":40,"email":"never.joined@example.com","phone":"2125550199","accountUserId":"11111111-1111-1111-1111-111111111111","active":true}'::jsonb,
  now()
);
insert into household.invites (home_id, email, sp_id)
values ('${HOME}', 'never.joined@example.com', 'sp-never-joined');
insert into household.provider_access_revocations (home_id, sp_id, revoked_at, reason)
select r.home_id, r.record_id, now(), 'left'
from household.records r
where r.home_id = '${HOME}'
  and r.kind = 'provider'
  and r.record_id = 'sp-never-joined'
  and r.deleted_at is null
  and coalesce(r.payload->>'accountUserId', '') <> ''
  and coalesce(r.payload->>'removedAt', '') = ''
  and lower(coalesce(r.payload->>'active', 'true')) <> 'false'
  and not household.provider_has_membership(r.home_id, r.record_id)
  and not (
    household.provider_pending_invite(r.home_id, r.record_id)
    and not household.provider_accepted_magic_invite(r.home_id, r.record_id)
  )
  and not exists (
    select 1 from household.provider_access_revocations v
    where v.home_id = r.home_id and v.sp_id = r.record_id
  );
select case when exists (
  select 1 from household.provider_access_revocations
  where home_id = '${HOME}' and sp_id = 'sp-never-joined'
) then 'marked-left' else 'not-left' end;
select household.provider_access_status('${HOME}', 'sp-never-joined');
rollback;
`);
    expect(out).toContain('not-left');
    expect(out).toContain('invited');
    expect(out).not.toContain('marked-left');
  });

  it('sends a whole-visit cancel after a refused occurrence change', () => {
    const series: Visit = {
      id: 'visit-series-cancel',
      spId: 'sp-gail',
      clientId: HOME,
      start: '2026-12-31T14:00:00.000Z',
      end: '2026-12-31T15:00:00.000Z',
      status: 'scheduled',
      paymentStatus: 'unpaid',
      amount: 40,
      recurrence: 'weekly',
      occurrenceExceptions: [],
      updatedAt: '2026-12-30T12:00:00.000Z',
    };
    const changed: Visit = {
      ...series,
      occurrenceExceptions: [{ date: '2026-12-31', slotId: 'slot-1', spId: 'sp-blocked' }],
      updatedAt: '2026-12-30T12:30:00.000Z',
    };
    const refused = markAccessRefused({
      ...emptyHomeState(),
      visits: [{ ...changed, accessAccepted: acceptedVisitSnapshot(series) }],
    }, [series.id]);
    expect(recordsFromState(refused, [], '2026-12-30T12:30:00.000Z').records.some((row) => row.id === series.id)).toBe(false);

    const cancelledVisit = visitAfterWholeCancel(refused.visits[0]!, '2099-01-02T00:00:00.000Z');
    const packed = recordsFromState({ ...refused, visits: [cancelledVisit] }, [], '2099-01-02T00:00:00.000Z');
    const cancelRecord = packed.records.find((row) => row.id === series.id);
    expect(cancelRecord?.payload.status).toBe('cancelled');
    expect(cancelRecord?.payload.occurrenceExceptions).toEqual([]);

    const out = sql(`
begin;
${restoreGailMembership()}
insert into household.memberships (home_id, user_id, role, is_owner, sp_id)
values ('${HOME}', '${COOWNER}', 'co_owner', false, null)
on conflict (home_id, user_id) do update
  set role = 'co_owner', is_owner = false, sp_id = null;
insert into household.records (home_id, kind, record_id, payload, updated_at)
values
  (
    '${HOME}', 'provider', 'sp-blocked',
    '{"id":"sp-blocked","name":"Blocked Helper","kind":"cleaner","trade":"cleaner","rate":40,"email":"blocked.helper@example.com","phone":"2125550188","active":true}'::jsonb,
    now()
  ),
  (
    '${HOME}', 'visit', 'visit-series-cancel',
    '{"id":"visit-series-cancel","spId":"sp-gail","status":"scheduled","recurrence":"weekly","occurrenceExceptions":[],"start":"2026-12-31T14:00:00.000Z","end":"2026-12-31T15:00:00.000Z"}'::jsonb,
    '2099-01-01T00:00:00Z'
  )
on conflict (home_id, kind, record_id) do update
  set payload = excluded.payload, updated_at = excluded.updated_at, deleted_at = null;
${asOwner()}
select household.provider_access_status('${HOME}', 'sp-blocked');
select public.member_push(
  '${HOME}',
  '[{"kind":"visit","id":"visit-series-cancel","updated_at":"2099-01-01T12:00:00Z","payload":{"id":"visit-series-cancel","spId":"sp-gail","status":"scheduled","recurrence":"weekly","occurrenceExceptions":[{"date":"2026-12-31","slotId":"slot-1","spId":"sp-blocked"}]}}]'::jsonb,
  null
)::text;
select payload->>'status' from household.records where home_id = '${HOME}' and record_id = 'visit-series-cancel';
select public.member_push(
  '${HOME}',
  '${JSON.stringify([cancelRecord]).replace(/'/g, "''")}'::jsonb,
  null
)::text;
select payload->>'status' from household.records where home_id = '${HOME}' and record_id = 'visit-series-cancel';
select rec->'payload'->>'status'
from jsonb_array_elements(public.member_pull('${HOME}')->'records') rec
where rec->>'id' = 'visit-series-cancel';
${asCoOwner()}
select rec->'payload'->>'status'
from jsonb_array_elements(public.member_pull('${HOME}')->'records') rec
where rec->>'id' = 'visit-series-cancel';
${asGail()}
select rec->'payload'->>'status'
from jsonb_array_elements(public.provider_pull('${HOME}')->'records') rec
where rec->>'id' = 'visit-series-cancel';
rollback;
`);
    expect(out).toContain('no_access');
    expect(out).toContain('{"ok": true, "refused": ["visit-series-cancel"]}');
    expect(out).toContain('{"ok": true, "refused": []}');
    const statuses = out.split('\n').filter((line) => line === 'scheduled' || line === 'cancelled');
    expect(statuses[0]).toBe('scheduled');
    expect(statuses.slice(1)).toEqual(['cancelled', 'cancelled', 'cancelled', 'cancelled']);
  });

  it('refuses a cancelled save that also changes the visit', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asOwner()}
insert into household.records (home_id, kind, record_id, payload, updated_at)
values
  (
    '${HOME}', 'provider', 'sp-blocked',
    '{"id":"sp-blocked","name":"Blocked Helper","kind":"cleaner","trade":"cleaner","rate":40,"email":"blocked.helper@example.com","phone":"2125550188","active":true}'::jsonb,
    now()
  ),
  (
    '${HOME}', 'visit', 'visit-cancel-extra',
    '{"id":"visit-cancel-extra","spId":"sp-gail","status":"scheduled","notes":"Keep these notes","start":"2026-12-31T14:00:00.000Z","end":"2026-12-31T15:00:00.000Z","occurrenceExceptions":[]}'::jsonb,
    '2099-01-01T00:00:00Z'
  )
on conflict (home_id, kind, record_id) do update
  set payload = excluded.payload, updated_at = excluded.updated_at, deleted_at = null;
select public.member_push(
  '${HOME}',
  '[{"kind":"visit","id":"visit-cancel-extra","updated_at":"2099-01-02T00:00:00Z","payload":{"id":"visit-cancel-extra","spId":"sp-gail","status":"cancelled","notes":"Keep these notes","start":"2026-12-31T16:00:00.000Z","end":"2026-12-31T17:00:00.000Z","occurrenceExceptions":[{"date":"2026-12-31","slotId":"slot-1","spId":"sp-blocked"}]}}]'::jsonb,
  null
)::text;
select payload->>'status' from household.records where home_id = '${HOME}' and record_id = 'visit-cancel-extra';
select payload->>'start' from household.records where home_id = '${HOME}' and record_id = 'visit-cancel-extra';
select case when exists (
  select 1 from household.records
  where home_id = '${HOME}'
    and record_id = 'visit-cancel-extra'
    and payload->'occurrenceExceptions' @> '[{"spId":"sp-blocked"}]'::jsonb
) then 'occurrence-saved' else 'occurrence-blocked' end;
select public.member_push(
  '${HOME}',
  '[{"kind":"visit","id":"visit-cancel-extra","updated_at":"2099-01-03T00:00:00Z","payload":{"id":"visit-cancel-extra","spId":"sp-gail","status":"cancelled","notes":"Keep these notes","start":"2026-12-31T14:00:00.000Z","end":"2026-12-31T15:00:00.000Z","occurrenceExceptions":[]}}]'::jsonb,
  null
)::text;
select payload->>'status' from household.records where home_id = '${HOME}' and record_id = 'visit-cancel-extra';
rollback;
`);
    expect(out).toContain('{"ok": true, "refused": ["visit-cancel-extra"]}');
    expect(out).toContain('scheduled');
    expect(out).toContain('2026-12-31T14:00:00.000Z');
    expect(out).toContain('occurrence-blocked');
    expect(out).toContain('{"ok": true, "refused": []}');
    expect(out).toContain('cancelled');
    expect(out).not.toContain('occurrence-saved');
    expect(out).not.toContain('2026-12-31T16:00:00.000Z');
  });

  it('refuses putting a cancelled visit back on the schedule when the provider has no access', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asOwner()}
insert into household.records (home_id, kind, record_id, payload, updated_at)
values
  (
    '${HOME}', 'provider', 'sp-blocked',
    '{"id":"sp-blocked","name":"Blocked Helper","kind":"cleaner","trade":"cleaner","rate":40,"email":"blocked.helper@example.com","phone":"2125550188","active":true}'::jsonb,
    now()
  ),
  (
    '${HOME}', 'visit', 'visit-uncancel-gail',
    '{"id":"visit-uncancel-gail","spId":"sp-gail","status":"cancelled","recurrence":"weekly","occurrenceExceptions":[{"date":"2026-12-31","slotId":"slot-1","spId":"sp-blocked"}],"start":"2026-12-31T14:00:00.000Z","end":"2026-12-31T15:00:00.000Z"}'::jsonb,
    '2099-01-01T00:00:00Z'
  )
on conflict (home_id, kind, record_id) do update
  set payload = excluded.payload, updated_at = excluded.updated_at, deleted_at = null;
delete from household.memberships where home_id = '${HOME}' and user_id = '${GAIL}';
insert into household.provider_access_revocations (home_id, sp_id, revoked_at, reason)
values ('${HOME}', 'sp-gail', now(), 'removed')
on conflict (home_id, sp_id) do update set reason = 'removed', revoked_at = now();
update household.records
set payload = payload || '{"removedAt":"2026-12-30T00:00:00Z","active":false}'::jsonb
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select household.provider_access_status('${HOME}', 'sp-gail');
select household.provider_access_status('${HOME}', 'sp-blocked');
select public.member_push(
  '${HOME}',
  '[{"kind":"visit","id":"visit-uncancel-gail","updated_at":"2099-01-02T00:00:00Z","payload":{"id":"visit-uncancel-gail","spId":"sp-gail","status":"scheduled","recurrence":"weekly","occurrenceExceptions":[{"date":"2026-12-31","slotId":"slot-1","spId":"sp-blocked"}],"start":"2026-12-31T14:00:00.000Z","end":"2026-12-31T15:00:00.000Z"}}]'::jsonb,
  null
)::text;
select payload->>'status' from household.records where home_id = '${HOME}' and record_id = 'visit-uncancel-gail';
rollback;
`);
    expect(out).toContain('no_access');
    expect(out).toContain('{"ok": true, "refused": ["visit-uncancel-gail"]}');
    expect(out).toContain('cancelled');
    expect(out).not.toContain('scheduled');
  });
});
