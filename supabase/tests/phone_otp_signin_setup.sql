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
  phone text,
  phone_confirmed_at timestamptz,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);

create table if not exists household.homes (
  id uuid primary key,
  phone text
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
  phone_digits text
);

create table if not exists household.magic_invites (
  id uuid primary key default gen_random_uuid(),
  contact text,
  invitee_phone text,
  accepted_by uuid
);

create table if not exists household.records (
  home_id uuid not null,
  kind text not null,
  record_id text not null,
  payload jsonb not null default '{}'::jsonb,
  deleted_at timestamptz,
  primary key (home_id, kind, record_id)
);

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
