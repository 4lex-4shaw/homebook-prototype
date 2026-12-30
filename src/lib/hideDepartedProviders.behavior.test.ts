import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const HOME = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01';
const OWNER = 'f33f554d-80c8-4970-b5b7-955ae48ec56a';
const GAIL = '84c9873f-d242-47c7-b9d5-68e7f66dcccf';
const COOWNER = '44444444-4444-4444-4444-444444444444';

function dbTarget(): { kind: 'docker'; name: string } | { kind: 'psql'; url: string } | null {
  try {
    execFileSync('docker', ['exec', 'hb-pg', 'psql', '-U', 'postgres', '-Atc', 'select 1'], { stdio: 'pipe' });
    return { kind: 'docker', name: 'hb-pg' };
  } catch {
    // Fall through to the local Supabase database container or a direct URL.
  }
  try {
    const names = execFileSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' });
    const db = names.split('\n').find((name) => name.includes('supabase_db') || name === 'hb-pg');
    if (db) {
      execFileSync('docker', ['exec', db, 'psql', '-U', 'postgres', '-Atc', 'select 1'], { stdio: 'pipe' });
      return { kind: 'docker', name: db };
    }
  } catch {
    // Fall through.
  }
  const url = process.env.HOMEBOOK_TEST_DATABASE_URL;
  if (url) {
    try {
      execFileSync('psql', [url, '-Atc', 'select 1'], { stdio: 'pipe' });
      return { kind: 'psql', url };
    } catch {
      return null;
    }
  }
  return null;
}

function sql(script: string): string {
  const target = dbTarget();
  if (!target) throw new Error('local database is not available');
  if (target.kind === 'docker') {
    return execFileSync('docker', ['exec', '-i', target.name, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], {
      input: script,
      encoding: 'utf8',
    }).trim();
  }
  return execFileSync('psql', [target.url, '-v', 'ON_ERROR_STOP=1', '-At'], {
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

function asCoOwner(): string {
  return `
select set_config('request.jwt.claim.sub', '${COOWNER}', true);
select set_config('request.jwt.claims', '{"sub":"${COOWNER}","email":"coowner-qa@example.com","role":"authenticated"}', true);
`;
}

function asGail(): string {
  return `
select set_config('request.jwt.claim.sub', '${GAIL}', true);
select set_config('request.jwt.claims', '{"sub":"${GAIL}","email":"gail.browser@example.com","role":"authenticated"}', true);
`;
}

function restoreGailMembership(): string {
  return `
delete from household.provider_access_revocations where home_id = '${HOME}' and sp_id = 'sp-gail';
update household.records
set payload = (payload - 'leftAt' - 'removedAt' - 'directoryHidden') || jsonb_build_object(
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

const ready = Boolean(dbTarget());

describe.skipIf(!ready)('hide departed providers behavior', () => {
  it('hides a revoked provider from owner and co-owner pulls while keeping the record and visit name', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
insert into household.records (home_id, kind, record_id, payload, updated_at)
values (
  '${HOME}', 'visit', 'visit-gail-history',
  '{"id":"visit-gail-history","spId":"sp-gail","status":"cancelled","title":"Past clean"}'::jsonb,
  now()
)
on conflict (home_id, kind, record_id) do update
  set payload = excluded.payload, updated_at = excluded.updated_at, deleted_at = null;
${asOwner()}
select public.remove_provider_by_home('${HOME}', 'sp-gail');
update household.records
set payload = payload || '{"removedAt":"2026-12-30T21:00:00Z","active":false}'::jsonb,
    updated_at = now()
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select household.provider_access_status('${HOME}', 'sp-gail');
select payload->>'directoryHidden'
from jsonb_to_recordset(public.member_pull('${HOME}')->'records') as rec(kind text, id text, payload jsonb)
where kind = 'provider' and id = 'sp-gail';
select payload->>'name'
from jsonb_to_recordset(public.member_pull('${HOME}')->'records') as rec(kind text, id text, payload jsonb)
where kind = 'provider' and id = 'sp-gail';
select payload->>'spId'
from jsonb_to_recordset(public.member_pull('${HOME}')->'records') as rec(kind text, id text, payload jsonb)
where kind = 'visit' and id = 'visit-gail-history';
select count(*) from household.records
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail' and deleted_at is null;
${asCoOwner()}
select payload->>'directoryHidden'
from jsonb_to_recordset(public.member_pull('${HOME}')->'records') as rec(kind text, id text, payload jsonb)
where kind = 'provider' and id = 'sp-gail';
rollback;
`);
    expect(out).toContain('no_access');
    expect(out).toContain('true');
    expect(out).toContain('Gail');
    expect(out).toContain('sp-gail');
    expect(out).toMatch(/(^|\n)1(\n|$)/);
  });

  it('hides a provider who left, including from a co-owner pull', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asGail()}
select public.leave_home('${HOME}');
select household.provider_access_status('${HOME}', 'sp-gail');
${asOwner()}
select payload->>'directoryHidden'
from jsonb_to_recordset(public.member_pull('${HOME}')->'records') as rec(kind text, id text, payload jsonb)
where kind = 'provider' and id = 'sp-gail';
${asCoOwner()}
select payload->>'directoryHidden'
from jsonb_to_recordset(public.member_pull('${HOME}')->'records') as rec(kind text, id text, payload jsonb)
where kind = 'provider' and id = 'sp-gail';
rollback;
`);
    expect(out).toContain('left');
    expect(out).toContain('true');
  });

  it('refuses a new message to a departed provider and still lists the old thread', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asOwner()}
select public.post_home_message(null, 'msg-before-hide', 'thread-sp-gail', 'sp-gail', 'customer', 'See you Thursday', '${HOME}', null, null, null);
select public.remove_provider_by_home('${HOME}', 'sp-gail');
update household.records
set payload = payload || '{"removedAt":"2026-12-30T21:00:00Z","active":false}'::jsonb
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
do $$
begin
  perform public.post_home_message(null, 'msg-after-hide', 'thread-sp-gail', 'sp-gail', 'customer', 'Are you free?', '${HOME}', null, null, null);
  raise exception 'message posted';
exception
  when others then
    if sqlerrm is distinct from 'provider does not have access' then
      raise;
    end if;
end;
$$;
select body from household.home_messages where home_id = '${HOME}' and id = 'msg-before-hide';
select count(*) from household.home_messages where home_id = '${HOME}' and id = 'msg-after-hide';
rollback;
`);
    expect(out).toContain('See you Thursday');
    expect(out).toMatch(/(^|\n)0(\n|$)/);
    expect(out).not.toContain('Are you free?');
  });

  it('re-adds the same email onto the existing provider row as Invited, without a duplicate', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asOwner()}
select public.remove_provider_by_home('${HOME}', 'sp-gail');
update household.records
set payload = payload || '{"removedAt":"2026-12-30T21:00:00Z","active":false}'::jsonb
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select public.readd_home_provider(
  '${HOME}',
  '{"id":"sp-new-gail","name":"Gail","email":"gail.browser@example.com","phone":"2125550101","kind":"cleaner","trade":"cleaner","rate":40}'::jsonb
)::text;
select household.provider_access_status('${HOME}', 'sp-gail');
select public.link_provider_account('${HOME}', 'sp-gail')::text;
select household.provider_access_status('${HOME}', 'sp-gail');
select count(*) from household.records
where home_id = '${HOME}' and kind = 'provider' and deleted_at is null
  and lower(payload->>'email') = 'gail.browser@example.com';
select payload->>'directoryHidden'
from jsonb_to_recordset(public.member_pull('${HOME}')->'records') as rec(kind text, id text, payload jsonb)
where kind = 'provider' and id = 'sp-gail';
rollback;
`);
    expect(out).toContain('sp-gail');
    expect(out).toContain('invited');
    expect(out).not.toMatch(/(^|\n)active(\n|$)/);
    expect(out).toMatch(/(^|\n)1(\n|$)/);
    expect(out).not.toContain('sp-new-gail');
  });

  it('re-adds a phone-only provider with an explicit magic-invite delivery', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asOwner()}
update household.records
set payload = (payload - 'email') || '{"phone":"2125550199"}'::jsonb
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select public.remove_provider_by_home('${HOME}', 'sp-gail');
update household.records
set payload = payload || '{"removedAt":"2026-12-30T21:00:00Z","active":false}'::jsonb
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
insert into household.magic_invites (
  home_id, token_hash, helper_name, role_label, language, contact, sp_id, created_by, expires_at, invite_kind, delivery
) values (
  '${HOME}', 'qr-null-contact', 'Open QR', 'cleaner', 'en', null, 'sp-other', '${OWNER}', now() + interval '1 day', 'provider', 'qr'
);
select public.readd_home_provider(
  '${HOME}',
  '{"id":"sp-gail","name":"Gail","phone":"2125550199","kind":"cleaner","trade":"cleaner","rate":40}'::jsonb
)::text;
select delivery || ':' || contact
from household.magic_invites
where home_id = '${HOME}' and sp_id = 'sp-gail' and revoked_at is null and accepted_at is null
order by created_at desc
limit 1;
select count(*) from household.magic_invites
where home_id = '${HOME}' and token_hash = 'qr-null-contact' and revoked_at is null;
rollback;
`);
    expect(out).toContain('invited');
    expect(out).toContain('whatsapp:2125550199');
    expect(out).toMatch(/(^|\n)1(\n|$)/);
  });

  it('refuses a stale removal that predates the latest re-add, and blocks reactions and proposal edits', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asOwner()}
select public.post_home_message(null, 'msg-before-readd', 'thread-sp-gail', 'sp-gail', 'customer', 'Old note', '${HOME}', null, null, '{"start":"2026-12-31T15:00:00Z"}'::jsonb);
select public.remove_provider_by_home('${HOME}', 'sp-gail');
update household.records
set payload = payload || '{"removedAt":"2026-12-30T21:00:00Z","active":false}'::jsonb
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select public.readd_home_provider(
  '${HOME}',
  '{"id":"sp-gail","name":"Gail","email":"gail.browser@example.com","phone":"2125550101","kind":"cleaner","trade":"cleaner","rate":40}'::jsonb
)::text;
select public.member_push(
  '${HOME}',
  '[{"kind":"provider","id":"sp-gail","updated_at":"2099-01-01T00:00:00Z","payload":{"id":"sp-gail","name":"Gail","email":"gail.browser@example.com","phone":"2125550101","kind":"cleaner","trade":"cleaner","rate":40,"active":false,"removedAt":"2026-12-30T21:00:00Z"}}]'::jsonb,
  null
)::text;
select household.provider_access_status('${HOME}', 'sp-gail');
select payload->>'removedAt' from household.records
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select public.remove_provider_by_home('${HOME}', 'sp-gail');
update household.records
set payload = payload || jsonb_build_object('removedAt', now()::text, 'active', false)
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select household.provider_access_status('${HOME}', 'sp-gail');
do $$
begin
  perform public.toggle_message_reaction('${HOME}', 'msg-before-readd', 'thread-sp-gail', '👍');
  raise exception 'reaction saved';
exception
  when others then
    if sqlerrm is distinct from 'provider does not have access' then
      raise;
    end if;
end;
$$;
do $$
begin
  perform public.update_home_message_proposal('${HOME}', 'msg-before-readd', '{"start":"2026-12-31T16:00:00Z"}'::jsonb);
  raise exception 'proposal saved';
exception
  when others then
    if sqlerrm is distinct from 'provider does not have access' then
      raise;
    end if;
end;
$$;
select count(*) from household.message_reactions where home_id = '${HOME}' and message_id = 'msg-before-readd';
rollback;
`);
    expect(out).toContain('invited');
    expect(out).toContain('no_access');
    expect(out).toMatch(/(^|\n)0(\n|$)/);
    expect(out).not.toContain('reaction saved');
    expect(out).not.toContain('proposal saved');
  });

  it('keeps a departed provider hidden if a stale owner save tries to revive the row', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asOwner()}
select public.remove_provider_by_home('${HOME}', 'sp-gail');
update household.records
set payload = payload || '{"removedAt":"2026-12-30T21:00:00Z","active":false}'::jsonb,
    updated_at = now() - interval '1 minute'
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select public.member_push(
  '${HOME}',
  '[{"kind":"provider","id":"sp-gail","updated_at":"2099-01-01T00:00:00Z","payload":{"id":"sp-gail","name":"Gail","email":"gail.browser@example.com","phone":"2125550101","kind":"cleaner","trade":"cleaner","rate":40,"active":true}}]'::jsonb,
  null
)::text;
select household.provider_access_status('${HOME}', 'sp-gail');
select payload->>'removedAt' from household.records
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
rollback;
`);
    expect(out).toContain('no_access');
    expect(out).toContain('2026-12-30T21:00:00Z');
  });

  it('keeps the server readdedAt and stamps it when a departure is cleared', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asOwner()}
select public.remove_provider_by_home('${HOME}', 'sp-gail');
update household.records
set payload = payload || '{"removedAt":"2026-12-30T21:00:00Z","active":false}'::jsonb
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select public.readd_home_provider(
  '${HOME}',
  '{"id":"sp-gail","name":"Gail","email":"gail.browser@example.com","phone":"2125550101","kind":"cleaner","trade":"cleaner","rate":40}'::jsonb
)::text;
select payload->>'readdedAt' from household.records
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select public.member_push(
  '${HOME}',
  '[{"kind":"provider","id":"sp-gail","updated_at":"2099-01-01T00:00:00Z","payload":{"id":"sp-gail","name":"Gail","email":"gail.browser@example.com","phone":"2125550101","kind":"cleaner","trade":"cleaner","rate":40,"active":true,"readdedAt":"1999-01-01T00:00:00Z"}}]'::jsonb,
  null
)::text;
select payload->>'readdedAt' from household.records
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
select public.remove_provider_by_home('${HOME}', 'sp-gail');
select household.clear_provider_departure('${HOME}', 'sp-gail');
select payload->>'readdedAt' is not null and payload->>'removedAt' is null
from household.records
where home_id = '${HOME}' and kind = 'provider' and record_id = 'sp-gail';
rollback;
`);
    expect(out).not.toContain('1999-01-01');
    expect(out).toMatch(/(^|\n)t(\n|$)/);
  });

  it('refuses a media update on a departed provider thread', () => {
    const out = sql(`
begin;
${restoreGailMembership()}
${asOwner()}
select public.post_home_message(null, 'msg-media-departed', 'thread-sp-gail', 'sp-gail', 'customer', 'Photo', '${HOME}', null, null, null);
select public.remove_provider_by_home('${HOME}', 'sp-gail');
do $$
begin
  perform public.update_home_message_media('${HOME}', 'msg-media-departed', '{"mimeType":"image/jpeg","mediaPath":"x"}'::jsonb);
  raise exception 'media saved';
exception
  when others then
    if sqlerrm is distinct from 'provider does not have access' then
      raise;
    end if;
end;
$$;
select media is null from household.home_messages where home_id = '${HOME}' and id = 'msg-media-departed';
rollback;
`);
    expect(out).not.toContain('media saved');
    expect(out).toMatch(/(^|\n)t(\n|$)/);
  });
});
