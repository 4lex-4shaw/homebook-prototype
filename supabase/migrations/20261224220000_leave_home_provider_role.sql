-- leave_home must drop a provider role stored in household.provider_memberships.
-- A co-owner who is also a provider on the same home keeps the co-owner row.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261224210000_leave_home.sql and 20261224200000_provider_qr_join_and_messages.sql.

create or replace function public.leave_home(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_member household.memberships;
  v_email text;
  v_sp text;
  v_removed int := 0;
  v_extra int := 0;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  perform household.hit_limit('leave-home:' || v_uid::text, 30, interval '1 hour');

  select * into v_member
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;

  select sp_id into v_sp
  from household.provider_memberships
  where home_id = p_home_id and user_id = v_uid;

  if v_member.role is null and v_sp is null then
    raise exception 'not a member';
  end if;

  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));

  if v_sp is not null then
    delete from household.provider_memberships
    where home_id = p_home_id and user_id = v_uid;
    get diagnostics v_extra = row_count;
    update household.magic_invites
    set revoked_at = now()
    where home_id = p_home_id
      and revoked_at is null
      and accepted_by = v_uid
      and role_label is distinct from 'co_owner';
    if v_email <> '' then
      delete from household.invites
      where home_id = p_home_id
        and lower(email) = v_email;
    end if;
    delete from household.invites
    where home_id = p_home_id
      and sp_id = v_sp;
  end if;

  if v_member.role = 'provider' or (v_member.role = 'customer' and v_member.is_owner = false) then
    if v_member.role = 'provider' then
      update household.magic_invites
      set revoked_at = now()
      where home_id = p_home_id
        and revoked_at is null
        and accepted_by = v_uid;
      if v_member.sp_id is not null then
        delete from household.invites
        where home_id = p_home_id
          and sp_id = v_member.sp_id;
      end if;
    end if;
    delete from household.memberships
    where home_id = p_home_id
      and user_id = v_uid
      and not (role = 'customer' and is_owner)
      and role is distinct from 'co_owner';
    get diagnostics v_removed = row_count;
  end if;

  if v_removed = 0 and v_extra = 0 then
    raise exception 'not allowed';
  end if;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.leave_home(uuid) from public, anon;
grant execute on function public.leave_home(uuid) to authenticated;

comment on function public.leave_home(uuid) is
  'A provider or household member leaves a home. A dual-role co-owner keeps the co-owner membership and drops only the provider role.';
