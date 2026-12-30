-- Local stub schema for co-owner QR/link SQL tests. Not applied to the live project.
create extension if not exists pgcrypto;

create schema if not exists auth;
create schema if not exists household;
create schema if not exists extensions;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create table if not exists household.homes (
  id uuid primary key,
  name text not null default 'Home'
);

create table if not exists household.memberships (
  home_id uuid not null references household.homes (id),
  user_id uuid not null,
  role text not null,
  is_owner boolean not null default false,
  sp_id text,
  primary key (home_id, user_id)
);

create table if not exists household.magic_invites (
  id uuid primary key default gen_random_uuid(),
  home_id uuid references household.homes (id),
  token_hash text not null,
  helper_name text not null,
  role_label text not null,
  language text not null default 'en',
  contact text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  accepted_by uuid,
  invite_kind text not null default 'co_owner',
  invitee_email text,
  invitee_phone text,
  delivery text not null,
  constraint magic_invites_delivery_check check (delivery in ('email', 'sms', 'whatsapp', 'qr', 'link')),
  constraint magic_invites_delivery_contact_check check (
    (delivery in ('email', 'sms', 'whatsapp') and contact is not null and length(trim(contact)) > 0)
    or (delivery in ('qr', 'link') and contact is null)
  )
);

create or replace function extensions.gen_random_bytes(p_len integer)
returns bytea
language sql
as $$
  select public.gen_random_bytes(p_len);
$$;

create or replace function household.token_hash(p_token text)
returns text
language sql
immutable
as $$
  select encode(public.digest(convert_to(p_token, 'utf8'), 'sha256'), 'hex');
$$;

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

create or replace function household.caller_is_home_admin(p_home uuid)
returns boolean
language sql
stable
as $$
  select exists (
    select 1
    from household.memberships
    where home_id = p_home
      and user_id = (select auth.uid())
      and ((role = 'customer' and is_owner) or role = 'co_owner')
  );
$$;

create or replace function household.lock_home_for_event_decision(p_home_id uuid)
returns void
language plpgsql
as $$
begin
  perform 1 from household.homes where id = p_home_id for update;
end;
$$;

create or replace function household.lock_invite_contacts(p_email text, p_phone text)
returns void
language plpgsql
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := household.normalize_phone_digits(p_phone);
begin
  if v_email <> '' then
    perform pg_advisory_xact_lock(hashtext('invite-email:' || v_email));
  end if;
  if v_phone <> '' then
    perform pg_advisory_xact_lock(hashtext('invite-phone:' || v_phone));
  end if;
end;
$$;
