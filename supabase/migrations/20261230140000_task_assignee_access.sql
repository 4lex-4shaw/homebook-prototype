-- A task can be assigned only to a provider who currently has access to that home.
-- Access means a provider membership, and neither a removed directory row nor a revocation.
-- A directory row can still say active after access was revoked. That row is not enough.
--
-- This starts from the task functions in 20261230120000_task_category.sql.
-- Those replacements were checked against the live definitions on project
-- ffhmsxgqzmljpyyidfrz. Each live body matches the last repo definition of that
-- function, and the task migration keeps every live clause:
--   household.note_group_for_payload matches 20261224180000, plus the tasks group.
--   household.kind_allowed_for_note_group matches 20261228010000, plus tasks => false.
--   household.note_visible_to_provider matches 20261228010000, plus the tasks branch.
--   household.drop_provider_home_access matches 20261225200000, plus the home lock
--     and the task move.
--   public.leave_home matches 20261224210000. The migration adds only the home lock
--     to whichever leave_home body is installed.
-- This file does not replace those again.

create or replace function household.provider_has_home_access(p_home_id uuid, p_sp_id text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(p_sp_id, '') <> ''
    and not household.provider_lacks_home_access(p_home_id, p_sp_id)
    and (
      exists (
        select 1 from household.memberships m
        where m.home_id = p_home_id and m.role = 'provider' and m.sp_id = p_sp_id
      )
      or exists (
        select 1 from household.provider_memberships p
        where p.home_id = p_home_id and p.sp_id = p_sp_id
      )
    );
$function$;

revoke all on function household.provider_has_home_access(uuid, text) from public, anon, authenticated;

-- Same body as 20261230120000, except an assignment now requires current home access.
create or replace function household.guard_task_record()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_payload jsonb := coalesce(new.payload, '{}'::jsonb);
  v_old jsonb := '{}'::jsonb;
  v_is_task boolean;
  v_was_task boolean := false;
  v_keep boolean := false;
  v_sp text;
  v_kind text;
  v_past text;
  v_stamp text;
  v_provider jsonb;
  v_provider_deleted timestamptz;
  v_found boolean;
  v_next jsonb;
begin
  if new.kind <> 'note' or new.deleted_at is not null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- On an upsert this runs before the UPDATE trigger, which has the stored row to compare with.
    if exists (
      select 1 from household.records r
      where r.home_id = new.home_id and r.kind = new.kind and r.record_id = new.record_id
    ) then
      return new;
    end if;
  elsif old.deleted_at is null then
    v_old := coalesce(old.payload, '{}'::jsonb);
    v_was_task := household.note_group_for_payload(v_old) = 'tasks';
  end if;

  v_is_task := household.note_group_for_payload(v_payload) = 'tasks';
  if not v_is_task and not v_was_task then
    return new;
  end if;
  if not v_is_task then
    v_payload := v_payload || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('taskDoneAt', v_old -> 'taskDoneAt'));
  end if;

  v_sp := coalesce(v_payload->>'taskSpId', '');
  v_kind := coalesce(v_payload->>'taskSpKind', '');
  v_past := coalesce(v_payload->>'taskPastSpId', '');
  v_stamp := coalesce(v_payload->>'taskAssignedAt', '');

  if v_was_task then
    v_keep := not v_is_task
      or household.task_stamp(v_payload) is null
      or household.task_stamp(v_payload) <= coalesce(household.task_stamp(v_old), '-infinity'::timestamptz);
    if v_keep then
      v_sp := coalesce(v_old->>'taskSpId', '');
      v_kind := coalesce(v_old->>'taskSpKind', '');
      v_past := coalesce(v_old->>'taskPastSpId', '');
      v_stamp := coalesce(v_old->>'taskAssignedAt', '');
    elsif v_sp = '' then
      v_kind := coalesce(nullif(v_old->>'taskSpKind', ''), v_kind);
      v_past := coalesce(nullif(v_old->>'taskSpId', ''), nullif(v_old->>'taskPastSpId', ''), v_past);
    end if;
  end if;

  if v_sp <> '' then
    select r.payload, r.deleted_at into v_provider, v_provider_deleted
    from household.records r
    where r.home_id = new.home_id and r.kind = 'provider' and r.record_id = v_sp;
    v_found := found;
    -- The stored type is the one held when the task was assigned. A later change of type does not move it.
    if v_found and (not v_keep or v_kind = '') then
      v_kind := coalesce(nullif(v_provider->>'kind', ''), v_kind);
    end if;
    if not v_found
      or v_provider_deleted is not null
      or not household.provider_has_home_access(new.home_id, v_sp) then
      -- The new choice has no access. Go back to where the task was, unless that person has no access either.
      if v_was_task and not v_keep and coalesce(v_old->>'taskSpId', '') <> v_sp
        and household.provider_has_home_access(new.home_id, coalesce(v_old->>'taskSpId', '')) then
        v_sp := coalesce(v_old->>'taskSpId', '');
        v_kind := coalesce(v_old->>'taskSpKind', '');
        v_past := coalesce(v_old->>'taskPastSpId', '');
        v_stamp := coalesce(v_old->>'taskAssignedAt', '');
      else
        -- A rejected assignment keeps the type this task already had.
        -- A later change of the provider's type must not move a task that was never reassigned.
        if v_was_task then
          v_kind := coalesce(nullif(v_old->>'taskSpKind', ''), v_kind);
        end if;
        v_past := v_sp;
        v_sp := '';
        v_stamp := household.task_stamp_text(greatest(
          pg_catalog.clock_timestamp(),
          coalesce(household.task_stamp(jsonb_build_object('taskAssignedAt', v_stamp)), '-infinity'::timestamptz) + interval '1 millisecond'
        ));
      end if;
    end if;
  end if;

  v_next := household.task_payload(v_payload, v_sp, v_kind, v_past, v_stamp);
  if v_next is distinct from new.payload then
    new.payload := v_next;
    -- The sender holds the same updated_at. Without a newer one it would keep its own copy.
    new.updated_at := new.updated_at + interval '1 millisecond';
  end if;
  return new;
end;
$function$;

-- Revoking access can leave the directory row marked active. Move that provider's tasks then too.
create or replace function household.move_tasks_when_access_revoked()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform household.recategorize_provider_tasks(new.home_id, new.sp_id);
  return null;
end;
$function$;

drop trigger if exists provider_access_revocations_move_tasks on household.provider_access_revocations;
create trigger provider_access_revocations_move_tasks
  after insert on household.provider_access_revocations
  for each row execute function household.move_tasks_when_access_revoked();

revoke all on function household.move_tasks_when_access_revoked() from public, anon, authenticated;

-- Owners choose from providers who currently have access, not from every directory row.
create or replace function public.home_task_assignees(p_home_id uuid)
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
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.hit_limit('task-assignees:' || v_uid::text, 240, interval '1 hour');
  return coalesce((
    select jsonb_agg(r.record_id order by r.payload->>'name', r.record_id)
    from household.records r
    where r.home_id = p_home_id
      and r.kind = 'provider'
      and r.deleted_at is null
      and household.provider_has_home_access(p_home_id, r.record_id)
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.home_task_assignees(uuid) from public, anon;
grant execute on function public.home_task_assignees(uuid) to authenticated, service_role;

-- Same list as 20261230120000, plus the provider names that belong to each home.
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
      'providers', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', p.record_id,
          'name', coalesce(p.payload->>'name', '')
        ) order by p.record_id), '[]'::jsonb)
        from household.records p
        where p.home_id = h.id
          and p.kind = 'provider'
          and p.deleted_at is null
      ),
      'tasks', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', r.record_id,
          'payload', r.payload,
          'updated_at', r.updated_at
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

-- Tasks already pointing at a provider with no current access move under the stored type.
do $move$
declare
  v_home uuid;
  v_sp text;
begin
  for v_home, v_sp in
    select distinct r.home_id, r.payload->>'taskSpId'
    from household.records r
    where r.kind = 'note'
      and r.deleted_at is null
      and household.note_group_for_payload(r.payload) = 'tasks'
      and coalesce(r.payload->>'taskSpId', '') <> ''
      and not household.provider_has_home_access(r.home_id, r.payload->>'taskSpId')
  loop
    perform household.recategorize_provider_tasks(v_home, v_sp);
  end loop;
end;
$move$;
