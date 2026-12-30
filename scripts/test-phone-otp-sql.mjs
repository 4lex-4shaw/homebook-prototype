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
if (!migration.includes('caller_confirmed_email')) throw new Error('accept path must require a confirmed Auth email');
if (migration.includes("nullif(v_row.invitee_email, '')")) throw new Error('invitee_email must not satisfy the caller email check');

const phoneOnly = '66666666-6666-6666-6666-666666666666';
const emailUser = '77777777-7777-7777-7777-777777777777';
psql(`
  insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data)
    values ('${phoneOnly}', '19175550166', now(), '{}');
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    values ('${emailUser}', 'owner@example.com', now(), '{}');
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

console.log('phone otp sql tests passed');
