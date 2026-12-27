-- House managers can open every Homebook slice. Other trades stay category-gated.
-- Auto notes keep providerIds ["all"] so a provider added later still sees them.
-- Named assignments and owner-only notes stay unchanged.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261224180000_note_category_provider_gating.sql.

create or replace function household.kind_allowed_for_note_group(p_kind text, p_group text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when coalesce(p_kind, '') = 'house_manager' then true
    when p_group = 'pets' then coalesce(p_kind, '') in ('dog_walker', 'pet_sitter', 'babysitter')
    when p_group = 'family' then coalesce(p_kind, '') in (
      'teacher', 'piano_teacher', 'music_teacher', 'tutor', 'language_tutor', 'babysitter', 'nurse'
    )
    else coalesce(p_kind, '') in ('cleaner', 'plumber', 'electrician', 'hvac', 'handyman')
  end;
$$;

revoke all on function household.kind_allowed_for_note_group(text, text) from public, anon, authenticated;

create or replace function household.note_visible_to_provider(p_payload jsonb, p_sp text, p_kind text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select household.kind_allowed_for_note_group(p_kind, household.note_group_for_payload(p_payload))
    and case
      when pg_catalog.jsonb_typeof(p_payload -> 'providerIds') = 'array'
        and pg_catalog.jsonb_array_length(p_payload -> 'providerIds') = 0
      then false
      when coalesce(p_kind, '') = 'house_manager'
      then true
      when pg_catalog.jsonb_typeof(p_payload -> 'providerIds') = 'array'
        and exists (
          select 1
          from pg_catalog.jsonb_array_elements_text(p_payload -> 'providerIds') as assigned(id)
          where assigned.id <> '' and assigned.id <> 'all'
        )
      then (p_payload -> 'providerIds') ? p_sp
      else pg_catalog.jsonb_typeof(p_payload -> 'audience') = 'array'
        and (
          (p_payload -> 'audience') ? 'all'
          or (p_payload -> 'audience') ? coalesce(p_kind, '')
        )
    end;
$$;

revoke all on function household.note_visible_to_provider(jsonb, text, text) from public, anon, authenticated;

comment on function household.note_visible_to_provider(jsonb, text, text) is
  'House managers see every non-private note. Other trades stay category-gated. Named people win after that. ["all"] or a missing list uses the trade tags. An empty list stays with the owner.';
