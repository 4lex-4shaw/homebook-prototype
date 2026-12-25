-- Provider removal is scoped to one home address.
-- The Owner<>Provider relationship is (owner contact identity, home).
-- Removing a provider from Home A revokes that provider for every Owner of Home A
-- and leaves the same provider's membership on Home B untouched.
-- Re-adding the directory row does not restore access until a new invite is accepted.
-- Apply after 20261225180000_cross_home_provider_identity.sql.

create table if not exists household.provider_access_revocations (
  home_id uuid not null references household.homes(id) on delete cascade,
  sp_id text not null,
  revoked_at timestamptz not null default now(),
  primary key (home_id, sp_id)
);

alter table household.provider_access_revocations enable row level security;

revoke all on table household.provider_access_revocations from public, anon, authenticated;

create or replace function household.provider_access_revoked(p_home_id uuid, p_sp_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_home_id is not null
    and p_sp_id is not null
    and exists (
      select 1
      from household.provider_access_revocations r
      where r.home_id = p_home_id
        and r.sp_id = p_sp_id
    );
$$;

revoke all on function household.provider_access_revoked(uuid, text) from public, anon, authenticated;

create or replace function household.provider_is_removed(p_home_id uuid, p_sp_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.records r
    where r.home_id = p_home_id
      and r.kind = 'provider'
      and r.record_id = p_sp_id
      and r.deleted_at is null
      and (
        coalesce(r.payload->>'removedAt', '') <> ''
        or lower(coalesce(r.payload->>'active', 'true')) = 'false'
      )
  );
$$;

revoke all on function household.provider_is_removed(uuid, text) from public, anon, authenticated;

create or replace function household.provider_lacks_home_access(p_home_id uuid, p_sp_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select household.provider_is_removed(p_home_id, p_sp_id)
    or household.provider_access_revoked(p_home_id, p_sp_id);
$$;

revoke all on function household.provider_lacks_home_access(uuid, text) from public, anon, authenticated;

create or replace function household.provider_sp_id(p_home uuid, p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select sp_id
  from (
    select m.sp_id, 0 as ord
    from household.memberships m
    where m.home_id = p_home
      and m.user_id = p_user
      and m.role = 'provider'
      and m.sp_id is not null
    union all
    select p.sp_id, 1 as ord
    from household.provider_memberships p
    where p.home_id = p_home
      and p.user_id = p_user
  ) roles
  where not household.provider_lacks_home_access(p_home, roles.sp_id)
  order by ord
  limit 1;
$$;

revoke all on function household.provider_sp_id(uuid, uuid) from public, anon, authenticated;

create or replace function household.remember_provider_role(p_home uuid, p_user uuid, p_sp text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  if p_home is null or p_user is null then
    raise exception 'provider join failed';
  end if;
  if p_sp is not null and household.provider_lacks_home_access(p_home, p_sp) then
    raise exception 'invite ended';
  end if;
  if p_sp is not null and exists (
    select 1
    from household.memberships m
    where m.home_id = p_home
      and m.role = 'provider'
      and m.sp_id = p_sp
      and m.user_id is distinct from p_user
  ) then
    raise exception 'invite ended';
  end if;
  if p_sp is not null and exists (
    select 1
    from household.provider_memberships m
    where m.home_id = p_home
      and m.sp_id = p_sp
      and m.user_id is distinct from p_user
  ) then
    raise exception 'invite ended';
  end if;

  select role into v_role
  from household.memberships
  where home_id = p_home and user_id = p_user;

  if v_role is null then
    insert into household.memberships (home_id, user_id, role, is_owner, sp_id)
    values (p_home, p_user, 'provider', false, p_sp);
    return;
  end if;
  if v_role = 'provider' then
    update household.memberships
    set sp_id = coalesce(p_sp, sp_id)
    where home_id = p_home and user_id = p_user and role = 'provider';
    return;
  end if;
  insert into household.provider_memberships (home_id, user_id, sp_id)
  values (p_home, p_user, p_sp)
  on conflict (home_id, user_id) do update
    set sp_id = excluded.sp_id;
end;
$$;

revoke all on function household.remember_provider_role(uuid, uuid, text) from public, anon, authenticated;

create or replace function household.revoke_helper_invites(p_home_id uuid, p_sp_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_phone text;
  v_user uuid;
begin
  select
    lower(coalesce(payload->>'email', '')),
    household.normalize_phone_digits(payload->>'phone')
  into v_email, v_phone
  from household.records
  where home_id = p_home_id and kind = 'provider' and record_id = p_sp_id
  limit 1;

  for v_user in
    select user_id from household.memberships
    where home_id = p_home_id and role = 'provider' and sp_id = p_sp_id
    union
    select user_id from household.provider_memberships
    where home_id = p_home_id and sp_id = p_sp_id
  loop
    update household.magic_invites
    set revoked_at = now()
    where home_id = p_home_id
      and revoked_at is null
      and accepted_by = v_user
      and role_label is distinct from 'co_owner';
  end loop;

  update household.magic_invites
  set revoked_at = now()
  where home_id = p_home_id
    and revoked_at is null
    and role_label is distinct from 'co_owner'
    and (
      sp_id = p_sp_id
      or (v_email <> '' and lower(contact) = v_email)
      or (coalesce(v_phone, '') <> '' and household.normalize_phone_digits(contact) = v_phone)
    );

  update household.records
  set payload = payload || jsonb_build_object(
        'removedAt', coalesce(nullif(payload->>'removedAt', ''), now()::text),
        'active', false
      ),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;

  insert into household.provider_access_revocations (home_id, sp_id, revoked_at)
  values (p_home_id, p_sp_id, now())
  on conflict (home_id, sp_id) do update
    set revoked_at = excluded.revoked_at;
end;
$$;

revoke all on function household.revoke_helper_invites(uuid, text) from public, anon, authenticated;

create or replace function household.drop_provider_home_access(p_home_id uuid, p_sp_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform household.revoke_helper_invites(p_home_id, p_sp_id);
  delete from household.memberships
  where home_id = p_home_id and role = 'provider' and sp_id = p_sp_id;
  delete from household.provider_memberships
  where home_id = p_home_id and sp_id = p_sp_id;
  delete from household.invites i
  using household.records r
  where i.home_id = p_home_id
    and r.home_id = p_home_id
    and r.kind = 'provider'
    and r.record_id = p_sp_id
    and (
      i.sp_id = p_sp_id
      or (
        coalesce(r.payload->>'email', '') <> ''
        and lower(i.email) = lower(r.payload->>'email')
      )
    );
  delete from household.invites
  where home_id = p_home_id and sp_id = p_sp_id;
end;
$$;

revoke all on function household.drop_provider_home_access(uuid, text) from public, anon, authenticated;

create or replace function public.remove_provider(p_key text, p_sp_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  perform household.hit_limit('remove:' || v_uid::text, 30, interval '1 hour');
  select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  if v_home is null then
    raise exception 'home not found';
  end if;
  perform household.require_owner(v_home);
  perform household.drop_provider_home_access(v_home, p_sp_id);
end;
$$;

revoke all on function public.remove_provider(text, text) from public, anon;
grant execute on function public.remove_provider(text, text) to authenticated;

create or replace function public.remove_provider_by_home(p_home_id uuid, p_sp_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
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
  perform household.hit_limit('remove:' || v_uid::text, 30, interval '1 hour');
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.drop_provider_home_access(p_home_id, p_sp_id);
end;
$$;

revoke all on function public.remove_provider_by_home(uuid, text) from public, anon;
grant execute on function public.remove_provider_by_home(uuid, text) to authenticated;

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
          || household.provider_public_profile(v_account.profile)
          || jsonb_build_object(
            'accountUserId', p_user::text,
            'phone', coalesce(nullif(v_payload->>'phone', ''), v_account.profile->>'phone', v_payload->>'phone'),
            'email', coalesce(nullif(v_payload->>'email', ''), v_account.profile->>'email', v_payload->>'email'),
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
        || household.provider_public_profile(v_account.profile)
        || jsonb_build_object(
          'accountUserId', v_account.user_id::text,
          'notes', coalesce(v_payload->>'notes', ''),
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
    'profile', v_account.profile
  );
end;
$$;

revoke all on function public.link_provider_account(uuid, text) from public, anon;
grant execute on function public.link_provider_account(uuid, text) to authenticated;

create or replace function public.create_magic_invite(
  p_home_id uuid,
  p_helper_name text,
  p_role_label text,
  p_language text,
  p_contact text,
  p_sp_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_id uuid;
  v_contact text := left(trim(p_contact), 160);
  v_sp text := nullif(trim(p_sp_id), '');
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if v_sp is not null and household.provider_is_removed(p_home_id, v_sp) then
    raise exception 'provider was removed';
  end if;
  if v_sp is not null and exists (
    select 1
    from household.memberships m
    where m.home_id = p_home_id
      and m.role = 'provider'
      and m.sp_id = v_sp
  ) then
    raise exception 'already joined';
  end if;
  if v_sp is not null and exists (
    select 1
    from household.provider_memberships m
    where m.home_id = p_home_id
      and m.sp_id = v_sp
  ) then
    raise exception 'already joined';
  end if;
  update household.magic_invites
  set revoked_at = now()
  where home_id = p_home_id
    and accepted_at is null
    and revoked_at is null
    and role_label is distinct from 'co_owner'
    and (
      lower(contact) = lower(v_contact)
      or (v_sp is not null and sp_id = v_sp)
    );
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into household.magic_invites (
    home_id, token_hash, helper_name, role_label, language, contact, sp_id, created_by, expires_at
  ) values (
    p_home_id,
    household.token_hash(v_token),
    left(trim(p_helper_name), 120),
    left(trim(p_role_label), 40),
    left(coalesce(nullif(trim(p_language), ''), 'en'), 8),
    v_contact,
    v_sp,
    v_uid,
    now() + interval '14 days'
  )
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', (now() + interval '14 days'));
end;
$$;

revoke all on function public.create_magic_invite(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.create_magic_invite(uuid, text, text, text, text, text) to authenticated;

create or replace function public.accept_magic_invite(p_token text)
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

  perform household.ensure_account_from_membership(v_uid);

  return jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'home_id', v_row.home_id,
    'sp_id', v_row.sp_id
  );
end;
$$;

revoke all on function public.accept_magic_invite(text) from public, anon;
grant execute on function public.accept_magic_invite(text) to authenticated;

create or replace function public.prepare_provider_invite(p_home_id uuid, p_email text, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_record text;
  v_sent timestamptz;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('invite:' || v_uid::text, 30, interval '1 hour');
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 200 then
    raise exception 'invalid email';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    if exists (
      select 1 from household.memberships
      where home_id = p_home_id and role in ('customer', 'co_owner')
    ) then
      raise exception 'not allowed';
    end if;
    raise exception 'claim this home';
  end if;
  if household.provider_is_removed(p_home_id, p_sp_id) then
    raise exception 'provider was removed';
  end if;
  select lower(btrim(coalesce(r.payload->>'email', ''))) into v_record
  from household.records r
  where r.home_id = p_home_id
    and r.kind = 'provider'
    and r.record_id = p_sp_id
    and r.deleted_at is null;
  if v_record is null then
    raise exception 'provider not found';
  end if;
  if v_record = '' then
    raise exception 'provider has no email';
  end if;
  if v_record <> v_email then
    raise exception 'email does not match this provider';
  end if;
  if not household.provider_access_revoked(p_home_id, p_sp_id)
     and (
       exists (
         select 1
         from household.memberships m
         where m.home_id = p_home_id and m.role = 'provider' and m.sp_id = p_sp_id
       )
       or exists (
         select 1
         from household.provider_memberships m
         where m.home_id = p_home_id and m.sp_id = p_sp_id
       )
     ) then
    return pg_catalog.jsonb_build_object('status', 'already_member', 'email_sent', false);
  end if;
  insert into household.invites (home_id, email, sp_id)
  values (p_home_id, v_email, p_sp_id)
  on conflict (home_id, email) do update
    set sp_id = excluded.sp_id,
        email_sent_at = null,
        email_error = null;
  select email_sent_at into v_sent
  from household.invites
  where home_id = p_home_id and email = v_email;
  if v_sent is not null then
    return pg_catalog.jsonb_build_object('status', 'already_invited', 'email_sent', true);
  end if;
  return pg_catalog.jsonb_build_object('status', 'invited', 'email_sent', false);
end;
$$;

revoke all on function public.prepare_provider_invite(uuid, text, text) from public, anon;
grant execute on function public.prepare_provider_invite(uuid, text, text) to authenticated;

create or replace function public.thread_gate(p_home_id uuid, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_sp text;
  v_email text;
  v_sent timestamptz;
  v_error text;
  v_member boolean := false;
  v_invited boolean := false;
begin
  if v_uid is null then
    return pg_catalog.jsonb_build_object(
      'code', 'sign_in',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
    );
  end if;
  perform household.hit_limit('gate:' || v_uid::text, 600, interval '1 hour');
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;
  if v_role = 'provider' or (v_role is null and household.provider_sp_id(p_home_id, v_uid) is not null) then
    v_sp := household.provider_sp_id(p_home_id, v_uid);
    if v_sp is not null and v_sp = p_sp_id then
      return pg_catalog.jsonb_build_object(
        'code', 'ok',
        'email', '',
        'email_error', '',
        'email_sent', true,
        'member', true
      );
    end if;
    return pg_catalog.jsonb_build_object(
      'code', 'not_allowed',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
    );
  end if;
  if v_role is null or v_role not in ('customer', 'co_owner') then
    return pg_catalog.jsonb_build_object(
      'code', 'not_allowed',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
    );
  end if;
  select lower(btrim(coalesce(r.payload->>'email', ''))) into v_email
  from household.records r
  where r.home_id = p_home_id
    and r.kind = 'provider'
    and r.record_id = p_sp_id
    and r.deleted_at is null;
  if v_email is null then
    return pg_catalog.jsonb_build_object(
      'code', 'failed',
      'email', '',
      'email_error', 'That provider is not on the server yet.',
      'email_sent', false,
      'member', false
    );
  end if;
  v_member := not household.provider_lacks_home_access(p_home_id, p_sp_id)
    and (
      exists (
        select 1
        from household.memberships m
        where m.home_id = p_home_id and m.role = 'provider' and m.sp_id = p_sp_id
      ) or exists (
        select 1
        from household.provider_memberships m
        where m.home_id = p_home_id and m.sp_id = p_sp_id
      )
    );
  v_invited := household.provider_has_helper_invite(p_home_id, p_sp_id);
  select i.email_sent_at, coalesce(i.email_error, '')
  into v_sent, v_error
  from household.invites i
  where i.home_id = p_home_id
    and (i.sp_id = p_sp_id or (v_email <> '' and i.email = v_email))
  order by i.email_sent_at desc nulls last
  limit 1;
  if v_member or v_invited or v_sent is not null then
    return pg_catalog.jsonb_build_object(
      'code', 'ok',
      'email', v_email,
      'email_error', '',
      'email_sent', v_sent is not null or v_invited,
      'member', v_member
    );
  end if;
  if v_email = '' then
    return pg_catalog.jsonb_build_object(
      'code', 'no_email',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
    );
  end if;
  return pg_catalog.jsonb_build_object(
    'code', 'invite',
    'email', v_email,
    'email_error', coalesce(v_error, ''),
    'email_sent', false,
    'member', false
  );
end;
$$;

revoke all on function public.thread_gate(uuid, text) from public, anon;
grant execute on function public.thread_gate(uuid, text) to authenticated;

create or replace function public.provider_pull(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_sp text;
  v_kind text;
  v_provider jsonb;
  v_kinds text[];
  v_home household.homes;
  v_records jsonb;
  v_lock boolean := true;
  v_open boolean := false;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('provider-pull:' || v_uid::text, 600, interval '1 hour');
  v_sp := household.provider_sp_id(p_home_id, v_uid);
  if v_sp is null then
    raise exception 'not a member';
  end if;
  select * into v_home from household.homes where id = p_home_id;
  if not found then
    raise exception 'home not found';
  end if;
  select payload into v_provider
  from household.records
  where home_id = p_home_id and kind = 'provider' and record_id = v_sp and deleted_at is null;
  v_kind := v_provider->>'kind';
  v_kinds := household.provider_kind_list(coalesce(v_provider, '{}'::jsonb));
  if coalesce(array_length(v_kinds, 1), 0) = 0 and v_kind is not null then
    v_kinds := array[v_kind];
  end if;
  select visit_window_lock into v_lock
  from household.vault_settings
  where home_id = p_home_id;
  v_open := (not coalesce(v_lock, true)) or household.helper_in_visit_window(p_home_id, v_sp);
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'kind', r.kind,
    'id', r.record_id,
    'payload', case
      when r.kind = 'provider' then r.payload - 'notes'
      when r.kind = 'visit' then (r.payload - 'confirmProfile')
      when r.kind = 'appointment' then (r.payload - 'confirmProfile')
      when r.kind = 'note'
        and coalesce(r.payload->>'category', '') in ('apartment_access', 'wifi')
        and not v_open
      then jsonb_set(r.payload, '{body}', '""'::jsonb, true)
      else r.payload
    end,
    'updated_at', r.updated_at,
    'deleted_at', r.deleted_at
  ) order by r.updated_at), '[]'::jsonb)
  into v_records
  from household.records r
  where r.home_id = p_home_id
    and r.deleted_at is null
    and (
      (r.kind = 'provider' and r.record_id = v_sp)
      or (r.kind = 'visit' and r.payload->>'spId' = v_sp)
      or (r.kind = 'appointment' and r.payload->>'providerId' = v_sp)
      or (
        r.kind = 'note'
        and exists (
          select 1
          from unnest(v_kinds) as allowed(kind)
          where household.note_visible_to_provider(r.payload, v_sp, allowed.kind)
        )
      )
    );
  return pg_catalog.jsonb_build_object(
    'home', pg_catalog.jsonb_build_object(
      'id', v_home.id,
      'name', v_home.name,
      'address', v_home.address,
      'phone', v_home.phone,
      'updated_at', v_home.updated_at
    ),
    'records', v_records
  );
end;
$$;

revoke all on function public.provider_pull(uuid) from public, anon;
grant execute on function public.provider_pull(uuid) to authenticated;

create or replace function public.my_homes()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('homes:' || v_uid::text, 120, interval '1 hour');
  return coalesce((
    select jsonb_agg(row_data order by row_data->>'name', row_data->>'role')
    from (
      select jsonb_build_object(
        'id', h.id,
        'name', h.name,
        'address', h.address,
        'phone', h.phone,
        'role', m.role,
        'sp_id', m.sp_id,
        'is_owner', m.role = 'customer' and m.is_owner,
        'recovery_key', case
          when m.role = 'customer' and m.is_owner then household.reveal_recovery_key(h.id)
          else null
        end
      ) as row_data
      from household.memberships m
      join household.homes h on h.id = m.home_id
      where m.user_id = v_uid
        and (
          m.role is distinct from 'provider'
          or (
            m.sp_id is not null
            and not household.provider_lacks_home_access(m.home_id, m.sp_id)
          )
        )
      union all
      select jsonb_build_object(
        'id', h.id,
        'name', h.name,
        'address', h.address,
        'phone', h.phone,
        'role', 'provider',
        'sp_id', p.sp_id,
        'is_owner', false,
        'recovery_key', null
      )
      from household.provider_memberships p
      join household.homes h on h.id = p.home_id
      where p.user_id = v_uid
        and not household.provider_lacks_home_access(p.home_id, p.sp_id)
    ) homes
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.my_homes() from public, anon;
grant execute on function public.my_homes() to authenticated;

create or replace function public.provider_schedule_across_homes()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('provider-schedule:' || v_uid::text, 120, interval '1 hour');
  perform household.ensure_account_from_membership(v_uid);
  return coalesce((
    select jsonb_agg(home_row order by home_row->>'home_name')
    from (
      select jsonb_build_object(
        'home_id', h.id,
        'home_name', h.name,
        'home_address', h.address,
        'sp_id', roles.sp_id,
        'visits', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', r.record_id,
            'spId', r.payload->>'spId',
            'start', r.payload->>'start',
            'end', r.payload->>'end',
            'status', coalesce(r.payload->>'status', 'scheduled'),
            'title', coalesce(r.payload->>'title', ''),
            'kind', coalesce(r.payload->>'kind', 'booking'),
            'checkedInAt', r.payload->>'checkedInAt',
            'checkedOutAt', r.payload->>'checkedOutAt'
          ) order by r.payload->>'start')
          from household.records r
          where r.home_id = h.id
            and r.kind = 'visit'
            and r.deleted_at is null
            and r.payload->>'spId' = roles.sp_id
            and coalesce(r.payload->>'status', '') is distinct from 'cancelled'
        ), '[]'::jsonb),
        'appointments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', r.record_id,
            'providerId', r.payload->>'providerId',
            'date', r.payload->>'date',
            'startTime', r.payload->>'startTime',
            'endTime', r.payload->>'endTime',
            'title', coalesce(r.payload->>'title', '')
          ) order by r.payload->>'date', r.payload->>'startTime')
          from household.records r
          where r.home_id = h.id
            and r.kind = 'appointment'
            and r.deleted_at is null
            and r.payload->>'providerId' = roles.sp_id
        ), '[]'::jsonb)
      ) as home_row
      from (
        select m.home_id, m.sp_id
        from household.memberships m
        where m.user_id = v_uid and m.role = 'provider' and m.sp_id is not null
        union
        select p.home_id, p.sp_id
        from household.provider_memberships p
        where p.user_id = v_uid
      ) roles
      join household.homes h on h.id = roles.home_id
      where not household.provider_lacks_home_access(roles.home_id, roles.sp_id)
    ) homes
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.provider_schedule_across_homes() from public, anon;
grant execute on function public.provider_schedule_across_homes() to authenticated;

create or replace function public.member_push(p_home_id uuid, p_records jsonb, p_profile jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_phone_raw text;
  v_phone text;
  v_kind text;
  v_id text;
  v_updated timestamptz;
  v_deleted timestamptz;
  v_existing_at timestamptz;
  v_payload jsonb;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if p_profile is not null then
    v_phone := null;
    if pg_catalog.jsonb_typeof(p_profile) = 'object' and pg_catalog.jsonb_exists(p_profile, 'phone') then
      v_phone_raw := btrim(coalesce(p_profile->>'phone', ''));
      if v_phone_raw <> '' then
        if pg_catalog.char_length(v_phone_raw) > 40
          or pg_catalog.char_length(pg_catalog.regexp_replace(v_phone_raw, '[^0-9]', '', 'g')) < 7
          or pg_catalog.char_length(pg_catalog.regexp_replace(v_phone_raw, '[^0-9]', '', 'g')) > 15
        then
          raise exception 'invalid phone';
        end if;
        v_phone := v_phone_raw;
      end if;
    end if;
    update household.homes
    set
      name = coalesce(nullif(p_profile->>'name', ''), name),
      address = coalesce(p_profile->>'address', address),
      phone = coalesce(v_phone, phone),
      updated_at = now()
    where id = p_home_id;
  end if;
  if p_records is not null then
    for v_item in select value from jsonb_array_elements(p_records)
    loop
      v_kind := v_item->>'kind';
      v_id := v_item->>'id';
      v_updated := coalesce((v_item->>'updated_at')::timestamptz, now());
      v_deleted := case when v_item->>'deleted_at' is null or v_item->>'deleted_at' = '' then null else (v_item->>'deleted_at')::timestamptz end;
      v_payload := coalesce(v_item->'payload', '{}'::jsonb);
      select updated_at into v_existing_at
      from household.records
      where home_id = p_home_id and kind = v_kind and record_id = v_id;
      if v_existing_at is not null and v_existing_at >= v_updated then
        continue;
      end if;
      insert into household.records (home_id, kind, record_id, payload, updated_at, deleted_at)
      values (p_home_id, v_kind, v_id, v_payload, v_updated, v_deleted)
      on conflict (home_id, kind, record_id) do update
        set payload = excluded.payload,
            updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at;
    end loop;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.member_push(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.member_push(uuid, jsonb, jsonb) to authenticated;

alter table household.records replica identity full;
alter table household.memberships replica identity full;
alter table household.provider_memberships replica identity full;

drop policy if exists records_admin_select on household.records;
create policy records_admin_select
on household.records
for select
to authenticated
using (household.caller_is_home_admin(home_id));

drop policy if exists memberships_self_or_admin_select on household.memberships;
create policy memberships_self_or_admin_select
on household.memberships
for select
to authenticated
using (
  user_id = (select auth.uid())
  or household.caller_is_home_admin(home_id)
);

drop policy if exists provider_memberships_self_or_admin_select on household.provider_memberships;
create policy provider_memberships_self_or_admin_select
on household.provider_memberships
for select
to authenticated
using (
  user_id = (select auth.uid())
  or household.caller_is_home_admin(home_id)
);

grant usage on schema household to authenticated;
grant select on table household.records to authenticated;
grant select on table household.memberships to authenticated;
grant select on table household.provider_memberships to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'household' and tablename = 'records'
  ) then
    alter publication supabase_realtime add table household.records;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'household' and tablename = 'memberships'
  ) then
    alter publication supabase_realtime add table household.memberships;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'household' and tablename = 'provider_memberships'
  ) then
    alter publication supabase_realtime add table household.provider_memberships;
  end if;
end $$;

-- Homes that already marked a provider removed must lose leftover memberships on this home only.
do $$
declare
  v_home uuid;
  v_sp text;
begin
  for v_home, v_sp in
    select r.home_id, r.record_id
    from household.records r
    where r.kind = 'provider'
      and r.deleted_at is null
      and (
        coalesce(r.payload->>'removedAt', '') <> ''
        or lower(coalesce(r.payload->>'active', 'true')) = 'false'
      )
  loop
    perform household.drop_provider_home_access(v_home, v_sp);
  end loop;
end $$;

comment on function public.remove_provider(text, text) is
  'Any Owner removes a provider from this home only. Other homes keep that provider.';
comment on function public.remove_provider_by_home(uuid, text) is
  'Any Owner removes a provider from this home only. Other homes keep that provider.';
comment on table household.provider_access_revocations is
  'Home-scoped revoke list. A provider removed from one home address stays revoked there until a new invite is accepted, without changing other homes.';
