-- Phone OTP sign-in: match a verified number to one existing account, and
-- refuse a second Auth user when that number is already stored.
-- Apply after 20261230211855. If 20261230213000_hide_departed_providers is
-- applied first, this file still sorts after it.
-- Do not apply this from the coding agent against production in this change.

create or replace function household.normalize_phone_e164(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when digits = '' then ''
    when char_length(digits) < 10 or char_length(digits) > 15 then ''
    when char_length(digits) = 10 then '+1' || digits
    when char_length(digits) = 11 and left(digits, 1) = '1' then '+' || digits
    else '+' || digits
  end
  from (select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as digits) cleaned;
$$;

revoke all on function household.normalize_phone_e164(text) from public, anon, authenticated;

create or replace function household.phone_signin_user_ids(p_phone text)
returns table(user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with wanted as (
    select nullif(household.normalize_phone_digits(p_phone), '') as digits
  )
  select distinct matched.user_id
  from wanted
  join lateral (
    select u.id as user_id
    from auth.users u
    where wanted.digits is not null
      and household.normalize_phone_digits(u.phone) = wanted.digits
    union
    select u.id
    from auth.users u
    where wanted.digits is not null
      and household.normalize_phone_digits(u.raw_user_meta_data ->> 'phone') = wanted.digits
    union
    select a.user_id
    from household.provider_accounts a
    where wanted.digits is not null
      and a.phone_digits = wanted.digits
    union
    select i.accepted_by
    from household.magic_invites i
    where wanted.digits is not null
      and i.accepted_by is not null
      and (
        household.normalize_phone_digits(i.invitee_phone) = wanted.digits
        or (
          position('@' in coalesce(i.contact, '')) = 0
          and household.normalize_phone_digits(i.contact) = wanted.digits
        )
      )
    union
    select m.user_id
    from household.memberships m
    join household.homes h on h.id = m.home_id
    where wanted.digits is not null
      and (coalesce(m.is_owner, false) or m.role in ('customer', 'co_owner'))
      and household.normalize_phone_digits(h.phone) = wanted.digits
    union
    select m.user_id
    from household.memberships m
    join household.records r
      on r.home_id = m.home_id
     and r.kind = 'provider'
     and r.record_id = m.sp_id
     and r.deleted_at is null
    where wanted.digits is not null
      and m.role = 'provider'
      and household.normalize_phone_digits(r.payload ->> 'phone') = wanted.digits
  ) matched on true
  where matched.user_id is not null;
$$;

revoke all on function household.phone_signin_user_ids(text) from public, anon, authenticated;

create or replace function household.phone_signin_decision(p_phone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_digits text := nullif(household.normalize_phone_digits(p_phone), '');
  v_e164 text := nullif(household.normalize_phone_e164(p_phone), '');
  v_ids uuid[];
  v_auth uuid;
  v_target uuid;
  v_target_phone text;
begin
  if v_digits is null or v_e164 is null then
    return jsonb_build_object('decision', 'invalid');
  end if;

  select u.id
    into v_auth
  from auth.users u
  where household.normalize_phone_digits(u.phone) = v_digits
  limit 2;

  if v_auth is not null then
    if (
      select count(*) from auth.users u
      where household.normalize_phone_digits(u.phone) = v_digits
    ) > 1 then
      return jsonb_build_object('decision', 'ambiguous');
    end if;
    return jsonb_build_object('decision', 'existing_auth', 'user_id', v_auth, 'e164', v_e164);
  end if;

  select coalesce(array_agg(user_id), '{}')
    into v_ids
  from household.phone_signin_user_ids(p_phone);

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return jsonb_build_object('decision', 'create', 'e164', v_e164);
  end if;

  if array_length(v_ids, 1) > 1 then
    return jsonb_build_object('decision', 'ambiguous');
  end if;

  v_target := v_ids[1];
  select nullif(household.normalize_phone_digits(u.phone), '')
    into v_target_phone
  from auth.users u
  where u.id = v_target;

  if v_target_phone is not null and v_target_phone <> v_digits then
    return jsonb_build_object('decision', 'ambiguous');
  end if;

  return jsonb_build_object('decision', 'attach', 'user_id', v_target, 'e164', v_e164);
end;
$$;

revoke all on function household.phone_signin_decision(text) from public, anon, authenticated;
grant execute on function household.phone_signin_decision(text) to service_role;

create table if not exists household.phone_otp_prepare (
  id bigint generated always as identity primary key,
  phone_digits text not null,
  requested_at timestamptz not null default now()
);

alter table household.phone_otp_prepare enable row level security;
revoke all on table household.phone_otp_prepare from public, anon, authenticated;
grant select, insert, delete on table household.phone_otp_prepare to service_role;
grant usage, select on sequence household.phone_otp_prepare_id_seq to service_role;

create index if not exists phone_otp_prepare_digits_requested_idx
  on household.phone_otp_prepare (phone_digits, requested_at desc);

create or replace function household.phone_otp_prepare_allowed(p_phone text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_digits text := nullif(household.normalize_phone_digits(p_phone), '');
  v_recent integer;
begin
  if v_digits is null then
    return false;
  end if;
  delete from household.phone_otp_prepare
  where requested_at < now() - interval '1 day';
  select count(*)
    into v_recent
  from household.phone_otp_prepare
  where phone_digits = v_digits
    and requested_at > now() - interval '10 minutes';
  if v_recent >= 5 then
    return false;
  end if;
  insert into household.phone_otp_prepare (phone_digits) values (v_digits);
  return true;
end;
$$;

revoke all on function household.phone_otp_prepare_allowed(text) from public, anon, authenticated;
grant execute on function household.phone_otp_prepare_allowed(text) to service_role;

create or replace function household.before_user_created_phone_guard(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_phone text := coalesce(event -> 'user' ->> 'phone', '');
  v_decision jsonb;
  v_kind text;
begin
  if nullif(household.normalize_phone_digits(v_phone), '') is null then
    return '{}'::jsonb;
  end if;
  v_decision := household.phone_signin_decision(v_phone);
  v_kind := v_decision ->> 'decision';
  if v_kind in ('attach', 'existing_auth', 'ambiguous') then
    return jsonb_build_object(
      'error', jsonb_build_object(
        'http_code', 400,
        'message', 'Sign in with email, then add this phone in Account settings.'
      )
    );
  end if;
  return '{}'::jsonb;
end;
$$;

revoke all on function household.before_user_created_phone_guard(jsonb) from public, anon, authenticated;
grant execute on function household.before_user_created_phone_guard(jsonb) to supabase_auth_admin;
grant usage on schema household to supabase_auth_admin;

-- PostgREST exposes public, not household. These wrappers stay service-role only.
create or replace function public.phone_signin_decision(p_phone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select household.phone_signin_decision(p_phone);
$$;

create or replace function public.phone_otp_prepare_allowed(p_phone text)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select household.phone_otp_prepare_allowed(p_phone);
$$;

revoke all on function public.phone_signin_decision(text) from public, anon, authenticated;
revoke all on function public.phone_otp_prepare_allowed(text) from public, anon, authenticated;
grant execute on function public.phone_signin_decision(text) to service_role;
grant execute on function public.phone_otp_prepare_allowed(text) to service_role;
