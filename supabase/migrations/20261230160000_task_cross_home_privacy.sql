-- A provider reading tasks in their other homes gets the task and the label they need.
-- The response does not include that home's provider directory, and it does not include
-- another provider's id. An assigned task says Assigned to you. A moved task says the
-- stored type, matched exactly.
--
-- This replaces public.provider_tasks_across_homes from 20261230140000_task_assignee_access.sql.
-- That earlier version returned every provider id and name in the home.

create or replace function household.task_kind_label(p_kind text)
returns text
language sql
immutable
set search_path to ''
as $function$
  select case coalesce(p_kind, '')
    when 'house_manager' then 'House manager'
    when 'cleaner' then 'Cleaner'
    when 'dog_walker' then 'Dog walker'
    when 'pet_sitter' then 'Pet sitter'
    when 'babysitter' then 'Babysitter'
    when 'teacher' then 'Teacher'
    when 'piano_teacher' then 'Piano teacher'
    when 'music_teacher' then 'Music teacher'
    when 'tutor' then 'Tutor'
    when 'language_tutor' then 'Language tutor'
    when 'nurse' then 'Nurse'
    when 'plumber' then 'Plumber'
    when 'electrician' then 'Electrician'
    when 'hvac' then 'HVAC'
    when 'handyman' then 'Handyman'
    when 'other' then 'Other'
    else 'provider'
  end;
$function$;

revoke all on function household.task_kind_label(text) from public, anon, authenticated;

create or replace function public.provider_tasks_across_homes()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('provider-tasks:' || v_uid::text, 600, interval '1 hour');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'home_id', h.id,
      'home_name', h.name,
      'home_address', h.address,
      'sp_id', roles.sp_id,
      'tasks', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', r.record_id,
          'updated_at', r.updated_at,
          'assignee_label', case
            when coalesce(r.payload->>'taskSpId', '') = roles.sp_id then 'Assigned to you'
            when coalesce(r.payload->>'taskSpKind', '') <> '' then 'Any ' || household.task_kind_label(r.payload->>'taskSpKind')
            else 'Not assigned'
          end,
          'payload', (
              case
                when coalesce(r.payload->>'taskSpId', '') = roles.sp_id then r.payload - 'taskPastSpId'
                else r.payload - 'taskPastSpId' - 'taskSpId'
              end
            )
            || jsonb_build_object(
              'providerIds', case
                when coalesce(r.payload->>'taskSpId', '') = roles.sp_id then jsonb_build_array(roles.sp_id)
                else '["all"]'::jsonb
              end
            )
        ) order by r.updated_at desc), '[]'::jsonb)
        from household.records r
        where r.home_id = h.id
          and r.kind = 'note'
          and r.deleted_at is null
          and household.note_group_for_payload(r.payload) = 'tasks'
          and exists (
            select 1
            from household.records p
            cross join lateral unnest(household.provider_kind_list(p.payload)) as held(kind)
            where p.home_id = h.id
              and p.kind = 'provider'
              and p.record_id = roles.sp_id
              and p.deleted_at is null
              and household.note_visible_to_provider(r.payload, roles.sp_id, held.kind)
          )
      )
    ) order by h.name)
    from (
      select m.home_id, m.sp_id
      from household.memberships m
      where m.user_id = v_uid and m.role = 'provider' and m.sp_id is not null
      union
      select p.home_id, p.sp_id
      from household.provider_memberships p
      where p.user_id = v_uid
    ) roles
    join household.homes h on h.id = roles.home_id
    where not household.provider_lacks_home_access(roles.home_id, roles.sp_id)
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.provider_tasks_across_homes() from public, anon;
grant execute on function public.provider_tasks_across_homes() to authenticated, service_role;
