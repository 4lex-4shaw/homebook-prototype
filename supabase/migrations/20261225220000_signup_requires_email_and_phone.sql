-- New owner, invited Owner, and provider signup must store both a valid email
-- and a valid phone. Existing signed-in users can still sign in. The Owner
-- Add Service Provider form still accepts a phone or an email.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261225210000_provider_invite_qr_handshake.sql.

create or replace function household.signup_email_ok(p_email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select household.normalize_email(p_email) ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$';
$$;

create or replace function household.signup_phone_ok(p_phone text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select char_length(household.normalize_phone_digits(p_phone)) between 7 and 15;
$$;

create or replace function household.require_signup_contacts(p_email text, p_phone text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if not household.signup_email_ok(p_email) or not household.signup_phone_ok(p_phone) then
    raise exception 'Add both your email address and phone number.';
  end if;
end;
$$;

revoke all on function household.signup_email_ok(text) from public, anon, authenticated;
revoke all on function household.signup_phone_ok(text) from public, anon, authenticated;
revoke all on function household.require_signup_contacts(text, text) from public, anon, authenticated;

create or replace function public.claim_home(p_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

revoke all on function public.claim_home(text) from public, anon;
grant execute on function public.claim_home(text) to authenticated;

drop function if exists public.accept_magic_invite(text);

create or replace function public.accept_magic_invite(
  p_token text,
  p_email text default '',
  p_phone text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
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
  if p_token is null or length(trim(p_token)) < 8 then
    raise exception 'invite ended';
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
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

  select * into v_account from household.provider_accounts where user_id = v_uid;
  v_email := coalesce(
    nullif(household.normalize_email(p_email), ''),
    nullif(household.normalize_email(auth.jwt() ->> 'email'), ''),
    nullif(v_account.email, ''),
    ''
  );
  v_phone := coalesce(
    nullif(household.normalize_phone_digits(p_phone), ''),
    nullif(household.normalize_phone_digits(auth.jwt() -> 'user_metadata' ->> 'phone'), ''),
    nullif(v_account.phone_digits, ''),
    ''
  );
  perform household.require_signup_contacts(v_email, v_phone);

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
    and (
      id = v_row.id
      or lower(contact) = lower(v_row.contact)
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
$$;

revoke all on function public.accept_magic_invite(text, text, text) from public, anon;
grant execute on function public.accept_magic_invite(text, text, text) to authenticated;

create or replace function public.capture_provider_invite_session(
  p_token text,
  p_profile jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
  v_phone := coalesce(nullif(p_profile->>'phone', ''), v_account.phone_digits, '');
  v_email := coalesce(nullif(p_profile->>'email', ''), v_account.email, auth.jwt() ->> 'email', '');
  perform household.require_signup_contacts(v_email, v_phone);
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
  if not household.signup_phone_ok(v_profile->>'phone')
     or not household.signup_email_ok(v_profile->>'email') then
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
$$;

revoke all on function public.capture_provider_invite_session(text, jsonb) from public, anon;
grant execute on function public.capture_provider_invite_session(text, jsonb) to authenticated;
