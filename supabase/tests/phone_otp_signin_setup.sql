-- Local stub schema for phone OTP matching tests. Not applied to the live project.
create schema if not exists auth;
create schema if not exists household;

do $$ begin
  create role anon;
exception when duplicate_object then null;
end $$;
do $$ begin
  create role authenticated;
exception when duplicate_object then null;
end $$;
do $$ begin
  create role service_role;
exception when duplicate_object then null;
end $$;
do $$ begin
  create role supabase_auth_admin;
exception when duplicate_object then null;
end $$;

create table if not exists auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz,
  phone text,
  phone_confirmed_at timestamptz,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);

create table if not exists auth.identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  provider text not null
);

create table if not exists household.homes (
  id uuid primary key,
  name text,
  address text,
  phone text
);

create table if not exists household.confirmations (
  token_hash text primary key,
  home_id uuid,
  visit_id text,
  status text
);

create table if not exists household.provider_memberships (
  home_id uuid not null,
  user_id uuid not null,
  sp_id text,
  primary key (home_id, user_id)
);

create table if not exists household.home_transfers (
  id uuid primary key,
  home_id uuid,
  from_user uuid,
  to_user uuid,
  to_email text,
  status text
);

create table if not exists household.invites (
  home_id uuid,
  email text,
  sp_id text,
  created_at timestamptz,
  email_sent_at timestamptz,
  email_error text,
  unique (home_id, email)
);

create table if not exists household.provider_access_revocations (
  home_id uuid not null,
  sp_id text not null,
  revoked_at timestamptz,
  reason text,
  primary key (home_id, sp_id)
);

create table if not exists household.home_keys (
  home_id uuid primary key,
  recovery_key text,
  sealed bytea
);

create table if not exists household.home_join_requests (
  id uuid primary key default gen_random_uuid(),
  home_id uuid,
  requester_id uuid,
  note text,
  status text,
  created_at timestamptz default now(),
  decided_at timestamptz,
  decided_by uuid,
  submitted_address text
);

create table if not exists household.memberships (
  home_id uuid not null,
  user_id uuid not null,
  role text not null,
  is_owner boolean not null default false,
  sp_id text,
  primary key (home_id, user_id)
);

create table if not exists household.provider_accounts (
  user_id uuid primary key,
  share_code text,
  phone_digits text,
  email text,
  profile jsonb not null default '{}'::jsonb
);

create table if not exists household.magic_invites (
  id uuid primary key default gen_random_uuid(),
  home_id uuid,
  token_hash text,
  helper_name text,
  role_label text,
  contact text,
  sp_id text,
  invitee_email text,
  invitee_phone text,
  invite_kind text,
  language text,
  created_by uuid,
  delivery text,
  created_at timestamptz default now(),
  accepted_at timestamptz,
  accepted_by uuid,
  revoked_at timestamptz,
  expires_at timestamptz default now() + interval '7 days'
);

create table if not exists household.owner_setup_pending (
  user_id uuid primary key
);

create table if not exists household.provider_invite_sessions (
  id uuid primary key default gen_random_uuid(),
  home_id uuid,
  token text,
  status text,
  expires_at timestamptz,
  profile jsonb,
  provider_user_id uuid,
  captured_at timestamptz
);

create table if not exists household.records (
  home_id uuid not null,
  kind text not null,
  record_id text not null,
  payload jsonb not null default '{}'::jsonb,
  deleted_at timestamptz,
  updated_at timestamptz,
  primary key (home_id, kind, record_id)
);

create schema if not exists extensions;
create or replace function extensions.gen_random_bytes(p_len integer)
returns bytea
language sql
as $$
  select public.gen_random_bytes(p_len);
$$;

grant usage on schema household to authenticated;

create or replace function household.normalize_phone_digits(p_phone text)
returns text
language sql
immutable
as $$
  select case
    when digits = '' then ''
    when char_length(digits) = 11 and left(digits, 1) = '1' then substr(digits, 2)
    else digits
  end
  from (select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as digits) cleaned;
$$;
