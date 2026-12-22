-- A removed helper must not rejoin with the old magic invite link.
-- remove_provider (recovery-key path) deleted memberships and email invites
-- but left magic_invites.revoked_at null. accept_magic_invite then recreated
-- the provider membership. Mark the provider removed, revoke matching magic
-- invites, and refuse open/accept when the provider record is inactive.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261222190000_member_push_coalesce_fix.sql.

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

create or replace function household.revoke_helper_invites(p_home_id uuid, p_sp_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_user uuid;
begin
  select lower(coalesce(payload->>'email', '')) into v_email
  from household.records
  where home_id = p_home_id and kind = 'provider' and record_id = p_sp_id
  limit 1;

  for v_user in
    select user_id from household.memberships
    where home_id = p_home_id and role = 'provider' and sp_id = p_sp_id
  loop
    update household.magic_invites
    set revoked_at = now()
    where home_id = p_home_id
      and revoked_at is null
      and accepted_by = v_user;
  end loop;

  update household.magic_invites
  set revoked_at = now()
  where home_id = p_home_id
    and revoked_at is null
    and (
      sp_id = p_sp_id
      or (v_email <> '' and lower(contact) = v_email)
    );

  update household.records
  set payload = payload || jsonb_build_object('removedAt', coalesce(nullif(payload->>'removedAt', ''), now()::text), 'active', false),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;
end;
$$;

revoke all on function household.revoke_helper_invites(uuid, text) from public, anon, authenticated;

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
  perform household.revoke_helper_invites(v_home, p_sp_id);
  delete from household.memberships
  where home_id = v_home and role = 'provider' and sp_id = p_sp_id;
  delete from household.invites i
  using household.records r
  where i.home_id = v_home
    and r.home_id = v_home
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
  where home_id = v_home and sp_id = p_sp_id;
end;
$$;

revoke all on function public.remove_provider(text, text) from public;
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
  perform household.revoke_helper_invites(p_home_id, p_sp_id);
  delete from household.memberships
  where home_id = p_home_id and role = 'provider' and sp_id = p_sp_id;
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

revoke all on function public.remove_provider_by_home(uuid, text) from public, anon;
grant execute on function public.remove_provider_by_home(uuid, text) to authenticated;

create or replace function public.open_magic_invite(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row household.magic_invites;
  v_home household.homes;
  v_status text;
begin
  if p_token is null or length(trim(p_token)) < 8 then
    return jsonb_build_object('status', 'expired');
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token);
  if not found or v_row.revoked_at is not null or v_row.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  if v_row.sp_id is not null and household.provider_is_removed(v_row.home_id, v_row.sp_id) then
    return jsonb_build_object('status', 'expired');
  end if;
  v_status := case when v_row.accepted_at is not null then 'accepted' else 'open' end;
  select * into v_home from household.homes where id = v_row.home_id;
  return jsonb_build_object(
    'status', v_status,
    'home_id', v_row.home_id,
    'sp_id', v_row.sp_id,
    'helper_name', v_row.helper_name,
    'role_label', v_row.role_label,
    'language', v_row.language,
    'home_name', coalesce(v_home.name, 'Home'),
    'address', coalesce(v_home.address, ''),
    'contact', v_row.contact,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at,
    'accepted_at', v_row.accepted_at
  );
end;
$$;

revoke all on function public.open_magic_invite(text) from public;
grant execute on function public.open_magic_invite(text) to anon, authenticated;

create or replace function public.accept_magic_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
begin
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
  if v_row.role_label = 'co_owner' then
    raise exception 'sign in first';
  end if;
  if v_row.sp_id is not null and household.provider_is_removed(v_row.home_id, v_row.sp_id) then
    raise exception 'invite ended';
  end if;
  update household.magic_invites
  set accepted_at = coalesce(accepted_at, now()),
      accepted_by = coalesce(accepted_by, v_uid)
  where id = v_row.id;
  if v_uid is not null then
    insert into household.memberships (home_id, user_id, role, is_owner, sp_id)
    values (v_row.home_id, v_uid, 'provider', false, v_row.sp_id)
    on conflict (home_id, user_id) do update
      set sp_id = coalesce(excluded.sp_id, household.memberships.sp_id)
      where household.memberships.role = 'provider';
  end if;
  return jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'home_id', v_row.home_id,
    'sp_id', v_row.sp_id
  );
end;
$$;

revoke all on function public.accept_magic_invite(text) from public;
grant execute on function public.accept_magic_invite(text) to anon, authenticated;

comment on function public.remove_provider(text, text) is
  'Owner removes a helper, revokes matching magic invites, and marks the provider record removed so the old link cannot rejoin.';
comment on function public.accept_magic_invite(text) is
  'Accepts a live helper invite. Refuses revoked invites and providers already marked removed.';
