-- A house manager is a type of cleaner who can also cover errands, family, and pets.
-- They are not senior to other providers and do not see every non-private note.
-- Named assignments still win. Owner-only notes stay hidden.
-- Shared notes are visible only when tagged to the house-manager domain
-- (cleaning, family, pets, or the house manager trade itself).
-- Apply after 20261227210000_house_manager_note_visibility.sql.
-- Do not apply this from the coding agent against production.

create or replace function household.kind_allowed_for_note_group(p_kind text, p_group text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when coalesce(p_kind, '') = 'house_manager' then coalesce(p_group, '') in ('rooms_large_items', 'family', 'pets')
    when p_group = 'pets' then coalesce(p_kind, '') in ('dog_walker', 'pet_sitter', 'babysitter')
    when p_group = 'family' then coalesce(p_kind, '') in (
      'teacher', 'piano_teacher', 'music_teacher', 'tutor', 'language_tutor', 'babysitter', 'nurse'
    )
    else coalesce(p_kind, '') in ('cleaner', 'plumber', 'electrician', 'hvac', 'handyman')
  end;
$$;

revoke all on function household.kind_allowed_for_note_group(text, text) from public, anon, authenticated;

create or replace function household.house_manager_audience_matches(p_payload jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when pg_catalog.jsonb_typeof(p_payload -> 'audience') is distinct from 'array'
      or pg_catalog.jsonb_array_length(p_payload -> 'audience') = 0
    then household.kind_allowed_for_note_group('house_manager', household.note_group_for_payload(p_payload))
    when (p_payload -> 'audience') ? 'all' then true
    else (p_payload -> 'audience') ? 'house_manager'
      or (p_payload -> 'audience') ? 'cleaner'
      or (p_payload -> 'audience') ? 'dog_walker'
      or (p_payload -> 'audience') ? 'pet_sitter'
      or (p_payload -> 'audience') ? 'babysitter'
      or (p_payload -> 'audience') ? 'teacher'
      or (p_payload -> 'audience') ? 'nurse'
  end;
$$;

revoke all on function household.house_manager_audience_matches(jsonb) from public, anon, authenticated;

create or replace function household.note_visible_to_provider(p_payload jsonb, p_sp text, p_kind text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when pg_catalog.jsonb_typeof(p_payload -> 'providerIds') = 'array'
      and pg_catalog.jsonb_array_length(p_payload -> 'providerIds') = 0
    then false
    when pg_catalog.jsonb_typeof(p_payload -> 'providerIds') = 'array'
      and exists (
        select 1
        from pg_catalog.jsonb_array_elements_text(p_payload -> 'providerIds') as assigned(id)
        where assigned.id <> '' and assigned.id <> 'all'
      )
    then (p_payload -> 'providerIds') ? p_sp
      and (
        coalesce(p_kind, '') = 'house_manager'
        or household.kind_allowed_for_note_group(p_kind, household.note_group_for_payload(p_payload))
      )
    when coalesce(p_kind, '') = 'house_manager'
    then household.house_manager_audience_matches(p_payload)
    else household.kind_allowed_for_note_group(p_kind, household.note_group_for_payload(p_payload))
      and pg_catalog.jsonb_typeof(p_payload -> 'audience') = 'array'
      and (
        (p_payload -> 'audience') ? 'all'
        or (p_payload -> 'audience') ? coalesce(p_kind, '')
      )
  end;
$$;

revoke all on function household.note_visible_to_provider(jsonb, text, text) from public, anon, authenticated;

comment on function household.kind_allowed_for_note_group(text, text) is
  'House managers may open Rooms/Large Items, Family, and Pets. Other trades stay on their category lists.';

comment on function household.house_manager_audience_matches(jsonb) is
  'Shared notes reach a house manager when tagged all, house manager, cleaner, pets trades, teacher, babysitter, or nurse.';

comment on function household.note_visible_to_provider(jsonb, text, text) is
  'Owner-only notes stay hidden. Named people win, including a house manager assigned by id. A house manager shared note must match the cleaner/family/pets domain. Other trades stay category-gated.';
