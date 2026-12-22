-- One-tap co-owner acceptance for WhatsApp invite links.
-- household tables stay closed to service_role, so the Edge Function uses
-- these service-only RPCs. Apply after merge. Do not run this from the
-- coding agent against production.
-- Apply after 20261222013000_home_media_storage_rls.sql.
-- Deploy accept-magic-invite with verify_jwt false after this migration.

create or replace function public.auth_user_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id
  from auth.users u
  where p_email is not null
    and length(trim(p_email)) > 2
    and lower(u.email) = lower(trim(p_email))
  limit 1;
$$;

comment on function public.auth_user_id_by_email(text) is
  'Service-only lookup of auth.users by email for one-tap co-owner invites.';

revoke all on function public.auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_id_by_email(text) to service_role;

create or replace function public.service_magic_invite_by_hash(p_token_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row household.magic_invites;
  v_home household.homes;
begin
  if p_token_hash is null or length(trim(p_token_hash)) < 32 then
    return null;
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = trim(p_token_hash);
  if not found then
    return null;
  end if;
  select * into v_home from household.homes where id = v_row.home_id;
  return pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'home_id', v_row.home_id,
    'helper_name', v_row.helper_name,
    'role_label', v_row.role_label,
    'contact', v_row.contact,
    'expires_at', v_row.expires_at,
    'accepted_at', v_row.accepted_at,
    'accepted_by', v_row.accepted_by,
    'revoked_at', v_row.revoked_at,
    'home_name', coalesce(v_home.name, 'Home')
  );
end;
$$;

comment on function public.service_magic_invite_by_hash(text) is
  'Service-only invite lookup by SHA-256 token hash. Tokens stay hashed.';

revoke all on function public.service_magic_invite_by_hash(text) from public, anon, authenticated;
grant execute on function public.service_magic_invite_by_hash(text) to service_role;

create or replace function public.service_membership_for_user(p_home_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row household.memberships;
begin
  if p_home_id is null or p_user_id is null then
    return null;
  end if;
  select * into v_row
  from household.memberships
  where home_id = p_home_id
    and user_id = p_user_id;
  if not found then
    return null;
  end if;
  return pg_catalog.jsonb_build_object(
    'home_id', v_row.home_id,
    'user_id', v_row.user_id,
    'role', v_row.role,
    'is_owner', v_row.is_owner
  );
end;
$$;

comment on function public.service_membership_for_user(uuid, uuid) is
  'Service-only membership lookup used to confirm an already-accepted co-owner invite.';

revoke all on function public.service_membership_for_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.service_membership_for_user(uuid, uuid) to service_role;

create or replace function public.service_accept_co_owner_invite(p_invite_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row household.magic_invites;
  v_member household.memberships;
begin
  if p_invite_id is null or p_user_id is null then
    raise exception 'invite ended';
  end if;
  select * into v_row
  from household.magic_invites
  where id = p_invite_id
  for update;
  if not found
    or v_row.role_label is distinct from 'co_owner'
    or v_row.revoked_at is not null
    or v_row.expires_at <= now() then
    raise exception 'invite ended';
  end if;

  select * into v_member
  from household.memberships
  where home_id = v_row.home_id
    and user_id = p_user_id;

  if v_row.accepted_at is not null then
    if v_row.accepted_by is not distinct from p_user_id
      or (v_member.user_id is not null and v_member.role = 'co_owner') then
      return pg_catalog.jsonb_build_object(
        'ok', true,
        'status', 'accepted',
        'home_id', v_row.home_id,
        'role', 'co_owner',
        'already_accepted', true
      );
    end if;
    raise exception 'invite used';
  end if;

  insert into household.memberships (home_id, user_id, role, is_owner)
  values (v_row.home_id, p_user_id, 'co_owner', false)
  on conflict (home_id, user_id) do update
    set role = 'co_owner', is_owner = false, sp_id = null
    where household.memberships.role is distinct from 'customer'
       or household.memberships.is_owner = false;

  update household.magic_invites
  set accepted_at = now(),
      accepted_by = p_user_id
  where id = v_row.id
    and accepted_at is null;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'home_id', v_row.home_id,
    'role', 'co_owner',
    'already_accepted', false
  );
end;
$$;

comment on function public.service_accept_co_owner_invite(uuid, uuid) is
  'Service-only one-tap accept. Writes co-owner membership, preserves the primary owner, and sets accepted_at.';

revoke all on function public.service_accept_co_owner_invite(uuid, uuid) from public, anon, authenticated;
grant execute on function public.service_accept_co_owner_invite(uuid, uuid) to service_role;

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
      'name', coalesce(
        nullif(i.helper_name, ''),
        case
          when u.email ilike '%@invite.homebook.local' then null
          else nullif(split_part(u.email, '@', 1), '')
        end,
        'Co-owner'
      ),
      'email', case
        when u.email ilike '%@invite.homebook.local' then null
        else u.email
      end,
      'contact', coalesce(nullif(i.contact, ''), case when u.email ilike '%@invite.homebook.local' then null else u.email end, u.phone, ''),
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
  'Accepted co-owners for a home owner or co-owner. Hides synthetic invite.homebook.local emails.';

revoke all on function public.list_co_owners(uuid) from public, anon;
grant execute on function public.list_co_owners(uuid) to authenticated;
