-- Keep one open helper invite per contact, mark every matching invite accepted,
-- and hide invites for helpers who already joined.
-- Apply after 20261223160000_e2e_sync_confirm_invoice_proposal.sql.
-- Apply after 20261223180000_confirm_live_revoke_proposal_limits.sql.
-- Do not run this from the coding agent against the live project.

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
  if v_sp is not null and exists (
    select 1
    from household.memberships m
    where m.home_id = p_home_id
      and m.role = 'provider'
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
  where home_id = v_row.home_id
    and revoked_at is null
    and role_label is distinct from 'co_owner'
    and (
      id = v_row.id
      or lower(contact) = lower(v_row.contact)
      or (v_row.sp_id is not null and sp_id = v_row.sp_id)
    );
  insert into household.memberships (home_id, user_id, role, is_owner, sp_id)
  values (v_row.home_id, v_uid, 'provider', false, v_row.sp_id)
  on conflict (home_id, user_id) do update
    set sp_id = coalesce(excluded.sp_id, household.memberships.sp_id)
    where household.memberships.role = 'provider';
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
      and not exists (
        select 1
        from household.memberships m
        where m.home_id = i.home_id
          and m.role = 'provider'
          and i.sp_id is not null
          and m.sp_id = i.sp_id
      )
      and i.id = (
        select i2.id
        from household.magic_invites i2
        where i2.home_id = i.home_id
          and i2.role_label is distinct from 'co_owner'
          and i2.accepted_at is null
          and i2.revoked_at is null
          and i2.expires_at > now()
          and lower(i2.contact) = lower(i.contact)
        order by i2.created_at desc
        limit 1
      )
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_helper_invites(uuid) from public, anon;
grant execute on function public.list_helper_invites(uuid) to authenticated;
