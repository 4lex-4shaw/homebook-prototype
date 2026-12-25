-- 15-minute Add Service Provider QR handshake.
-- The Owner shows a server-backed QR. The Provider scans it and shares profile
-- fields. Hourly Rate stays home-specific and is never copied from another home
-- or from the provider account.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261225200000_provider_removal_home_scope.sql.

create table if not exists household.provider_invite_sessions (
  id uuid primary key default gen_random_uuid(),
  token text not null,
  home_id uuid not null references household.homes(id) on delete cascade,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'open',
  profile jsonb,
  provider_user_id uuid,
  captured_at timestamptz,
  consumed_at timestamptz,
  constraint provider_invite_sessions_token_len check (char_length(token) between 24 and 80),
  constraint provider_invite_sessions_status check (status in ('open', 'captured', 'consumed', 'expired')),
  constraint provider_invite_sessions_profile_size check (profile is null or octet_length(profile::text) <= 16000)
);

create unique index if not exists provider_invite_sessions_token_idx
  on household.provider_invite_sessions (token);

create index if not exists provider_invite_sessions_home_idx
  on household.provider_invite_sessions (home_id, created_at desc);

alter table household.provider_invite_sessions enable row level security;
alter table household.provider_invite_sessions replica identity full;

revoke all on table household.provider_invite_sessions from public, anon, authenticated;
grant usage on schema household to authenticated;
grant select on table household.provider_invite_sessions to authenticated;

drop policy if exists provider_invite_sessions_admin_select on household.provider_invite_sessions;
create policy provider_invite_sessions_admin_select
on household.provider_invite_sessions
for select
to authenticated
using (household.caller_is_home_admin(home_id));

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'household'
      and tablename = 'provider_invite_sessions'
  ) then
    alter publication supabase_realtime add table household.provider_invite_sessions;
  end if;
end $$;

create or replace function household.provider_share_profile(p_profile jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select household.provider_public_profile(coalesce(p_profile, '{}'::jsonb)) - 'rate';
$$;

revoke all on function household.provider_share_profile(jsonb) from public, anon, authenticated;

create or replace function household.provider_add_problem(p_payload jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_phone text := household.normalize_phone_digits(p_payload->>'phone');
  v_email text := household.normalize_email(p_payload->>'email');
  v_kind text := btrim(coalesce(p_payload->>'kind', p_payload->>'trade', ''));
  v_kinds jsonb := p_payload->'kinds';
  v_rate numeric;
begin
  if v_phone = '' and v_email = '' then
    return 'Add a phone number or an email.';
  end if;
  if v_phone <> '' and (char_length(v_phone) < 7 or char_length(v_phone) > 15) then
    return 'That phone number looks short. Use at least 7 digits.';
  end if;
  if v_email <> '' and v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    return 'That email doesn’t look right.';
  end if;
  if v_kind = '' and (v_kinds is null or jsonb_typeof(v_kinds) <> 'array' or jsonb_array_length(v_kinds) = 0) then
    return 'Choose a service.';
  end if;
  begin
    v_rate := nullif(p_payload->>'rate', '')::numeric;
  exception
    when others then
      v_rate := null;
  end;
  if v_rate is null or v_rate <= 0 then
    return 'Add the hourly rate for this home.';
  end if;
  return null;
end;
$$;

revoke all on function household.provider_add_problem(jsonb) from public, anon, authenticated;

create or replace function household.enforce_provider_add()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_problem text;
  v_reviving boolean := false;
begin
  if new.kind <> 'provider' or new.deleted_at is not null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    v_reviving := true;
  elsif tg_op = 'UPDATE' then
    v_reviving := coalesce(old.payload->>'removedAt', '') <> ''
      and coalesce(new.payload->>'removedAt', '') = '';
  end if;
  if not v_reviving then
    return new;
  end if;
  v_problem := household.provider_add_problem(coalesce(new.payload, '{}'::jsonb));
  if v_problem is not null then
    raise exception '%', v_problem;
  end if;
  return new;
end;
$$;

drop trigger if exists records_enforce_provider_add on household.records;
create trigger records_enforce_provider_add
before insert or update on household.records
for each row
execute function household.enforce_provider_add();

-- Keep each home's Hourly Rate when a provider account is linked or synced.
create or replace function household.sync_provider_account_homes(p_user uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account household.provider_accounts;
  v_home uuid;
  v_sp text;
  v_payload jsonb;
  v_linked integer := 0;
begin
  if p_user is null then
    return 0;
  end if;
  select * into v_account from household.provider_accounts where user_id = p_user;
  if not found then
    return 0;
  end if;

  for v_home, v_sp, v_payload in
    select r.home_id, r.record_id, r.payload
    from household.records r
    where r.kind = 'provider'
      and r.deleted_at is null
      and coalesce(r.payload->>'removedAt', '') = ''
      and (
        (v_account.phone_digits is not null and household.normalize_phone_digits(r.payload->>'phone') = v_account.phone_digits)
        or (v_account.email is not null and household.normalize_email(r.payload->>'email') = v_account.email)
      )
  loop
    if household.provider_lacks_home_access(v_home, v_sp) then
      continue;
    end if;
    perform household.remember_provider_role(v_home, p_user, v_sp);
    update household.records
    set payload = v_payload
          || household.provider_share_profile(v_account.profile)
          || jsonb_build_object(
            'accountUserId', p_user::text,
            'phone', coalesce(nullif(v_payload->>'phone', ''), v_account.profile->>'phone', v_payload->>'phone'),
            'email', coalesce(nullif(v_payload->>'email', ''), v_account.profile->>'email', v_payload->>'email'),
            'rate', v_payload->'rate',
            'updatedAt', now()
          ),
        updated_at = now()
    where home_id = v_home
      and kind = 'provider'
      and record_id = v_sp
      and deleted_at is null;
    v_linked := v_linked + 1;
  end loop;
  return v_linked;
end;
$$;

revoke all on function household.sync_provider_account_homes(uuid) from public, anon, authenticated;

create or replace function public.link_provider_account(p_home_id uuid, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_payload jsonb;
  v_account household.provider_accounts;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  perform household.hit_limit('provider-link:' || v_uid::text, 60, interval '1 hour');
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  select payload into v_payload
  from household.records
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;
  if v_payload is null then
    raise exception 'provider not found';
  end if;
  if household.provider_lacks_home_access(p_home_id, p_sp_id) then
    return jsonb_build_object('ok', true, 'linked', false);
  end if;
  v_account := household.provider_account_by_keys(v_payload->>'phone', v_payload->>'email');
  if v_account.user_id is null then
    return jsonb_build_object('ok', true, 'linked', false);
  end if;
  perform household.remember_provider_role(p_home_id, v_account.user_id, p_sp_id);
  update household.records
  set payload = v_payload
        || household.provider_share_profile(v_account.profile)
        || jsonb_build_object(
          'accountUserId', v_account.user_id::text,
          'notes', coalesce(v_payload->>'notes', ''),
          'rate', v_payload->'rate',
          'updatedAt', now()
        ),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id;
  return jsonb_build_object(
    'ok', true,
    'linked', true,
    'share_code', v_account.share_code,
    'profile', household.provider_share_profile(v_account.profile)
  );
end;
$$;

revoke all on function public.link_provider_account(uuid, text) from public, anon;
grant execute on function public.link_provider_account(uuid, text) to authenticated;

create or replace function household.expire_provider_invite_sessions()
returns void
language sql
volatile
set search_path = ''
as $$
  update household.provider_invite_sessions
  set status = 'expired'
  where status = 'open'
    and expires_at <= now();
$$;

revoke all on function household.expire_provider_invite_sessions() from public, anon, authenticated;

create or replace function public.create_provider_invite_session(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_row household.provider_invite_sessions;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.hit_limit('provider-invite-qr:' || v_uid::text, 30, interval '1 hour');
  perform household.expire_provider_invite_sessions();
  update household.provider_invite_sessions
  set status = 'expired'
  where home_id = p_home_id
    and created_by = v_uid
    and status = 'open';
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into household.provider_invite_sessions (token, home_id, created_by, expires_at, status)
  values (v_token, p_home_id, v_uid, now() + interval '15 minutes', 'open')
  returning * into v_row;
  return jsonb_build_object(
    'ok', true,
    'token', v_row.token,
    'home_id', v_row.home_id,
    'status', v_row.status,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at
  );
end;
$$;

revoke all on function public.create_provider_invite_session(uuid) from public, anon;
grant execute on function public.create_provider_invite_session(uuid) to authenticated;

create or replace function public.peek_provider_invite_session(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := lower(btrim(coalesce(p_token, '')));
  v_row household.provider_invite_sessions;
  v_home household.homes;
begin
  if v_token = '' or v_token !~ '^[a-z0-9]{24,80}$' then
    raise exception 'invalid invite';
  end if;
  perform household.hit_limit('provider-invite-peek:' || household.client_ip(), 120, interval '1 hour');
  perform household.expire_provider_invite_sessions();
  select * into v_row from household.provider_invite_sessions where token = v_token;
  if not found then
    raise exception 'invalid invite';
  end if;
  select * into v_home from household.homes where id = v_row.home_id;
  return jsonb_build_object(
    'ok', true,
    'status', case when v_row.status = 'open' and v_row.expires_at <= now() then 'expired' else v_row.status end,
    'expires_at', v_row.expires_at,
    'home_name', coalesce(v_home.name, 'Home')
  );
end;
$$;

revoke all on function public.peek_provider_invite_session(text) from public;
grant execute on function public.peek_provider_invite_session(text) to anon, authenticated;

create or replace function public.get_provider_invite_session(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := lower(btrim(coalesce(p_token, '')));
  v_row household.provider_invite_sessions;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if v_token = '' or v_token !~ '^[a-z0-9]{24,80}$' then
    raise exception 'invalid invite';
  end if;
  perform household.expire_provider_invite_sessions();
  select * into v_row from household.provider_invite_sessions where token = v_token;
  if not found then
    raise exception 'invalid invite';
  end if;
  if not household.caller_is_home_admin(v_row.home_id) then
    raise exception 'not allowed';
  end if;
  return jsonb_build_object(
    'ok', true,
    'token', v_row.token,
    'home_id', v_row.home_id,
    'status', case when v_row.status = 'open' and v_row.expires_at <= now() then 'expired' else v_row.status end,
    'expires_at', v_row.expires_at,
    'captured_at', v_row.captured_at,
    'profile', case when v_row.status in ('captured', 'consumed') then household.provider_share_profile(v_row.profile) else null end
  );
end;
$$;

revoke all on function public.get_provider_invite_session(text) from public, anon;
grant execute on function public.get_provider_invite_session(text) to authenticated;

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
  v_email := coalesce(nullif(p_profile->>'email', ''), v_account.email, '');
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
  if household.normalize_phone_digits(v_profile->>'phone') = ''
     and household.normalize_email(v_profile->>'email') = '' then
    raise exception 'Add a phone number or an email on your Provider profile, then scan again.';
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

create or replace function public.consume_provider_invite_session(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := lower(btrim(coalesce(p_token, '')));
  v_row household.provider_invite_sessions;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  select * into v_row from household.provider_invite_sessions where token = v_token;
  if not found then
    raise exception 'invalid invite';
  end if;
  if not household.caller_is_home_admin(v_row.home_id) then
    raise exception 'not allowed';
  end if;
  if v_row.status = 'captured' then
    update household.provider_invite_sessions
    set status = 'consumed', consumed_at = now()
    where id = v_row.id
    returning * into v_row;
  end if;
  return jsonb_build_object('ok', true, 'status', v_row.status);
end;
$$;

revoke all on function public.consume_provider_invite_session(text) from public, anon;
grant execute on function public.consume_provider_invite_session(text) to authenticated;
