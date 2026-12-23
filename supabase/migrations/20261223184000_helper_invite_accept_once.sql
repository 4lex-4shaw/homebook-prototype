-- A helper invite token can be reopened by the account that already accepted it.
-- A second signed-in account must not reuse that token and join as the same sp_id.
-- Apply after 20261223183000_provider_own_payout_pull.sql.
-- Do not run this from the coding agent against the live project.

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

  -- Same helper may reopen an accepted link. Any other account is refused,
  -- including when accepted_by is missing but that provider is already joined.
  if v_row.accepted_at is not null
     and v_row.accepted_by is distinct from v_uid
     and not (
       v_member.user_id is not null
       and v_member.role = 'provider'
       and (v_row.sp_id is null or v_member.sp_id is not distinct from v_row.sp_id)
     ) then
    raise exception 'invite ended';
  end if;
  if v_row.sp_id is not null and exists (
    select 1
    from household.memberships m
    where m.home_id = v_row.home_id
      and m.role = 'provider'
      and m.sp_id = v_row.sp_id
      and m.user_id is distinct from v_uid
  ) then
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

comment on function public.accept_magic_invite(text) is
  'Signed-in helper joins from a magic invite. The accepting account may reopen the same link. A different account cannot reuse an accepted token or join as an sp_id that already belongs to someone else.';
