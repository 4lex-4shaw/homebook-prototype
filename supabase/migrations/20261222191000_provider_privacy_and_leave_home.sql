-- Access and privacy follow-ups:
-- 1. provider_pull hides door/Wi-Fi bodies until the visit window, matching the vault.
-- 2. provider_pull strips owner-private confirmProfile notes from visit rows.
-- 3. A co-owner can leave the home without asking another admin to remove them.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261222190200_vendor_pass_list_revoke.sql.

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
  v_home household.homes;
  v_records jsonb;
  v_lock boolean := true;
  v_open boolean := false;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('provider-pull:' || v_uid::text, 600, interval '1 hour');
  select sp_id into v_sp
  from household.memberships
  where home_id = p_home_id and user_id = v_uid and role = 'provider';
  if v_sp is null then
    raise exception 'not a member';
  end if;
  select * into v_home from household.homes where id = p_home_id;
  if not found then
    raise exception 'home not found';
  end if;
  select payload->>'kind' into v_kind
  from household.records
  where home_id = p_home_id and kind = 'provider' and record_id = v_sp and deleted_at is null;
  select visit_window_lock into v_lock
  from household.vault_settings
  where home_id = p_home_id;
  v_open := (not coalesce(v_lock, true)) or household.helper_in_visit_window(p_home_id, v_sp);
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'kind', r.kind,
    'id', r.record_id,
    'payload', case
      when r.kind = 'provider' then r.payload - 'notes' - 'rate' - 'venmo' - 'zelle' - 'bio'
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
        and household.note_visible_to_provider(r.payload, v_sp, v_kind)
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

comment on function public.provider_pull(uuid) is
  'Helpers read their visits and visible notes. Door and Wi-Fi bodies stay blank until the visit window. Owner-private confirm profiles are omitted.';

create or replace function public.leave_co_owner(p_home_id uuid)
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
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  delete from household.memberships
  where home_id = p_home_id
    and user_id = v_uid
    and role = 'co_owner'
    and is_owner = false;
  get diagnostics v_removed = row_count;
  if v_removed = 0 then
    raise exception 'not allowed';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.leave_co_owner(uuid) from public, anon;
grant execute on function public.leave_co_owner(uuid) to authenticated;

comment on function public.leave_co_owner(uuid) is
  'A co-owner leaves the home. The primary owner cannot leave through this RPC.';
