-- Owner-only list and revoke for pending co-owner magic invites.
-- Share the home reads household.magic_invites through these RPCs so a
-- revoked or deleted invite does not stay stuck in localStorage.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261221234000_vault_secret_rpc.sql.

create or replace function public.list_co_owner_invites(p_home_id uuid)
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
  if p_home_id is null or not household.caller_is_owner(p_home_id) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', i.id,
      'name', i.helper_name,
      'contact', i.contact,
      'created_at', i.created_at,
      'expires_at', i.expires_at
    ) order by i.created_at desc)
    from household.magic_invites i
    where i.home_id = p_home_id
      and i.role_label = 'co_owner'
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now()
  ), '[]'::jsonb);
end;
$$;

comment on function public.list_co_owner_invites(uuid) is
  'Pending co-owner invites for the home owner. Tokens stay hashed and are not returned.';

revoke all on function public.list_co_owner_invites(uuid) from public, anon;
grant execute on function public.list_co_owner_invites(uuid) to authenticated;

create or replace function public.revoke_co_owner_invite(p_invite_id uuid)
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
  if p_invite_id is null then
    raise exception 'not allowed';
  end if;
  select * into v_row
  from household.magic_invites
  where id = p_invite_id;
  if not found or v_row.role_label is distinct from 'co_owner' then
    raise exception 'not allowed';
  end if;
  if not household.caller_is_owner(v_row.home_id) then
    raise exception 'not allowed';
  end if;
  update household.magic_invites
  set revoked_at = now()
  where id = p_invite_id
    and revoked_at is null
    and accepted_at is null;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

comment on function public.revoke_co_owner_invite(uuid) is
  'Owner-only cancel for a pending co-owner invite. Sets revoked_at so the token can no longer be accepted.';

revoke all on function public.revoke_co_owner_invite(uuid) from public, anon;
grant execute on function public.revoke_co_owner_invite(uuid) to authenticated;
