-- Co-owner member_push must not write a blank phone into household.homes.
-- coalesce('', phone) keeps the empty string, which fails homes_phone_check
-- (null or 7 to 15 digits). Treat a blank or whitespace phone as omitted,
-- matching public.home_push btrim/nullif handling, and leave the stored
-- number unchanged.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261222150000_one_tap_co_owner_accept.sql.

create or replace function public.member_push(p_home_id uuid, p_records jsonb, p_profile jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_phone_raw text;
  v_phone text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not exists (
    select 1 from household.memberships
    where home_id = p_home_id and user_id = v_uid and role = 'co_owner'
  ) then
    raise exception 'not allowed';
  end if;
  if p_profile is not null then
    v_phone := null;
    if pg_catalog.jsonb_typeof(p_profile) = 'object' and pg_catalog.jsonb_exists(p_profile, 'phone') then
      v_phone_raw := pg_catalog.btrim(pg_catalog.coalesce(p_profile->>'phone', ''));
      if v_phone_raw <> '' then
        if pg_catalog.char_length(v_phone_raw) > 40
          or pg_catalog.char_length(pg_catalog.regexp_replace(v_phone_raw, '[^0-9]', '', 'g')) < 7
          or pg_catalog.char_length(pg_catalog.regexp_replace(v_phone_raw, '[^0-9]', '', 'g')) > 15
        then
          raise exception 'invalid phone';
        end if;
        v_phone := v_phone_raw;
      end if;
    end if;
    update household.homes
    set
      name = coalesce(nullif(p_profile->>'name', ''), name),
      address = coalesce(p_profile->>'address', address),
      phone = coalesce(v_phone, phone),
      updated_at = now()
    where id = p_home_id;
  end if;
  if p_records is not null then
    for v_item in select value from jsonb_array_elements(p_records)
    loop
      insert into household.records (home_id, kind, record_id, payload, updated_at, deleted_at)
      values (
        p_home_id,
        v_item->>'kind',
        v_item->>'id',
        coalesce(v_item->'payload', '{}'::jsonb),
        coalesce((v_item->>'updated_at')::timestamptz, now()),
        case when v_item->>'deleted_at' is null or v_item->>'deleted_at' = '' then null else (v_item->>'deleted_at')::timestamptz end
      )
      on conflict (home_id, kind, record_id) do update
        set payload = excluded.payload,
            updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at;
    end loop;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.member_push(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.member_push(uuid, jsonb, jsonb) to authenticated;

comment on function public.member_push(uuid, jsonb, jsonb) is
  'Co-owners write household rows without the recovery key. Helpers cannot call this. Transfer and delete stay owner-only. A blank phone is left unchanged.';
