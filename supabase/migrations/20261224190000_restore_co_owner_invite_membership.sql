-- Reopening a co-owner invite must put the invitee back on the home when
-- they were removed after an earlier accept. The invite row can stay accepted
-- while membership is gone, and the client then reports that the home is not
-- on the account.
-- Apply after merge. Do not run this from the coding agent against production.
-- Redeploy accept-magic-invite after this migration.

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

  if v_member.user_id is not null and v_member.role = 'customer' and v_member.is_owner then
    raise exception 'invite is for the invited co-owner';
  end if;

  if v_row.accepted_at is not null then
    if v_row.accepted_by is distinct from p_user_id
      and (v_member.user_id is null or v_member.role is distinct from 'co_owner') then
      raise exception 'invite used';
    end if;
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
    and accepted_at is null;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'home_id', v_row.home_id,
    'role', 'co_owner',
    'already_accepted', v_row.accepted_at is not null
  );
end;
$$;

comment on function public.service_accept_co_owner_invite(uuid, uuid) is
  'Service-only one-tap accept. Restores co-owner membership when the same person reopens an invite after being removed.';

revoke all on function public.service_accept_co_owner_invite(uuid, uuid) from public, anon, authenticated;
grant execute on function public.service_accept_co_owner_invite(uuid, uuid) to service_role;
