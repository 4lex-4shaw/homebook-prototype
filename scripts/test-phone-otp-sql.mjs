import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const db = 'homebook_phone_otp_sql_test';
const migration = readFileSync(new URL('../supabase/migrations/20261230220000_phone_otp_signin.sql', import.meta.url), 'utf8');
const setup = readFileSync(new URL('../supabase/tests/phone_otp_signin_setup.sql', import.meta.url), 'utf8');

function psql(sql, dbName = db) {
  const result = spawnSync('sudo', ['-u', 'postgres', 'psql', '-d', dbName, '-v', 'ON_ERROR_STOP=1', '-At'], { encoding: 'utf8', input: sql });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || sql);
  return (result.stdout || '').trim();
}

spawnSync('sudo', ['-u', 'postgres', 'psql', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', `drop database if exists ${db};`]);
const created = spawnSync('sudo', ['-u', 'postgres', 'psql', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', `create database ${db};`], { encoding: 'utf8' });
if (created.status !== 0) throw new Error(created.stderr || created.stdout);

psql('create extension if not exists pgcrypto;');
psql(setup);
psql(`
  create or replace function household.signup_email_ok(p_email text) returns boolean language sql immutable as $$ select position('@' in coalesce(p_email,'')) > 1 $$;
  create or replace function household.signup_phone_ok(p_phone text) returns boolean language sql immutable as $$ select char_length(household.normalize_phone_digits(p_phone)) between 7 and 15 $$;
  create or replace function household.normalize_email(p_email text) returns text language sql immutable as $$ select lower(btrim(coalesce(p_email,''))) $$;
  create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create or replace function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('email', current_setting('request.jwt.claim.email', true)) $$;
  create or replace function household.token_hash(p_token text) returns text language sql immutable as $$ select p_token $$;
  create or replace function household.require_signup_contacts(p_email text, p_phone text) returns void language plpgsql as $$
  begin
    if not household.signup_email_ok(p_email) or not household.signup_phone_ok(p_phone) then
      raise exception 'Add both your email address and phone number.';
    end if;
  end;
  $$;
  create or replace function household.lock_invite_contacts(p_email text, p_phone text) returns void language plpgsql as $$ begin end; $$;
  create or replace function household.caller_owns_home() returns boolean language sql stable as $$ select false $$;
  create or replace function household.close_sibling_account_invites(p_invite_id uuid, p_kind text, p_email text, p_phone text) returns void language plpgsql as $$ begin end; $$;
  create or replace function household.lock_home_for_event_decision(p_home uuid) returns void language plpgsql as $$ begin end; $$;
  create or replace function household.hit_limit(p_bucket text, p_max integer, p_window interval) returns void language plpgsql as $$ begin end; $$;
  create or replace function household.address_key_from_parts(p_line1 text, p_line2 text, p_city text, p_state text, p_zip text) returns text language sql immutable as $$ select 'owned-address' $$;
  create or replace function household.owned_home_for_address(p_key text) returns uuid language sql stable as $$ select '44444444-4444-4444-4444-444444444444'::uuid $$;
  create or replace function household.submitted_address_text(p_line1 text, p_line2 text, p_city text, p_state text, p_zip text) returns text language sql immutable as $$ select '1 Visit St' $$;
  create or replace function household.caller_is_home_admin(p_home uuid) returns boolean language sql stable as $$ select true $$;
  create or replace function household.clear_provider_departure(p_home uuid, p_sp text) returns void language plpgsql as $$ begin end; $$;
  create or replace function household.provider_has_membership(p_home uuid, p_sp text) returns boolean language sql stable as $$
    select case
      when p_sp in ('sp-link-phone', 'sp-link-later', 'sp-departed', 'sp-readd-phone', 'sp-readd-left', 'sp-katye', 'sp-join-home', 'sp-join-magic', 'sp-join-invite', 'sp-contact') then exists (
        select 1 from household.provider_memberships
        where home_id = p_home and sp_id = p_sp
      )
      else true
    end
  $$;
  create or replace function household.provider_left_home(p_home uuid, p_sp text) returns boolean language sql stable as $$ select false $$;
  create or replace function household.provider_access_revoked(p_home uuid, p_sp text) returns boolean language sql stable as $$ select false $$;
  create or replace function household.provider_is_removed(p_home uuid, p_sp text) returns boolean language sql stable as $$
    select coalesce((
      select payload->>'removedAt' from household.records
      where home_id = p_home and kind = 'provider' and record_id = p_sp and deleted_at is null
    ), '') <> ''
  $$;
  create or replace function household.provider_pending_invite(p_home uuid, p_sp text) returns boolean language sql stable as $$
    select exists (
      select 1 from household.invites
      where home_id = p_home and sp_id = p_sp
    ) or exists (
      select 1 from household.magic_invites
      where home_id = p_home
        and sp_id = p_sp
        and revoked_at is null
        and accepted_at is null
        and expires_at > now()
    )
  $$;
  create or replace function household.provider_invite_is_current(p_home uuid, p_sp text, p_created timestamptz) returns boolean language sql stable as $$ select true $$;
  create or replace function household.provider_departure_at(p_home uuid, p_sp text) returns timestamptz language sql stable as $$ select null::timestamptz $$;
  create or replace function household.provider_sp_id(p_home uuid, p_user uuid) returns text language sql stable as $$
    select sp_id from household.memberships where home_id = p_home and user_id = p_user limit 1
  $$;
  create or replace function household.provider_share_profile(p_profile jsonb) returns jsonb language sql immutable as $$ select coalesce(p_profile, '{}'::jsonb) $$;
  create or replace function household.provider_account_by_keys(p_phone text, p_email text) returns household.provider_accounts language sql stable as $$
    select * from household.provider_accounts
    where (p_phone is not null and phone_digits = household.normalize_phone_digits(p_phone))
       or (p_email is not null and email = lower(p_email))
    limit 1
  $$;
  create or replace function household.provider_lacks_home_access(p_home uuid, p_sp text) returns boolean language sql stable as $$ select false $$;
  create or replace function household.provider_access_status(p_home_id uuid, p_sp_id text) returns text language sql stable as $$ select 'active' $$;
  create or replace function household.caller_sp_id(p_home uuid) returns text language sql stable as $$ select 'sp-profile' $$;
  create or replace function household.provider_public_profile(p_profile jsonb) returns jsonb language sql immutable as $$ select coalesce(p_profile, '{}'::jsonb) $$;
  create or replace function household.upsert_provider_account(p_user uuid, p_phone text, p_email text, p_profile jsonb) returns household.provider_accounts language plpgsql as $$
  declare
    v_row household.provider_accounts;
  begin
    insert into household.provider_accounts (user_id, share_code, phone_digits, email, profile)
    values (p_user, 'share-' || left(p_user::text, 8), nullif(household.normalize_phone_digits(p_phone), ''), nullif(household.normalize_email(p_email), ''), coalesce(p_profile, '{}'::jsonb))
    on conflict (user_id) do update
      set phone_digits = coalesce(excluded.phone_digits, household.provider_accounts.phone_digits),
          email = coalesce(excluded.email, household.provider_accounts.email),
          profile = excluded.profile
    returning * into v_row;
    return v_row;
  end;
  $$;
`);
psql(migration);

const owner = '11111111-1111-1111-1111-111111111111';
const provider = '22222222-2222-2222-2222-222222222222';
const other = '33333333-3333-3333-3333-333333333333';
const home = '44444444-4444-4444-4444-444444444444';

psql(`
  insert into auth.users (id, raw_user_meta_data) values
    ('${owner}', '{"phone":"9175550100"}'),
    ('${provider}', '{}'),
    ('${other}', '{"phone":"9175550199"}');
  insert into household.provider_accounts (user_id, phone_digits) values ('${provider}', '9175550148');
  insert into household.homes (id, phone) values ('${home}', '9175550100');
  insert into household.memberships (home_id, user_id, role, is_owner) values ('${home}', '${owner}', 'customer', true);
  insert into auth.users (id, raw_user_meta_data) values ('55555555-5555-5555-5555-555555555555', '{"phone":"9175550199"}');
`);

function decision(phone) {
  return JSON.parse(psql(`select household.phone_signin_decision('${phone}')`));
}

const unique = decision('+19175550100');
if (unique.decision !== 'blocked') throw new Error(`stored phone must not attach: ${JSON.stringify(unique)}`);

const providerMatch = decision('9175550148');
if (providerMatch.decision !== 'blocked') throw new Error(`provider stored phone must not attach: ${JSON.stringify(providerMatch)}`);

const fresh = decision('+19175550111');
if (fresh.decision !== 'create') throw new Error(`new phone should create: ${JSON.stringify(fresh)}`);

const shared = decision('9175550199');
if (shared.decision !== 'blocked') throw new Error(`shared phone should be blocked: ${JSON.stringify(shared)}`);

psql(`update auth.users set phone = '19175550100', phone_confirmed_at = now() where id = '${owner}'`);
const existing = decision('+1 917-555-0100');
if (existing.decision !== 'existing_auth' || existing.user_id !== owner) throw new Error(`verified auth phone match failed: ${JSON.stringify(existing)}`);

const blocked = JSON.parse(psql(`select household.before_user_created_phone_guard('{"user":{"phone":"19175550148"}}'::jsonb)`));
if (!blocked.error || !String(blocked.error.message).includes('linked to an existing Homebook account')) {
  throw new Error('hook should block a stored provider phone');
}

const allowed = JSON.parse(psql(`select household.before_user_created_phone_guard('{"user":{"phone":"19175550111"}}'::jsonb)`));
if (allowed.error) throw new Error('hook should allow a new phone');

if (migration.includes("'attach'") || migration.includes('phone_otp_prepare') || migration.includes('updateUserById')) {
  throw new Error('migration still contains the attach or prepare path');
}
if (!migration.includes('caller_verified_auth_phone')) throw new Error('accept path must read the verified Auth phone');
if (!migration.includes('caller_email_ok')) throw new Error('accept path must use household.caller_email_ok');
if (!migration.includes('account_email_ok')) throw new Error('service accept must check the joining user email rule');
if (migration.includes("nullif(v_row.invitee_email, '')")) throw new Error('invitee_email must not satisfy the caller email check');
if (migration.includes('u.phone is null')) throw new Error('phone accounts must be classified by identities, not auth.users.phone');

const phoneOnly = '66666666-6666-6666-6666-666666666666';
const emailUser = '77777777-7777-7777-7777-777777777777';
psql(`
  insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data)
    values ('${phoneOnly}', '19175550166', now(), '{}');
  insert into auth.identities (user_id, provider) values ('${phoneOnly}', 'phone');
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    values ('${emailUser}', 'owner@example.com', now(), '{}');
  insert into auth.identities (user_id, provider) values ('${emailUser}', 'email');
  insert into household.magic_invites (token_hash, invite_kind, role_label, invitee_email, invitee_phone, expires_at)
    values ('owner-phone-token', 'owner', 'owner', null, '9175550166', now() + interval '2 days');
  insert into household.magic_invites (token_hash, invite_kind, role_label, invitee_email, invitee_phone, expires_at)
    values ('owner-invitee-email-token', 'owner', 'owner', 'inviter-typed@example.com', '9175550166', now() + interval '2 days');
  insert into household.magic_invites (token_hash, invite_kind, role_label, home_id, expires_at)
    values ('co-owner-phone-token', 'co_owner', 'co_owner', '${home}', now() + interval '2 days');
`);

function asUser(userId, email, sql) {
  return psql(`select set_config('request.jwt.claim.sub', '${userId}', false); select set_config('request.jwt.claim.email', '${email}', false); ${sql}`);
}

const refused = JSON.parse(asUser(phoneOnly, '', `select public.accept_owner_invite('owner-phone-token', '', '9175550166')`).split('\n').at(-1));
const fallback = JSON.parse(asUser(phoneOnly, '', `select public.accept_owner_invite('owner-invitee-email-token', '', '9175550166')`).split('\n').at(-1));
if (fallback.status !== 'add_email_required') throw new Error(`invitee_email fallback must not count: ${JSON.stringify(fallback)}`);
if (refused.status !== 'add_email_required') throw new Error(`phone-only owner accept should wait for email: ${JSON.stringify(refused)}`);
if (psql(`select accepted_at is null from household.magic_invites where token_hash = 'owner-phone-token'`) !== 't') {
  throw new Error('owner invite was consumed before email confirmation');
}

const coRefused = JSON.parse(asUser(phoneOnly, '', `select public.accept_co_owner('co-owner-phone-token')`).split('\n').at(-1));
if (coRefused.status !== 'add_email_required') throw new Error(`phone-only co-owner accept should wait for email: ${JSON.stringify(coRefused)}`);
if (psql(`select accepted_at is null from household.magic_invites where token_hash = 'co-owner-phone-token'`) !== 't') {
  throw new Error('co-owner invite was consumed before email confirmation');
}

psql(`update auth.users set email = 'phone-owner@example.com', email_confirmed_at = now() where id = '${phoneOnly}'`);
const accepted = JSON.parse(asUser(phoneOnly, 'phone-owner@example.com', `select public.accept_owner_invite('owner-phone-token', 'phone-owner@example.com', '9175550166')`).split('\n').at(-1));
if (accepted.status !== 'accepted') throw new Error(`confirmed email should accept: ${JSON.stringify(accepted)}`);

const emailAccepted = JSON.parse(asUser(emailUser, 'owner@example.com', `
  insert into household.magic_invites (token_hash, invite_kind, role_label, invitee_email, invitee_phone, expires_at)
    values ('owner-email-token', 'owner', 'owner', 'owner@example.com', '9175550177', now() + interval '2 days');
  select public.accept_owner_invite('owner-email-token', 'owner@example.com', '9175550177');
`).split('\n').at(-1));
if (emailAccepted.status !== 'accepted') throw new Error(`email-account accept changed: ${JSON.stringify(emailAccepted)}`);

const unconfirmedEmail = '88888888-8888-8888-8888-888888888888';
const phoneJoin = '99999999-9999-9999-9999-999999999999';
const phoneJoinOk = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
psql(`
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    values ('${unconfirmedEmail}', 'legacy@example.com', null, '{}');
  insert into auth.identities (user_id, provider) values ('${unconfirmedEmail}', 'email');
  insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data)
    values ('${phoneJoin}', '19175550188', now(), '{"email":"typed-form@example.com"}');
  insert into auth.identities (user_id, provider) values ('${phoneJoin}', 'phone');
  insert into auth.users (id, phone, phone_confirmed_at, email, email_confirmed_at, raw_user_meta_data)
    values ('${phoneJoinOk}', '19175550189', now(), 'phone-ok@example.com', now(), '{}');
  insert into auth.identities (user_id, provider) values ('${phoneJoinOk}', 'phone'), ('${phoneJoinOk}', 'email');
  update household.homes set name = 'Visit home', address = '1 Visit St' where id = '${home}';
  insert into household.magic_invites (id, token_hash, invite_kind, role_label, home_id, expires_at)
    values
      ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'co-owner-one-tap-phone', 'co_owner', 'co_owner', '${home}', now() + interval '2 days'),
      ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'co-owner-one-tap-ok', 'co_owner', 'co_owner', '${home}', now() + interval '2 days'),
      ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'co-owner-unconfirmed-email', 'co_owner', 'co_owner', '${home}', now() + interval '2 days');
  insert into household.records (home_id, kind, record_id, payload)
    values ('${home}', 'visit', 'visit-1', '{"spId":"sp-visit"}');
  insert into household.confirmations (token_hash, home_id, visit_id, status)
    values
      ('join-phone-token', '${home}', 'visit-1', 'yes'),
      ('join-ok-token', '${home}', 'visit-1', 'yes'),
      ('join-email-token', '${home}', 'visit-1', 'yes');
`);

const unconfirmedAccepted = JSON.parse(asUser(unconfirmedEmail, 'legacy@example.com', `
  insert into household.magic_invites (token_hash, invite_kind, role_label, invitee_email, invitee_phone, expires_at)
    values ('owner-unconfirmed-email-token', 'owner', 'owner', 'legacy@example.com', '9175550188', now() + interval '2 days');
  select public.accept_owner_invite('owner-unconfirmed-email-token', 'legacy@example.com', '9175550188');
`).split('\n').at(-1));
if (unconfirmedAccepted.status !== 'accepted') {
  throw new Error(`email account with unconfirmed email_confirmed_at must still accept: ${JSON.stringify(unconfirmedAccepted)}`);
}

const unconfirmedCo = JSON.parse(asUser(unconfirmedEmail, 'legacy@example.com', `
  select public.accept_co_owner('co-owner-unconfirmed-email');
`).split('\n').at(-1));
if (unconfirmedCo.status !== 'accepted') {
  throw new Error(`unconfirmed email account co-owner accept changed: ${JSON.stringify(unconfirmedCo)}`);
}

const oneTapRefused = JSON.parse(psql(`
  select public.service_accept_co_owner_invite('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '${phoneJoin}');
`).split('\n').at(-1));
if (oneTapRefused.status !== 'add_email_required') {
  throw new Error(`phone-only one-tap co-owner must wait for confirmed email: ${JSON.stringify(oneTapRefused)}`);
}
if (psql(`select accepted_at is null from household.magic_invites where token_hash = 'co-owner-one-tap-phone'`) !== 't') {
  throw new Error('one-tap co-owner invite was consumed before email confirmation');
}
if (psql(`select public.service_user_email_ok('${phoneJoin}')`) !== 'f') {
  throw new Error('typed metadata email must not satisfy service_user_email_ok');
}

const joinRefused = JSON.parse(asUser(phoneJoin, '', `select public.join_confirmed_home('join-phone-token')`).split('\n').at(-1));
if (joinRefused.status !== 'add_email_required') {
  throw new Error(`phone-only join_confirmed_home must wait for confirmed email: ${JSON.stringify(joinRefused)}`);
}
if (psql(`select count(*) from household.memberships where home_id = '${home}' and user_id = '${phoneJoin}'`) !== '0') {
  throw new Error('join_confirmed_home wrote membership before email confirmation');
}

const oneTapAccepted = JSON.parse(psql(`
  select public.service_accept_co_owner_invite('cccccccc-cccc-cccc-cccc-cccccccccccc', '${phoneJoinOk}');
`).split('\n').at(-1));
if (oneTapAccepted.status !== 'accepted') {
  throw new Error(`phone plus confirmed email should accept one-tap co-owner: ${JSON.stringify(oneTapAccepted)}`);
}

const joinAccepted = JSON.parse(asUser(phoneJoinOk, 'phone-ok@example.com', `select public.join_confirmed_home('join-ok-token')`).split('\n').at(-1));
if (joinAccepted.role !== 'provider' || joinAccepted.sp_id !== 'sp-visit') {
  throw new Error(`phone plus confirmed email should join confirmed home: ${JSON.stringify(joinAccepted)}`);
}

const emailJoin = JSON.parse(asUser(unconfirmedEmail, 'legacy@example.com', `select public.join_confirmed_home('join-email-token')`).split('\n').at(-1));
if (emailJoin.role !== 'provider') {
  throw new Error(`email account join_confirmed_home changed: ${JSON.stringify(emailJoin)}`);
}

const emailPlusPhone = '12121212-1212-1212-1212-121212121212';
const joinRequester = '13131313-1313-1313-1313-131313131313';
const joinRequesterOk = '14141414-1414-1414-1414-141414141414';
const relinkPhone = '15151515-1515-1515-1515-151515151515';
const relinkOk = '16161616-1616-1616-1616-161616161616';
psql(`
  insert into auth.users (id, email, email_confirmed_at, phone, phone_confirmed_at, raw_user_meta_data)
    values ('${emailPlusPhone}', 'legacy-phone@example.com', null, '19175550121', now(), '{}');
  insert into auth.identities (user_id, provider) values ('${emailPlusPhone}', 'email'), ('${emailPlusPhone}', 'phone');
  insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data)
    values
      ('${joinRequester}', '19175550131', now(), '{}'),
      ('${relinkPhone}', '19175550151', now(), '{}');
  insert into auth.identities (user_id, provider) values ('${joinRequester}', 'phone'), ('${relinkPhone}', 'phone');
  insert into auth.users (id, phone, phone_confirmed_at, email, email_confirmed_at, raw_user_meta_data)
    values
      ('${joinRequesterOk}', '19175550141', now(), 'join-ok@example.com', now(), '{}'),
      ('${relinkOk}', '19175550161', now(), 'relink-ok@example.com', now(), '{}');
  insert into auth.identities (user_id, provider) values
    ('${joinRequesterOk}', 'phone'), ('${joinRequesterOk}', 'email'),
    ('${relinkOk}', 'phone'), ('${relinkOk}', 'email');
  insert into household.provider_accounts (user_id, share_code, phone_digits, email, profile)
    values
      ('${relinkPhone}', 'share-phone', '9175550151', null, '{}'),
      ('${relinkOk}', 'share-ok', '9175550161', 'relink-ok@example.com', '{}');
  insert into household.records (home_id, kind, record_id, payload)
    values
      ('${home}', 'provider', 'sp-relink-phone', '{"phone":"9175550151"}'),
      ('${home}', 'provider', 'sp-relink-ok', '{"phone":"9175550161","email":"relink-ok@example.com"}');
`);

const emailPhoneAccepted = JSON.parse(asUser(emailPlusPhone, 'legacy-phone@example.com', `
  insert into household.magic_invites (token_hash, invite_kind, role_label, invitee_email, invitee_phone, expires_at)
    values ('owner-email-plus-phone', 'owner', 'owner', 'legacy-phone@example.com', '9175550121', now() + interval '2 days');
  select public.accept_owner_invite('owner-email-plus-phone', 'legacy-phone@example.com', '9175550121');
`).split('\n').at(-1));
if (emailPhoneAccepted.status !== 'accepted') {
  throw new Error(`email account with unconfirmed email plus verified phone must still accept: ${JSON.stringify(emailPhoneAccepted)}`);
}

const joinRequestRefused = JSON.parse(asUser(joinRequester, '', `
  select public.request_join_home('1 Visit St', '', 'City', 'NY', '10001', 'please');
`).split('\n').at(-1));
if (joinRequestRefused.status !== 'add_email_required') {
  throw new Error(`phone-only request_join_home must wait for confirmed email: ${JSON.stringify(joinRequestRefused)}`);
}
if (psql(`select count(*) from household.home_join_requests where requester_id = '${joinRequester}'`) !== '0') {
  throw new Error('request_join_home filed a request before email confirmation');
}

psql(`
  insert into household.home_join_requests (id, home_id, requester_id, note, status, submitted_address)
    values ('17171717-1717-1717-1717-171717171717', '${home}', '${joinRequester}', 'please', 'pending', '1 Visit St');
`);
let approveBlocked = '';
try {
  asUser(owner, 'owner@example.com', `select public.approve_join_request('17171717-1717-1717-1717-171717171717')`);
} catch (caught) {
  approveBlocked = caught instanceof Error ? caught.message : String(caught);
}
if (!approveBlocked.includes('This person needs to add and verify an email before they can join')) {
  throw new Error(`approve_join_request must tell the admin about the missing email: ${approveBlocked}`);
}
if (psql(`select status from household.home_join_requests where id = '17171717-1717-1717-1717-171717171717'`) !== 'pending') {
  throw new Error('approve_join_request closed the request before email confirmation');
}
if (psql(`select count(*) from household.memberships where home_id = '${home}' and user_id = '${joinRequester}'`) !== '0') {
  throw new Error('approve_join_request inserted membership before email confirmation');
}

const joinRequestOk = JSON.parse(asUser(joinRequesterOk, 'join-ok@example.com', `
  select public.request_join_home('1 Visit St', '', 'City', 'NY', '10001', 'please');
`).split('\n').at(-1));
if (joinRequestOk.status !== 'received') {
  throw new Error(`phone plus confirmed email should file a join request: ${JSON.stringify(joinRequestOk)}`);
}
const pendingOk = psql(`select id from household.home_join_requests where requester_id = '${joinRequesterOk}' and status = 'pending'`);
asUser(owner, 'owner@example.com', `select public.approve_join_request('${pendingOk}')`);
if (psql(`select status from household.home_join_requests where id = '${pendingOk}'`) !== 'approved') {
  throw new Error('phone plus confirmed email join request was not approved');
}

let relinkBlocked = '';
try {
  asUser(owner, 'owner@example.com', `select public.relink_provider_account('${home}', 'sp-relink-phone')`);
} catch (caught) {
  relinkBlocked = caught instanceof Error ? caught.message : String(caught);
}
if (!relinkBlocked.includes('This person needs to add and verify an email before they can join')) {
  throw new Error(`relink_provider_account must tell the admin about the missing email: ${relinkBlocked}`);
}
if (psql(`select count(*) from household.memberships where home_id = '${home}' and user_id = '${relinkPhone}'`) !== '0') {
  throw new Error('relink_provider_account restored membership before email confirmation');
}

const relinkAccepted = JSON.parse(asUser(owner, 'owner@example.com', `
  select public.relink_provider_account('${home}', 'sp-relink-ok');
`).split('\n').at(-1));
if (relinkAccepted.linked !== true) {
  throw new Error(`phone plus confirmed email should relink: ${JSON.stringify(relinkAccepted)}`);
}

const linkPhone = '18181818-1818-1818-1818-181818181818';
const linkOk = '19191919-1919-1919-1919-191919191919';
const linkEmail = '20202020-2020-2020-2020-202020202020';
const syncPhone = '21212121-2121-2121-2121-212121212121';
const syncOk = '23232323-2323-2323-2323-232323232323';
const syncEmail = '24242424-2424-2424-2424-242424242424';
const otherHome = '25252525-2525-2525-2525-252525252525';
psql(`
  insert into household.homes (id, name, address, phone) values ('${otherHome}', 'Other home', '2 Visit St', '9175550100');
  insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data) values
    ('${linkPhone}', '19175550181', now(), '{}'),
    ('${syncPhone}', '19175550212', now(), '{}');
  insert into auth.identities (user_id, provider) values ('${linkPhone}', 'phone'), ('${syncPhone}', 'phone');
  insert into auth.users (id, phone, phone_confirmed_at, email, email_confirmed_at, raw_user_meta_data) values
    ('${linkOk}', '19175550191', now(), 'link-ok@example.com', now(), '{}'),
    ('${syncOk}', '19175550232', now(), 'sync-ok@example.com', now(), '{}');
  insert into auth.identities (user_id, provider) values
    ('${linkOk}', 'phone'), ('${linkOk}', 'email'),
    ('${syncOk}', 'phone'), ('${syncOk}', 'email');
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    ('${linkEmail}', 'link-email@example.com', null, '{}'),
    ('${syncEmail}', 'sync-email@example.com', null, '{}');
  insert into auth.identities (user_id, provider) values ('${linkEmail}', 'email'), ('${syncEmail}', 'email');
  insert into household.provider_accounts (user_id, share_code, phone_digits, email, profile) values
    ('${linkPhone}', 'share-link-phone', '9175550181', null, '{}'),
    ('${linkOk}', 'share-link-ok', '9175550191', 'link-ok@example.com', '{}'),
    ('${linkEmail}', 'share-link-email', null, 'link-email@example.com', '{}'),
    ('${syncPhone}', 'share-sync-phone', '9175550212', null, '{}'),
    ('${syncOk}', 'share-sync-ok', '9175550232', 'sync-ok@example.com', '{}'),
    ('${syncEmail}', 'share-sync-email', null, 'sync-email@example.com', '{}');
  insert into household.records (home_id, kind, record_id, payload) values
    ('${home}', 'provider', 'sp-link-phone', '{"phone":"9175550181","notes":"keep"}'),
    ('${home}', 'provider', 'sp-link-ok', '{"phone":"9175550191","email":"link-ok@example.com"}'),
    ('${home}', 'provider', 'sp-link-email', '{"email":"link-email@example.com"}'),
    ('${otherHome}', 'provider', 'sp-sync-phone', '{"phone":"9175550212"}'),
    ('${otherHome}', 'provider', 'sp-sync-ok', '{"phone":"9175550232","email":"sync-ok@example.com"}'),
    ('${otherHome}', 'provider', 'sp-sync-email', '{"email":"sync-email@example.com"}'),
    ('${home}', 'provider', 'sp-profile', '{"phone":"9175550212"}');
  insert into household.memberships (home_id, user_id, role, sp_id) values
    ('${home}', '${syncPhone}', 'provider', 'sp-profile');
`);

const linkBlocked = JSON.parse(asUser(owner, 'owner@example.com', `
  select public.link_provider_account('${home}', 'sp-link-phone');
`).split('\n').at(-1));
if (linkBlocked.status !== 'add_email_required' || linkBlocked.linked !== false) {
  throw new Error(`phone-only link_provider_account must skip membership: ${JSON.stringify(linkBlocked)}`);
}
if (!String(linkBlocked.message || '').includes('This person needs to add and verify an email before they can join')) {
  throw new Error(`link_provider_account must return the admin message: ${JSON.stringify(linkBlocked)}`);
}
if (psql(`select count(*) from household.memberships where home_id = '${home}' and user_id = '${linkPhone}'`) !== '0') {
  throw new Error('link_provider_account joined a phone-only account');
}
if (psql(`select payload->>'notes' from household.records where home_id = '${home}' and record_id = 'sp-link-phone'`) !== 'keep') {
  throw new Error('link_provider_account did not keep the provider record');
}
if (psql(`select count(*) from household.provider_pending_email where home_id = '${home}' and provider_record_id = 'sp-link-phone' and account_user_id = '${linkPhone}'`) !== '1') {
  throw new Error('link_provider_account must record a provider waiting on email');
}
if (psql(`select coalesce(payload->>'accountUserId', '') from household.records where home_id = '${home}' and record_id = 'sp-link-phone'`) !== '') {
  throw new Error('a provider waiting on email must not get accountUserId');
}
if (psql(`select household.provider_access_status('${home}', 'sp-link-phone')`) !== 'pending_email') {
  throw new Error('a provider waiting on email must be pending_email, not no_access');
}
if (psql(`select household.provider_directory_payload('${home}', 'sp-link-phone', payload)->>'directoryHidden' from household.records where home_id = '${home}' and record_id = 'sp-link-phone'`) !== '') {
  throw new Error('a provider waiting on email must stay on the live directory');
}

const linkLater = '30303030-3030-3030-3030-303030303030';
psql(`
  insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data)
    values ('${linkLater}', '19175550303', now(), '{}');
  insert into auth.identities (user_id, provider) values ('${linkLater}', 'phone');
  insert into household.provider_accounts (user_id, share_code, phone_digits, profile)
    values ('${linkLater}', 'share-link-later', '9175550303', '{}');
  insert into household.records (home_id, kind, record_id, payload)
    values ('${home}', 'provider', 'sp-link-later', '{"phone":"9175550303","notes":"later"}');
`);
asUser(owner, 'owner@example.com', `select public.link_provider_account('${home}', 'sp-link-later')`);
if (psql(`select count(*) from household.provider_pending_email where home_id = '${home}' and provider_record_id = 'sp-link-later'`) !== '1') {
  throw new Error('the later-join provider must start with an email-wait row');
}
psql(`
  update auth.users set email = 'link-later@example.com', email_confirmed_at = now() where id = '${linkLater}';
  insert into auth.identities (user_id, provider) values ('${linkLater}', 'email');
  update household.provider_accounts set email = 'link-later@example.com' where user_id = '${linkLater}';
`);
const linkLaterJoined = JSON.parse(asUser(owner, 'owner@example.com', `
  select public.link_provider_account('${home}', 'sp-link-later');
`).split('\n').at(-1));
if (linkLaterJoined.linked !== true) {
  throw new Error(`confirmed email must link the waiting provider: ${JSON.stringify(linkLaterJoined)}`);
}
if (psql(`select count(*) from household.memberships where home_id = '${home}' and user_id = '${linkLater}' and role = 'provider' and sp_id = 'sp-link-later'`) !== '1') {
  throw new Error('link_provider_account must join a waiting provider once email is confirmed');
}
if (psql(`select count(*) from household.provider_pending_email where home_id = '${home}' and provider_record_id = 'sp-link-later'`) !== '0') {
  throw new Error('joining a waiting provider must clear the email-wait row');
}
psql(`insert into household.records (home_id, kind, record_id, payload) values ('${home}', 'provider', 'sp-departed', '{"removedAt":"2026-12-29T00:00:00Z","active":false}')`);
if (psql(`select household.provider_access_status('${home}', 'sp-departed')`) !== 'no_access') {
  throw new Error('a departed provider must stay no_access');
}
if (psql(`select household.provider_directory_payload('${home}', 'sp-departed', payload)->>'directoryHidden' from household.records where home_id = '${home}' and record_id = 'sp-departed'`) !== 'true') {
  throw new Error('a departed provider must stay hidden');
}

const linkJoined = JSON.parse(asUser(owner, 'owner@example.com', `
  select public.link_provider_account('${home}', 'sp-link-ok');
`).split('\n').at(-1));
if (linkJoined.linked !== true) throw new Error(`confirmed phone should link: ${JSON.stringify(linkJoined)}`);
if (psql(`select count(*) from household.provider_pending_email where home_id = '${home}' and provider_record_id = 'sp-link-ok'`) !== '0') {
  throw new Error('a joined provider must not keep the email-wait row');
}

const linkEmailJoined = JSON.parse(asUser(owner, 'owner@example.com', `
  select public.link_provider_account('${home}', 'sp-link-email');
`).split('\n').at(-1));
if (linkEmailJoined.linked !== true) throw new Error(`email account link changed: ${JSON.stringify(linkEmailJoined)}`);

const ensureSkipped = JSON.parse(asUser(syncPhone, '', `
  select public.ensure_provider_account('{"phone":"9175550212"}'::jsonb);
`).split('\n').at(-1));
if (ensureSkipped.ok !== true) throw new Error(`ensure_provider_account should still save: ${JSON.stringify(ensureSkipped)}`);
if (psql(`select count(*) from household.memberships where home_id = '${otherHome}' and user_id = '${syncPhone}'`) !== '0') {
  throw new Error('ensure_provider_account synced a phone-only account');
}

const profileSkipped = JSON.parse(asUser(syncPhone, '', `
  select public.provider_profile_save('${home}', '{"phone":"9175550212","email":"typed@example.com"}'::jsonb);
`).split('\n').at(-1));
if (profileSkipped.ok !== true) throw new Error(`provider_profile_save should still save: ${JSON.stringify(profileSkipped)}`);
if (psql(`select count(*) from household.memberships where home_id = '${otherHome}' and user_id = '${syncPhone}'`) !== '0') {
  throw new Error('provider_profile_save synced a phone-only account');
}

asUser(syncOk, 'sync-ok@example.com', `select public.ensure_provider_account('{"phone":"9175550232","email":"sync-ok@example.com"}'::jsonb)`);
if (psql(`select count(*) from household.memberships where home_id = '${otherHome}' and user_id = '${syncOk}'`) !== '1') {
  throw new Error('confirmed phone should sync into the matching home');
}

asUser(syncEmail, 'sync-email@example.com', `select public.ensure_provider_account('{"email":"sync-email@example.com"}'::jsonb)`);
if (psql(`select count(*) from household.memberships where home_id = '${otherHome}' and user_id = '${syncEmail}'`) !== '1') {
  throw new Error('email account sync changed');
}

psql(`insert into household.provider_pending_email (home_id, provider_record_id, account_user_id) values ('${otherHome}', 'sp-sync-phone', '${syncPhone}')`);
psql(`update auth.users set email = 'sync-phone@example.com', email_confirmed_at = now() where id = '${syncPhone}'`);
psql(`insert into auth.identities (user_id, provider) values ('${syncPhone}', 'email')`);
asUser(syncPhone, 'sync-phone@example.com', `select public.sync_my_provider_homes()`);
if (psql(`select count(*) from household.provider_pending_email where home_id = '${otherHome}' and provider_record_id = 'sp-sync-phone'`) !== '0') {
  throw new Error('sync must clear the email-wait row when the provider joins');
}
if (psql(`select count(*) from household.memberships where home_id = '${otherHome}' and user_id = '${syncPhone}'`) !== '1') {
  throw new Error('sync after email confirmation should join the matching home');
}

const readdPhone = '26262626-2626-2626-2626-262626262626';
psql(`
  insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data)
    values ('${readdPhone}', '19175550262', now(), '{}');
  insert into auth.identities (user_id, provider) values ('${readdPhone}', 'phone');
  insert into household.provider_accounts (user_id, share_code, phone_digits, profile)
    values ('${readdPhone}', 'share-readd', '9175550262', '{}');
  insert into household.records (home_id, kind, record_id, payload)
    values ('${home}', 'provider', 'sp-readd-phone', '{"id":"sp-readd-phone","name":"Readd","phone":"9175550262","removedAt":"2026-12-29T00:00:00Z","active":false}');
`);
const readded = JSON.parse(asUser(owner, 'owner@example.com', `
  select public.readd_home_provider('${home}', '{"id":"sp-readd-phone","name":"Readd","phone":"9175550262","kind":"cleaner","trade":"cleaner"}'::jsonb);
`).split('\n').at(-1));
if (readded.sp_id !== 'sp-readd-phone' || readded.status !== 'pending_email') {
  throw new Error(`readd must keep the departed id and wait for email: ${JSON.stringify(readded)}`);
}
if (psql(`select count(*) from household.provider_pending_email where home_id = '${home}' and provider_record_id = 'sp-readd-phone'`) !== '1') {
  throw new Error('readd_home_provider must record a provider waiting on email');
}
if (psql(`select coalesce(payload->>'accountUserId', '') from household.records where home_id = '${home}' and record_id = 'sp-readd-phone'`) !== '') {
  throw new Error('readd must not write accountUserId before email confirmation');
}
if (psql(`select count(*) from household.magic_invites where home_id = '${home}' and sp_id = 'sp-readd-phone' and revoked_at is null`) !== '1') {
  throw new Error('readd must still create the invite');
}

psql(`
  insert into household.records (home_id, kind, record_id, payload)
    values ('${home}', 'provider', 'sp-readd-left', '{"id":"sp-readd-left","name":"Left Provider","phone":"9175550888","accountUserId":"31313131-3131-3131-3131-313131313131","removedAt":"2026-12-29T00:00:00Z","active":false}');
`);
const readdLeft = JSON.parse(asUser(owner, 'owner@example.com', `
  select public.readd_home_provider('${home}', '{"id":"sp-readd-left","name":"Left Provider","phone":"9175550888","kind":"cleaner","trade":"cleaner"}'::jsonb);
`).split('\n').at(-1));
if (readdLeft.sp_id !== 'sp-readd-left') {
  throw new Error(`readd with no account match must reuse the departed id: ${JSON.stringify(readdLeft)}`);
}
if (psql(`select payload->>'accountUserId' from household.records where home_id = '${home}' and record_id = 'sp-readd-left'`) !== '31313131-3131-3131-3131-313131313131') {
  throw new Error('readd must keep the stored accountUserId when no account matches');
}
psql(`update household.magic_invites set expires_at = now() - interval '1 day' where home_id = '${home}' and sp_id = 'sp-readd-left'`);
if (psql(`select household.provider_access_status('${home}', 'sp-readd-left')`) !== 'left') {
  throw new Error('a readded provider with a stored accountUserId and no membership must stay Left');
}

let ownerWrite = '';
try {
  psql(`
    set role authenticated;
    insert into household.provider_pending_email (home_id, provider_record_id, account_user_id)
      values ('${home}', 'sp-owner-write', '${owner}');
  `);
} catch (caught) {
  ownerWrite = caught instanceof Error ? caught.message : String(caught);
}
if (!/permission denied|row-level security/i.test(ownerWrite)) {
  throw new Error(`an owner must not write provider_pending_email: ${ownerWrite}`);
}

psql(`
  insert into household.records (home_id, kind, record_id, payload) values
    ('${home}', 'provider', 'sp-gail', '{"name":"Gail","active":true}'),
    ('${home}', 'provider', 'sp-remy', '{"name":"Remy","active":true}'),
    ('${home}', 'provider', 'sp-katye', '{"name":"Katye","active":false,"removedAt":"2026-12-29T16:25:07.600Z"}');
  insert into household.provider_memberships (home_id, user_id, sp_id) values
    ('${home}', '${owner}', 'sp-gail'),
    ('${home}', '${provider}', 'sp-remy');
`);
if (psql(`select household.provider_access_status('${home}', 'sp-gail')`) !== 'active') {
  throw new Error('Gail must stay Active');
}
if (psql(`select household.provider_access_status('${home}', 'sp-remy')`) !== 'active') {
  throw new Error('Remy must stay Active');
}
if (psql(`select household.provider_access_status('${home}', 'sp-katye')`) !== 'no_access') {
  throw new Error('Katye must stay no_access');
}
if (psql(`select household.provider_directory_payload('${home}', 'sp-katye', payload)->>'directoryHidden' from household.records where home_id = '${home}' and record_id = 'sp-katye'`) !== 'true') {
  throw new Error('Katye must stay hidden');
}

psql(`
  insert into household.records (home_id, kind, record_id, payload)
    values ('${home}', 'provider', 'sp-contact', '{"phone":"9175550181","notes":"keep"}');
  insert into household.provider_pending_email (home_id, provider_record_id, account_user_id)
    values ('${home}', 'sp-contact', '${linkPhone}');
  update household.records
    set payload = '{"phone":"9175550999","notes":"keep"}'::jsonb
    where home_id = '${home}' and record_id = 'sp-contact';
`);
if (psql(`select count(*) from household.provider_pending_email where home_id = '${home}' and provider_record_id = 'sp-contact'`) !== '0') {
  throw new Error('a save that changes phone or email must clear the email-wait row when the old account no longer matches');
}

psql(`
  insert into household.provider_pending_email (home_id, provider_record_id, account_user_id)
    values ('${home}', 'sp-link-phone', '${linkPhone}')
    on conflict (home_id, provider_record_id) do nothing;
  update household.records
    set payload = payload || '{"removedAt":"2026-12-30T00:00:00Z","active":false}'::jsonb
    where home_id = '${home}' and record_id = 'sp-link-phone';
`);
if (psql(`select count(*) from household.provider_pending_email where home_id = '${home}' and provider_record_id = 'sp-link-phone'`) !== '0') {
  throw new Error('removal must clear the email-wait row');
}
if (psql(`select household.provider_access_status('${home}', 'sp-link-phone')`) !== 'no_access') {
  throw new Error('a removed provider must stay no_access');
}
if (psql(`select household.provider_directory_payload('${home}', 'sp-link-phone', payload)->>'directoryHidden' from household.records where home_id = '${home}' and record_id = 'sp-link-phone'`) !== 'true') {
  throw new Error('a removed provider must stay hidden');
}

const joinHomeUser = '27272727-2727-2727-2727-272727272727';
const joinMagicUser = '28282828-2828-2828-2828-282828282828';
const joinInviteUser = '29292929-2929-2929-2929-292929292929';
psql(`
  insert into auth.users (id, phone, phone_confirmed_at, email, email_confirmed_at, raw_user_meta_data) values
    ('${joinHomeUser}', '19175550272', now(), 'join-home@example.com', now(), '{}'),
    ('${joinMagicUser}', '19175550282', now(), 'join-magic@example.com', now(), '{}'),
    ('${joinInviteUser}', '19175550292', now(), 'join-invite@example.com', now(), '{}');
  insert into auth.identities (user_id, provider) values
    ('${joinHomeUser}', 'phone'), ('${joinHomeUser}', 'email'),
    ('${joinMagicUser}', 'phone'), ('${joinMagicUser}', 'email'),
    ('${joinInviteUser}', 'phone'), ('${joinInviteUser}', 'email');
  insert into household.records (home_id, kind, record_id, payload) values
    ('${home}', 'provider', 'sp-join-home', '{"phone":"9175550272","email":"join-home@example.com"}'),
    ('${home}', 'provider', 'sp-join-magic', '{"phone":"9175550282","email":"join-magic@example.com"}'),
    ('${home}', 'provider', 'sp-join-invite', '{"phone":"9175550292","email":"join-invite@example.com"}'),
    ('${home}', 'visit', 'visit-join', '{"spId":"sp-join-home"}');
  insert into household.provider_pending_email (home_id, provider_record_id, account_user_id) values
    ('${home}', 'sp-join-home', '${joinHomeUser}'),
    ('${home}', 'sp-join-magic', '${joinMagicUser}'),
    ('${home}', 'sp-join-invite', '${joinInviteUser}');
  insert into household.confirmations (token_hash, home_id, visit_id, status)
    values ('join-home-token', '${home}', 'visit-join', 'yes');
  insert into household.magic_invites (token_hash, home_id, invite_kind, role_label, sp_id, invitee_email, invitee_phone, expires_at)
    values ('join-magic-token', '${home}', 'provider', 'cleaner', 'sp-join-magic', 'join-magic@example.com', '9175550282', now() + interval '2 days');
  insert into household.invites (home_id, email, sp_id, created_at)
    values ('${home}', 'join-invite@example.com', 'sp-join-invite', now());
`);
asUser(joinHomeUser, 'join-home@example.com', `select public.join_confirmed_home('join-home-token')`);
if (psql(`select count(*) from household.provider_pending_email where provider_record_id = 'sp-join-home'`) !== '0') {
  throw new Error('join_confirmed_home must clear the email-wait row');
}
asUser(joinMagicUser, 'join-magic@example.com', `select public.accept_magic_invite('join-magic-token', 'join-magic@example.com', '9175550282')`);
if (psql(`select count(*) from household.provider_pending_email where provider_record_id = 'sp-join-magic'`) !== '0') {
  throw new Error('accept_magic_invite must clear the email-wait row');
}
asUser(joinInviteUser, 'join-invite@example.com', `select public.accept_invites()`);
if (psql(`select count(*) from household.provider_pending_email where provider_record_id = 'sp-join-invite'`) !== '0') {
  throw new Error('accept_invites must clear the email-wait row');
}

console.log('phone otp sql tests passed');
