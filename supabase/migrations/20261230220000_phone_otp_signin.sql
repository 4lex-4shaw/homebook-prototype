-- Phone OTP sign-in: only a phone the user verified in Auth can sign in.
-- Stored phones (metadata, invites, home phones, provider records) never attach
-- automatically. If a stored phone matches an existing account, Before User
-- Created blocks a second Auth user.
-- Apply after live 20261230213959_hide_departed_providers.
-- This file sorts after that version. Do not apply it from this pull request.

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

create or replace function household.caller_verified_auth_phone()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select nullif(household.normalize_phone_digits(u.phone), '')
      from auth.users u
      where u.id = (select auth.uid())
        and u.phone_confirmed_at is not null
    ),
    ''
  );
$$;

revoke all on function household.caller_verified_auth_phone() from public, anon, authenticated;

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
begin
  if v_digits is null or v_e164 is null then
    return jsonb_build_object('decision', 'invalid');
  end if;

  select u.id
    into v_auth
  from auth.users u
  where household.normalize_phone_digits(u.phone) = v_digits
    and u.phone_confirmed_at is not null
  limit 2;

  if v_auth is not null then
    if (
      select count(*) from auth.users u
      where household.normalize_phone_digits(u.phone) = v_digits
        and u.phone_confirmed_at is not null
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

  return jsonb_build_object('decision', 'blocked');
end;
$$;

revoke all on function household.phone_signin_decision(text) from public, anon, authenticated;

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
  if v_kind in ('blocked', 'existing_auth', 'ambiguous') then
    return jsonb_build_object(
      'error', jsonb_build_object(
        'http_code', 400,
        'message', 'This number is linked to an existing Homebook account. Sign in with email, then add this phone in Account settings.'
      )
    );
  end if;
  return '{}'::jsonb;
end;
$$;

revoke all on function household.before_user_created_phone_guard(jsonb) from public, anon, authenticated;
grant execute on function household.before_user_created_phone_guard(jsonb) to supabase_auth_admin;
grant usage on schema household to supabase_auth_admin;

create or replace function household.caller_confirmed_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select nullif(household.normalize_email(u.email), '')
      from auth.users u
      where u.id = (select auth.uid())
        and u.email is not null
        and u.email_confirmed_at is not null
    ),
    ''
  );
$$;

revoke all on function household.caller_confirmed_email() from public, anon, authenticated;

-- Email accounts (auth.users.phone IS NULL) keep today's behavior, including
-- rows whose email_confirmed_at is still null. Phone accounts must have a
-- confirmed Auth email. Form-typed or metadata emails never satisfy this.
create or replace function household.account_email_ok(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select
        u.phone is null
        or (
          nullif(household.normalize_email(u.email), '') is not null
          and u.email_confirmed_at is not null
        )
      from auth.users u
      where u.id = p_user_id
    ),
    false
  );
$$;

revoke all on function household.account_email_ok(uuid) from public, anon, authenticated;

create or replace function household.caller_email_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select household.account_email_ok((select auth.uid()));
$$;

revoke all on function household.caller_email_ok() from public, anon, authenticated;

create or replace function public.service_user_email_ok(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select household.account_email_ok(p_user_id);
$$;

revoke all on function public.service_user_email_ok(uuid) from public, anon, authenticated;
grant execute on function public.service_user_email_ok(uuid) to service_role;

create or replace function household.add_email_required_result()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'ok', false,
    'status', 'add_email_required',
    'message', 'Add and verify an email address.'
  );
$$;

revoke all on function household.add_email_required_result() from public, anon, authenticated;

create or replace function household.require_invite_contacts(p_email text, p_phone text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  perform household.require_signup_contacts(p_email, p_phone);
end;
$$;

revoke all on function household.require_invite_contacts(text, text) from public, anon, authenticated;

-- Rebuilt from live pg_get_functiondef after 20261230213959.
create or replace function public.accept_magic_invite(p_token text, p_email text default '', p_phone text default '')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
  v_row household.magic_invites;
  v_member household.memberships;
  v_provider_sp text;
  v_account household.provider_accounts;
  v_email text;
  v_phone text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_email_ok() then
    return household.add_email_required_result();
  end if;
  if p_token is null or length(trim(p_token)) < 8 then
    raise exception 'invite ended';
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
    and revoked_at is null
    and expires_at > now();
  if not found then
    raise exception 'invite ended';
  end if;
  if v_row.invite_kind = 'owner' or v_row.role_label = 'owner' then
    return public.accept_owner_invite(p_token, p_email, p_phone);
  end if;
  if v_row.invite_kind = 'provider' and v_row.home_id is null then
    return public.accept_unattached_provider_invite(p_token, p_email, p_phone);
  end if;
  v_home := v_row.home_id;
  if v_home is null then
    raise exception 'invite ended';
  end if;
  perform household.lock_home_for_event_decision(v_home);
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
    and home_id = v_home
    and revoked_at is null
    and expires_at > now()
  for update;
  if not found then
    raise exception 'invite ended';
  end if;
  if v_row.role_label = 'co_owner' then
    raise exception 'sign in first';
  end if;
  if v_row.sp_id is not null and household.provider_is_removed(v_row.home_id, v_row.sp_id) then
    raise exception 'invite ended';
  end if;
  if v_row.sp_id is not null
     and not household.provider_invite_is_current(v_row.home_id, v_row.sp_id, v_row.created_at) then
    raise exception 'invite ended';
  end if;

  select * into v_account from household.provider_accounts where user_id = v_uid;
  v_email := coalesce(
    nullif(household.normalize_email(p_email), ''),
    nullif(household.caller_confirmed_email(), ''),
    nullif(household.normalize_email(auth.jwt() ->> 'email'), ''),
    nullif(v_account.email, ''),
    ''
  );
  v_phone := coalesce(
    nullif(household.normalize_phone_digits(p_phone), ''),
    nullif(household.caller_verified_auth_phone(), ''),
    nullif(household.normalize_phone_digits(auth.jwt() -> 'user_metadata' ->> 'phone'), ''),
    nullif(v_account.phone_digits, ''),
    ''
  );
  perform household.require_invite_contacts(v_email, v_phone);

  select * into v_member
  from household.memberships
  where home_id = v_row.home_id
    and user_id = v_uid;
  v_provider_sp := household.provider_sp_id(v_row.home_id, v_uid);

  if v_row.accepted_at is not null
     and v_row.accepted_by is distinct from v_uid
     and not (
       v_provider_sp is not null
       and (v_row.sp_id is null or v_provider_sp is not distinct from v_row.sp_id)
     ) then
    raise exception 'invite ended';
  end if;

  if v_row.sp_id is not null
     and household.provider_departure_at(v_row.home_id, v_row.sp_id) is not null
     and household.provider_invite_is_current(v_row.home_id, v_row.sp_id, v_row.created_at) then
    perform household.clear_provider_departure(v_row.home_id, v_row.sp_id);
  end if;

  if v_row.sp_id is not null then
    delete from household.provider_access_revocations
    where home_id = v_row.home_id
      and sp_id = v_row.sp_id;
  end if;

  perform household.remember_provider_role(v_row.home_id, v_uid, v_row.sp_id);

  update household.magic_invites
  set accepted_at = coalesce(accepted_at, now()),
      accepted_by = coalesce(accepted_by, v_uid)
  where home_id = v_row.home_id
    and revoked_at is null
    and role_label is distinct from 'co_owner'
    and invite_kind = 'provider'
    and (
      id = v_row.id
      or (v_row.contact is not null and contact is not null and lower(contact) = lower(v_row.contact))
      or (v_row.sp_id is not null and sp_id = v_row.sp_id)
    );

  if household.provider_sp_id(v_row.home_id, v_uid) is null
     or (v_row.sp_id is not null and household.provider_sp_id(v_row.home_id, v_uid) is distinct from v_row.sp_id) then
    raise exception 'provider join failed';
  end if;

  perform household.upsert_provider_account(
    v_uid,
    v_phone,
    v_email,
    jsonb_build_object('email', v_email, 'phone', v_phone)
  );
  perform household.ensure_account_from_membership(v_uid);

  return jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'home_id', v_row.home_id,
    'sp_id', v_row.sp_id
  );
end;
$function$;

create or replace function public.accept_owner_invite(p_token text, p_email text default '', p_phone text default '')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
  v_email text;
  v_phone text;
  v_self_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_email_ok() then
    return household.add_email_required_result();
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token);
  if not found
     or v_row.invite_kind is distinct from 'owner' then
    raise exception 'invite ended';
  end if;
  v_email := coalesce(
    nullif(household.normalize_email(p_email), ''),
    nullif(household.normalize_email(v_self_email), ''),
    nullif(household.caller_confirmed_email(), ''),
    ''
  );
  v_phone := coalesce(
    nullif(household.normalize_phone_digits(p_phone), ''),
    nullif(household.caller_verified_auth_phone(), ''),
    nullif(v_row.invitee_phone, ''),
    ''
  );
  perform household.require_invite_contacts(v_email, v_phone);
  perform household.lock_invite_contacts(v_email, v_phone);
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
  for update;
  if not found
     or v_row.invite_kind is distinct from 'owner'
     or v_row.revoked_at is not null
     or v_row.expires_at <= now() then
    raise exception 'invite ended';
  end if;
  if v_row.invitee_email is not null and v_email is distinct from v_row.invitee_email then
    raise exception 'Sign in with the invited email address.';
  end if;
  if v_row.accepted_at is not null then
    if v_row.accepted_by is not distinct from v_uid then
      if not household.caller_owns_home() then
        insert into household.owner_setup_pending (user_id)
        values (v_uid)
        on conflict (user_id) do nothing;
      end if;
      return jsonb_build_object(
        'ok', true,
        'status', 'accepted',
        'invite_kind', 'owner',
        'home_id', null,
        'needs_owner_setup', not household.caller_owns_home()
      );
    end if;
    raise exception 'invite ended';
  end if;
  update household.magic_invites
  set accepted_at = now(),
      accepted_by = v_uid
  where id = v_row.id
    and accepted_at is null
    and revoked_at is null;
  if not found then
    raise exception 'invite ended';
  end if;
  perform household.close_sibling_account_invites(v_row.id, 'owner', v_email, v_phone);
  if not household.caller_owns_home() then
    insert into household.owner_setup_pending (user_id)
    values (v_uid)
    on conflict (user_id) do nothing;
  end if;
  return jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'invite_kind', 'owner',
    'home_id', null,
    'needs_owner_setup', not household.caller_owns_home()
  );
end;
$function$;

create or replace function public.accept_unattached_provider_invite(p_token text, p_email text default '', p_phone text default '')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
  v_account household.provider_accounts;
  v_email text;
  v_phone text;
  v_trade_id text;
  v_existing_trade text;
  v_kinds jsonb;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_email_ok() then
    return household.add_email_required_result();
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token);
  if not found
     or v_row.invite_kind is distinct from 'provider'
     or v_row.home_id is not null then
    raise exception 'invite ended';
  end if;

  select * into v_account from household.provider_accounts where user_id = v_uid;
  v_email := coalesce(
    nullif(household.normalize_email(p_email), ''),
    nullif(household.normalize_email(auth.jwt() ->> 'email'), ''),
    nullif(household.caller_confirmed_email(), ''),
    nullif(v_account.email, ''),
    ''
  );
  v_phone := coalesce(
    nullif(household.normalize_phone_digits(p_phone), ''),
    nullif(household.caller_verified_auth_phone(), ''),
    nullif(v_account.phone_digits, ''),
    nullif(v_row.invitee_phone, ''),
    ''
  );
  perform household.require_invite_contacts(v_email, v_phone);
  perform household.lock_invite_contacts(v_email, v_phone);
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
  for update;
  if not found
     or v_row.invite_kind is distinct from 'provider'
     or v_row.home_id is not null
     or v_row.revoked_at is not null
     or v_row.expires_at <= now() then
    raise exception 'invite ended';
  end if;
  select * into v_account from household.provider_accounts where user_id = v_uid;

  if v_row.accepted_at is not null then
    if v_row.accepted_by is not distinct from v_uid then
      return jsonb_build_object(
        'ok', true,
        'status', 'accepted',
        'invite_kind', 'provider',
        'home_id', null,
        'role_label', v_row.role_label,
        'trade', household.invite_trade_id(v_row.role_label)
      );
    end if;
    raise exception 'invite ended';
  end if;

  v_trade_id := household.invite_trade_id(v_row.role_label);
  if v_trade_id is null then
    raise exception 'Choose a provider type.';
  end if;
  v_existing_trade := household.invite_trade_id(coalesce(v_account.profile ->> 'trade', v_account.profile ->> 'kind', ''));
  v_kinds := coalesce(v_account.profile -> 'kinds', '[]'::jsonb);
  if jsonb_typeof(v_kinds) is distinct from 'array' then
    v_kinds := '[]'::jsonb;
  end if;
  if v_existing_trade is not null and not (v_kinds ? v_existing_trade) then
    v_kinds := v_kinds || jsonb_build_array(v_existing_trade);
  end if;
  if not (v_kinds ? v_trade_id) then
    v_kinds := v_kinds || jsonb_build_array(v_trade_id);
  end if;

  perform household.upsert_provider_account(
    v_uid,
    v_phone,
    v_email,
    jsonb_build_object(
      'email', v_email,
      'phone', v_phone,
      'trade', coalesce(v_existing_trade, v_trade_id),
      'kind', coalesce(v_existing_trade, v_trade_id),
      'kinds', v_kinds
    )
  );

  update household.magic_invites
  set accepted_at = now(),
      accepted_by = v_uid
  where id = v_row.id
    and accepted_at is null
    and revoked_at is null;
  if not found then
    raise exception 'invite ended';
  end if;
  perform household.close_sibling_account_invites(v_row.id, 'provider', v_email, v_phone);

  return jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'invite_kind', 'provider',
    'home_id', null,
    'role_label', v_row.role_label,
    'trade', v_trade_id
  );
end;
$function$;

create or replace function public.capture_provider_invite_session(p_token text, p_profile jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_token text := lower(btrim(coalesce(p_token, '')));
  v_row household.provider_invite_sessions;
  v_account household.provider_accounts;
  v_profile jsonb;
  v_phone text;
  v_email text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_email_ok() then
    return household.add_email_required_result();
  end if;
  if v_token = '' or v_token !~ '^[a-z0-9]{24,80}$' then
    raise exception 'invalid invite';
  end if;
  perform household.hit_limit('provider-invite-capture:' || v_uid::text, 40, interval '1 hour');
  perform household.expire_provider_invite_sessions();
  select * into v_row from household.provider_invite_sessions where token = v_token for update;
  if not found then
    raise exception 'invalid invite';
  end if;
  if v_row.status = 'expired' or v_row.expires_at <= now() then
    update household.provider_invite_sessions set status = 'expired' where id = v_row.id;
    raise exception 'This invite QR has expired.';
  end if;
  if v_row.status <> 'open' then
    raise exception 'This invite QR was already used.';
  end if;
  if household.caller_is_home_admin(v_row.home_id) and not exists (
    select 1 from household.provider_memberships where user_id = v_uid
    union
    select 1 from household.memberships where user_id = v_uid and role = 'provider'
  ) then
    raise exception 'Open this QR on the provider’s device.';
  end if;

  v_account := household.ensure_account_from_membership(v_uid);
  v_phone := coalesce(nullif(p_profile->>'phone', ''), nullif(household.caller_verified_auth_phone(), ''), v_account.phone_digits, '');
  v_email := coalesce(nullif(p_profile->>'email', ''), nullif(household.caller_confirmed_email(), ''), v_account.email, auth.jwt() ->> 'email', '');
  perform household.require_invite_contacts(v_email, v_phone);
  v_account := household.upsert_provider_account(
    v_uid,
    v_phone,
    v_email,
    household.provider_share_profile(coalesce(v_account.profile, '{}'::jsonb) || coalesce(p_profile, '{}'::jsonb))
  );
  v_profile := household.provider_share_profile(
    coalesce(v_account.profile, '{}'::jsonb)
    || jsonb_build_object(
      'phone', coalesce(nullif(v_account.phone_digits, ''), v_phone),
      'email', coalesce(nullif(v_account.email, ''), v_email)
    )
  );
  if coalesce(v_profile->>'name', '') = '' then
    raise exception 'Add your name on your Provider profile, then scan again.';
  end if;
  if not household.signup_phone_ok(v_profile->>'phone') then
    raise exception 'Add both a valid email address and a valid phone number on your Provider profile, then scan again.';
  end if;
  if not household.signup_email_ok(v_profile->>'email') then
    raise exception 'Add both a valid email address and a valid phone number on your Provider profile, then scan again.';
  end if;

  update household.provider_invite_sessions
  set status = 'captured',
      profile = v_profile,
      provider_user_id = v_uid,
      captured_at = now()
  where id = v_row.id
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'status', v_row.status,
    'home_id', v_row.home_id,
    'profile', v_profile
  );
end;
$function$;

-- Rebuilt from live accept_co_owner after 20261230213959. Email gate runs before the invite is locked or consumed.
create or replace function public.accept_co_owner(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
  v_member household.memberships;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_email_ok() then
    return household.add_email_required_result();
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
    and role_label = 'co_owner'
    and invite_kind = 'co_owner'
    and revoked_at is null
    and expires_at > now();
  if not found or v_row.home_id is null then
    raise exception 'invite ended';
  end if;
  perform household.lock_home_for_event_decision(v_row.home_id);
  select * into v_row
  from household.magic_invites
  where id = v_row.id
  for update;
  if not found
     or v_row.revoked_at is not null
     or v_row.expires_at <= now()
     or v_row.role_label is distinct from 'co_owner' then
    raise exception 'invite ended';
  end if;

  select * into v_member
  from household.memberships
  where home_id = v_row.home_id
    and user_id = v_uid;

  if v_row.accepted_at is not null then
    if v_row.accepted_by is not distinct from v_uid
      or (v_member.user_id is not null and v_member.role = 'co_owner') then
      return jsonb_build_object('home_id', v_row.home_id, 'role', 'co_owner', 'status', 'accepted');
    end if;
    raise exception 'invite ended';
  end if;

  insert into household.memberships (home_id, user_id, role, is_owner)
  values (v_row.home_id, v_uid, 'co_owner', false)
  on conflict (home_id, user_id) do update
    set role = 'co_owner', is_owner = false, sp_id = null
    where household.memberships.role is distinct from 'customer' or household.memberships.is_owner = false;

  update household.magic_invites
  set accepted_at = now(),
      accepted_by = v_uid
  where id = v_row.id
    and accepted_at is null
    and revoked_at is null;

  if not found then
    raise exception 'invite ended';
  end if;

  return jsonb_build_object('home_id', v_row.home_id, 'role', 'co_owner', 'status', 'accepted');
end;
$function$;

-- Rebuilt from live pg_get_functiondef. Service role has no auth.uid(), so the
-- joining user is checked with account_email_ok. Typed form emails never count.
create or replace function public.service_accept_co_owner_invite(p_invite_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_row household.magic_invites;
  v_member household.memberships;
begin
  if p_invite_id is null or p_user_id is null then
    raise exception 'invite ended';
  end if;
  if not household.account_email_ok(p_user_id) then
    return household.add_email_required_result();
  end if;
  select * into v_row
  from household.magic_invites
  where id = p_invite_id;
  if not found
    or v_row.role_label is distinct from 'co_owner'
    or v_row.invite_kind is distinct from 'co_owner'
    or v_row.home_id is null
    or v_row.revoked_at is not null
    or v_row.expires_at <= now() then
    raise exception 'invite ended';
  end if;

  perform household.lock_home_for_event_decision(v_row.home_id);
  select * into v_row
  from household.magic_invites
  where id = p_invite_id
  for update;
  if not found
    or v_row.role_label is distinct from 'co_owner'
    or v_row.invite_kind is distinct from 'co_owner'
    or v_row.home_id is null
    or v_row.revoked_at is not null
    or v_row.expires_at <= now() then
    raise exception 'invite ended';
  end if;

  select * into v_member
  from household.memberships
  where home_id = v_row.home_id
    and user_id = p_user_id;

  if v_member.user_id is not null and v_member.role = 'customer' and v_member.is_owner then
    raise exception 'invite is for the invited co-owner';
  end if;

  if v_row.accepted_at is not null then
    if v_row.accepted_by is distinct from p_user_id
      and (v_member.user_id is null or v_member.role is distinct from 'co_owner') then
      raise exception 'invite used';
    end if;
  end if;

  if v_member.user_id is not null and v_member.role = 'provider' and v_member.sp_id is not null then
    insert into household.provider_memberships (home_id, user_id, sp_id)
    values (v_row.home_id, p_user_id, v_member.sp_id)
    on conflict (home_id, user_id) do update
      set sp_id = excluded.sp_id;
  end if;

  insert into household.memberships (home_id, user_id, role, is_owner)
  values (v_row.home_id, p_user_id, 'co_owner', false)
  on conflict (home_id, user_id) do update
    set role = 'co_owner', is_owner = false, sp_id = null
    where household.memberships.role is distinct from 'customer'
       or household.memberships.is_owner = false;

  update household.magic_invites
  set accepted_at = coalesce(accepted_at, now()),
      accepted_by = coalesce(accepted_by, p_user_id)
  where id = v_row.id
    and accepted_at is null
    and revoked_at is null;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'home_id', v_row.home_id,
    'role', 'co_owner',
    'already_accepted', v_row.accepted_at is not null
  );
end;
$function$;

revoke all on function public.service_accept_co_owner_invite(uuid, uuid) from public, anon, authenticated;
grant execute on function public.service_accept_co_owner_invite(uuid, uuid) to service_role;

-- Rebuilt from live pg_get_functiondef.
create or replace function public.join_confirmed_home(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row household.confirmations;
  v_home household.homes;
  v_sp text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_email_ok() then
    return household.add_email_required_result();
  end if;
  perform household.hit_limit('join:' || v_uid::text, 30, interval '1 hour');
  select * into v_row
  from household.confirmations
  where token_hash = household.token_hash(p_token);
  if not found or v_row.status <> 'yes' then
    raise exception 'confirmation not found';
  end if;
  select * into v_home from household.homes where id = v_row.home_id;
  if not found then
    raise exception 'home not found';
  end if;
  if exists (
    select 1 from household.memberships
    where home_id = v_home.id and user_id = v_uid and role = 'customer'
  ) then
    return pg_catalog.jsonb_build_object(
      'role', 'customer',
      'id', v_home.id,
      'name', v_home.name,
      'address', v_home.address,
      'phone', v_home.phone,
      'sp_id', null
    );
  end if;
  select payload->>'spId' into v_sp
  from household.records
  where home_id = v_home.id and kind = 'visit' and record_id = v_row.visit_id;
  if v_sp is null or v_sp = '' then
    select payload->>'providerId' into v_sp
    from household.records
    where home_id = v_home.id and kind = 'appointment' and record_id = v_row.visit_id;
  end if;
  if v_sp is null or v_sp !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'provider not found';
  end if;
  insert into household.memberships (home_id, user_id, role, sp_id)
  values (v_home.id, v_uid, 'provider', v_sp)
  on conflict (home_id, user_id) do update
    set sp_id = coalesce(household.memberships.sp_id, excluded.sp_id)
    where household.memberships.role = 'provider';
  return pg_catalog.jsonb_build_object(
    'role', 'provider',
    'id', v_home.id,
    'name', v_home.name,
    'address', v_home.address,
    'phone', v_home.phone,
    'sp_id', v_sp
  );
end;
$function$;

revoke all on function public.join_confirmed_home(text) from public, anon;
grant execute on function public.join_confirmed_home(text) to authenticated;

-- Rebuilt from live pg_get_functiondef. Caller join paths use the same helper.
create or replace function public.claim_home(p_key text)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_home_id uuid;
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_phone text;
  v_already boolean := false;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_email_ok() then
    raise exception 'add_email_required';
  end if;
  perform household.hit_limit('claim:' || v_uid::text, 30, interval '1 hour');
  select id, phone into v_home_id, v_phone
  from household.homes
  where key_hash = household.key_hash(p_key);
  if v_home_id is null then
    raise exception 'home not found';
  end if;
  v_already := exists (
    select 1 from household.memberships
    where home_id = v_home_id and user_id = v_uid and role = 'customer'
  );
  if not v_already then
    if exists (
      select 1 from household.memberships
      where home_id = v_home_id and role = 'customer'
    ) then
      raise exception 'this home already belongs to an account';
    end if;
    if exists (
      select 1 from household.memberships
      where home_id = v_home_id and user_id = v_uid and role = 'provider'
    ) then
      raise exception 'not allowed';
    end if;
    if household.address_is_owned((select address_key from household.homes where id = v_home_id), v_home_id) then
      raise exception 'address_owned';
    end if;
    perform household.require_signup_contacts(v_email, coalesce(v_phone, ''));
  end if;
  insert into household.memberships (home_id, user_id, role)
  values (v_home_id, v_uid, 'customer')
  on conflict (home_id, user_id) do nothing;
  insert into household.home_keys (home_id, recovery_key, sealed)
  values (
    v_home_id,
    '',
    extensions.pgp_sym_encrypt(p_key, household.recovery_secret())
  )
  on conflict (home_id) do update
    set
      sealed = coalesce(household.home_keys.sealed, excluded.sealed),
      recovery_key = ''
    where household.home_keys.sealed is null;
  return v_home_id;
end;
$function$;

create or replace function public.accept_home_transfer(p_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_row household.home_transfers;
  v_key text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_email_ok() then
    raise exception 'add_email_required';
  end if;
  perform household.hit_limit('transfer-accept:' || v_uid::text, 10, interval '1 hour');
  select * into v_row
  from household.home_transfers
  where id = p_id
    and status = 'pending'
    and (
      to_user = v_uid
      or (to_user is null and v_email <> '' and to_email = v_email)
    );
  if not found then
    raise exception 'request not found';
  end if;
  if not exists (
    select 1 from household.memberships
    where home_id = v_row.home_id
      and user_id = v_row.from_user
      and ((role = 'customer' and is_owner) or role = 'co_owner')
  ) then
    raise exception 'request not found';
  end if;
  if exists (
    select 1 from household.memberships
    where home_id = v_row.home_id and user_id = v_uid and role = 'provider'
  ) then
    raise exception 'recipient_is_provider';
  end if;
  v_key := rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/', '-_'), '=');
  update household.homes
  set key_hash = household.key_hash(v_key)
  where id = v_row.home_id;
  insert into household.home_keys (home_id, recovery_key, sealed)
  values (v_row.home_id, '', extensions.pgp_sym_encrypt(v_key, household.recovery_secret()))
  on conflict (home_id) do update
    set recovery_key = '', sealed = excluded.sealed;
  update household.memberships
  set is_owner = false
  where home_id = v_row.home_id and is_owner and user_id <> v_uid;
  insert into household.memberships (home_id, user_id, role, is_owner)
  values (v_row.home_id, v_uid, 'customer', true)
  on conflict (home_id, user_id) do update
    set role = 'customer', sp_id = null, is_owner = true
    where household.memberships.user_id = v_uid;
  delete from household.memberships
  where home_id = v_row.home_id
    and user_id = v_row.from_user
    and user_id <> v_uid
    and role in ('customer', 'co_owner');
  update household.home_transfers
  set status = 'accepted', to_user = v_uid, decided_at = pg_catalog.now()
  where id = v_row.id;
end;
$function$;

create or replace function public.accept_invites()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_invite household.invites;
  v_locked uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_email_ok() then
    return '[]'::jsonb;
  end if;
  perform household.hit_limit('accept:' || v_uid::text, 60, interval '1 hour');
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email = '' then
    return '[]'::jsonb;
  end if;
  for v_locked in
    select distinct i.home_id
    from household.invites i
    where i.email = v_email
    order by 1
  loop
    perform household.lock_home_for_event_decision(v_locked);
  end loop;
  for v_invite in
    select *
    from household.invites i
    where i.email = v_email
  loop
    if v_invite.sp_id is not null
       and (
         household.provider_lacks_home_access(v_invite.home_id, v_invite.sp_id)
         or household.provider_access_status(v_invite.home_id, v_invite.sp_id) = 'left'
         or not household.provider_invite_is_current(v_invite.home_id, v_invite.sp_id, v_invite.created_at)
       ) then
      continue;
    end if;
    perform household.remember_provider_role(v_invite.home_id, v_uid, v_invite.sp_id);
  end loop;
  perform household.ensure_account_from_membership(v_uid);
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'home_id', roles.home_id,
      'sp_id', roles.sp_id
    ))
    from (
      select m.home_id, m.sp_id
      from household.memberships m
      where m.user_id = v_uid
        and m.role = 'provider'
        and exists (
          select 1 from household.invites i
          where i.home_id = m.home_id and i.email = v_email
        )
      union
      select p.home_id, p.sp_id
      from household.provider_memberships p
      where p.user_id = v_uid
        and exists (
          select 1 from household.invites i
          where i.home_id = p.home_id and i.email = v_email
        )
    ) roles
  ), '[]'::jsonb);
end;
$function$;
