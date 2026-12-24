-- Note visibility follows the first category layer and every provider type.
-- Rooms and Furniture/Items merge into Rooms/Large Items.
-- A helper sees a note only when at least one of their types is allowed for that category.
-- Named people and trade tags still apply after that gate. Owner-only notes stay hidden.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261224150000_mark_thread_read.sql.

create or replace function household.note_group_for_payload(p_payload jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when coalesce(p_payload->>'noteGroup', '') in ('rooms_large_items', 'family', 'pets')
      then p_payload->>'noteGroup'
    when coalesce(p_payload->>'category', '') = 'pets' then 'pets'
    when coalesce(p_payload->>'category', '') = 'family' then 'family'
    else 'rooms_large_items'
  end;
$$;

revoke all on function household.note_group_for_payload(jsonb) from public, anon, authenticated;

create or replace function household.kind_allowed_for_note_group(p_kind text, p_group text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_group
    when 'pets' then coalesce(p_kind, '') in ('dog_walker', 'pet_sitter', 'babysitter')
    when 'family' then coalesce(p_kind, '') in (
      'teacher', 'piano_teacher', 'music_teacher', 'tutor', 'language_tutor', 'babysitter', 'nurse'
    )
    else coalesce(p_kind, '') in ('cleaner', 'plumber', 'electrician', 'hvac', 'handyman')
  end;
$$;

revoke all on function household.kind_allowed_for_note_group(text, text) from public, anon, authenticated;

create or replace function household.provider_kind_list(p_payload jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array(
    select distinct kind
    from (
      select nullif(p_payload->>'kind', '') as kind
      union
      select nullif(value, '') as kind
      from pg_catalog.jsonb_array_elements_text(
        case
          when pg_catalog.jsonb_typeof(p_payload -> 'kinds') = 'array' then p_payload -> 'kinds'
          else '[]'::jsonb
        end
      ) as listed(value)
    ) kinds
    where kind is not null
  ), '{}'::text[]);
$$;

revoke all on function household.provider_kind_list(jsonb) from public, anon, authenticated;

create or replace function household.note_visible_to_provider(p_payload jsonb, p_sp text, p_kind text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select household.kind_allowed_for_note_group(p_kind, household.note_group_for_payload(p_payload))
    and case
      when pg_catalog.jsonb_typeof(p_payload -> 'providerIds') = 'array'
        and exists (
          select 1
          from pg_catalog.jsonb_array_elements_text(p_payload -> 'providerIds') as assigned(id)
          where assigned.id <> '' and assigned.id <> 'all'
        )
      then (p_payload -> 'providerIds') ? p_sp
      when pg_catalog.jsonb_typeof(p_payload -> 'providerIds') = 'array'
        and pg_catalog.jsonb_array_length(p_payload -> 'providerIds') = 0
      then false
      else pg_catalog.jsonb_typeof(p_payload -> 'audience') = 'array'
        and (
          (p_payload -> 'audience') ? 'all'
          or (p_payload -> 'audience') ? coalesce(p_kind, '')
        )
    end;
$$;

revoke all on function household.note_visible_to_provider(jsonb, text, text) from public, anon, authenticated;

comment on function household.note_visible_to_provider(jsonb, text, text) is
  'Category is a hard gate. Named people win after that. ["all"] or a missing list uses the trade tags. An empty list stays with the owner.';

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
  v_provider jsonb;
  v_kinds text[];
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
  select payload into v_provider
  from household.records
  where home_id = p_home_id and kind = 'provider' and record_id = v_sp and deleted_at is null;
  v_kind := v_provider->>'kind';
  v_kinds := household.provider_kind_list(coalesce(v_provider, '{}'::jsonb));
  if coalesce(array_length(v_kinds, 1), 0) = 0 and v_kind is not null then
    v_kinds := array[v_kind];
  end if;
  select visit_window_lock into v_lock
  from household.vault_settings
  where home_id = p_home_id;
  v_open := (not coalesce(v_lock, true)) or household.helper_in_visit_window(p_home_id, v_sp);
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'kind', r.kind,
    'id', r.record_id,
    'payload', case
      when r.kind = 'provider' then r.payload - 'notes'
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
        and exists (
          select 1
          from unnest(v_kinds) as allowed(kind)
          where household.note_visible_to_provider(r.payload, v_sp, allowed.kind)
        )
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
  'Helpers read their own provider row, visits, and notes allowed by category and every tagged provider type. Owner-private notes stay hidden. Door and Wi-Fi bodies stay blank until the visit window.';
