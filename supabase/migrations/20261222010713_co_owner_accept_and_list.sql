-- Finish co-owner invite acceptance and show accepted co-owners to the home.
-- A recipient must sign in before accept_co_owner can write membership.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261221235500_co_owner_invite_sync.sql.

alter table household.magic_invites
  add column if not exists accepted_by uuid references auth.users(id) on delete set null;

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
  v_status := case when v_row.accepted_at is not null then 'accepted' else 'open' end;
  select * into v_home from household.homes where id = v_row.home_id;
  return jsonb_build_object(
    'status', v_status,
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

comment on function public.open_magic_invite(text) is
  'Returns invite details for a live token. Accepted tokens return status accepted so the link does not stay open forever.';

create or replace function public.peek_magic_invite(p_token text)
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
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token);
  if not found or v_row.revoked_at is not null or v_row.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  v_status := case when v_row.accepted_at is not null then 'accepted' else 'open' end;
  select * into v_home from household.homes where id = v_row.home_id;
  return jsonb_build_object(
    'status', v_status,
    'helper_name', v_row.helper_name,
    'role_label', v_row.role_label,
    'language', v_row.language,
    'home_name', v_home.name,
    'contact_hint', case when position('@' in v_row.contact) > 0 then 'email' else 'phone' end,
    'accepted_at', v_row.accepted_at
  );
end;
$$;

revoke all on function public.peek_magic_invite(text) from public;
grant execute on function public.peek_magic_invite(text) to anon, authenticated;

create or replace function public.accept_co_owner(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
  v_member household.memberships;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
    and role_label = 'co_owner'
    and revoked_at is null
    and expires_at > now();
  if not found then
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
    and accepted_at is null;

  return jsonb_build_object('home_id', v_row.home_id, 'role', 'co_owner', 'status', 'accepted');
end;
$$;

revoke all on function public.accept_co_owner(text) from public, anon;
grant execute on function public.accept_co_owner(text) to authenticated;

comment on function public.accept_co_owner(text) is
  'Signed-in recipient joins as co-owner. Sets accepted_at and accepted_by, and writes household.memberships.';

create or replace function public.accept_magic_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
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
  update household.magic_invites
  set accepted_at = coalesce(accepted_at, now()),
      accepted_by = coalesce(accepted_by, auth.uid())
  where id = v_row.id;
  return jsonb_build_object('ok', true, 'status', 'accepted', 'home_id', v_row.home_id);
end;
$$;

revoke all on function public.accept_magic_invite(text) from public;
grant execute on function public.accept_magic_invite(text) to anon, authenticated;

comment on function public.accept_magic_invite(text) is
  'Marks a helper invite accepted when the recipient opens the packet. Co-owner invites must use accept_co_owner after sign-in.';

create or replace function public.list_co_owners(p_home_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'user_id', m.user_id,
      'name', coalesce(nullif(i.helper_name, ''), nullif(split_part(u.email, '@', 1), ''), 'Co-owner'),
      'email', u.email,
      'contact', coalesce(nullif(i.contact, ''), u.email, u.phone, ''),
      'joined_at', m.created_at,
      'role', m.role
    ) order by m.created_at)
    from household.memberships m
    join auth.users u on u.id = m.user_id
    left join lateral (
      select inv.helper_name, inv.contact
      from household.magic_invites inv
      where inv.home_id = m.home_id
        and inv.role_label = 'co_owner'
        and inv.accepted_at is not null
        and (
          inv.accepted_by = m.user_id
          or (
            inv.accepted_by is null
            and (
              lower(inv.contact) = lower(coalesce(u.email, ''))
              or regexp_replace(inv.contact, '\D', '', 'g') = regexp_replace(coalesce(u.phone, ''), '\D', '', 'g')
            )
          )
        )
      order by inv.accepted_at desc
      limit 1
    ) i on true
    where m.home_id = p_home_id
      and m.role = 'co_owner'
  ), '[]'::jsonb);
end;
$$;

comment on function public.list_co_owners(uuid) is
  'Accepted co-owners for a home owner or co-owner. Reads household.memberships where role is co_owner.';

revoke all on function public.list_co_owners(uuid) from public, anon;
grant execute on function public.list_co_owners(uuid) to authenticated;

create or replace function public.remove_co_owner(p_home_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_removed int;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or p_user_id is null or p_user_id = v_uid or not household.caller_is_owner(p_home_id) then
    raise exception 'not allowed';
  end if;
  delete from household.memberships
  where home_id = p_home_id
    and user_id = p_user_id
    and role = 'co_owner'
    and is_owner = false;
  get diagnostics v_removed = row_count;
  if v_removed = 0 then
    raise exception 'not allowed';
  end if;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

comment on function public.remove_co_owner(uuid, uuid) is
  'Owner-only removal of a co-owner membership.';

revoke all on function public.remove_co_owner(uuid, uuid) from public, anon;
grant execute on function public.remove_co_owner(uuid, uuid) to authenticated;

create or replace function public.list_helper_invites(p_home_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', i.id,
      'name', i.helper_name,
      'contact', i.contact,
      'role_label', i.role_label,
      'created_at', i.created_at,
      'expires_at', i.expires_at
    ) order by i.created_at desc)
    from household.magic_invites i
    where i.home_id = p_home_id
      and i.role_label is distinct from 'co_owner'
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now()
  ), '[]'::jsonb);
end;
$$;

comment on function public.list_helper_invites(uuid) is
  'Pending helper invites. Accepted invites drop out because accepted_at is set.';

revoke all on function public.list_helper_invites(uuid) from public, anon;
grant execute on function public.list_helper_invites(uuid) to authenticated;
