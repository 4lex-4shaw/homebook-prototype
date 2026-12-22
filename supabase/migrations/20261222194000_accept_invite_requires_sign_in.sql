-- Opening a helper invite must not mark it accepted before the helper signs in.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261222193000_message_media_and_voice.sql.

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
  where id = v_row.id;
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
