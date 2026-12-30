-- Tasks: a note category for work that is not tied to a room, a person, or a pet.
--
-- A task is a household.records row of kind 'note' with noteGroup 'tasks'.
--   taskSpId        the one provider it is assigned to, absent once it has moved
--   taskSpKind      that provider's type, stored at assignment so it survives removal
--   taskAssignedAt  version stamp of the assignment, compared to drop stale writes
--   taskPastSpId    the last provider it was assigned to, set when it moves
--   taskDoneAt      when an owner marked it done
--
-- Assigned: owners and that provider can read it. Moved: owners and providers of taskSpKind can.
--
-- Existing functions replaced here, each starting from the current live definition
-- on project ffhmsxgqzmljpyyidfrz:
--   household.note_group_for_payload matches 20261224180000. This adds the tasks group.
--   household.kind_allowed_for_note_group matches 20261228010000. This adds tasks => false.
--   household.note_visible_to_provider matches 20261228010000. This adds the tasks branch
--     and keeps every later clause.
--   household.drop_provider_home_access matches 20261225200000. This adds the home lock
--     and the task move, and keeps every delete.
-- public.leave_home on live matches 20261224210000. This adds one home lock to whichever
-- body is installed. See the note above that block.

create or replace function household.note_group_for_payload(p_payload jsonb)
returns text
language sql
immutable
set search_path to ''
as $function$
  select case
    when coalesce(p_payload->>'noteGroup', '') in ('rooms_large_items', 'family', 'pets', 'tasks')
      then p_payload->>'noteGroup'
    when coalesce(p_payload->>'category', '') = 'tasks' then 'tasks'
    when coalesce(p_payload->>'category', '') = 'pets' then 'pets'
    when coalesce(p_payload->>'category', '') = 'family' then 'family'
    else 'rooms_large_items'
  end;
$function$;

-- No type can read every task, so the group on its own never opens one.
create or replace function household.kind_allowed_for_note_group(p_kind text, p_group text)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select case
    when p_group = 'tasks' then false
    when coalesce(p_kind, '') = 'house_manager' then coalesce(p_group, '') in ('rooms_large_items', 'family', 'pets')
    when p_group = 'pets' then coalesce(p_kind, '') in ('dog_walker', 'pet_sitter', 'babysitter')
    when p_group = 'family' then coalesce(p_kind, '') in (
      'teacher', 'piano_teacher', 'music_teacher', 'tutor', 'language_tutor', 'babysitter', 'nurse'
    )
    else coalesce(p_kind, '') in ('cleaner', 'plumber', 'electrician', 'hvac', 'handyman')
  end;
$function$;

-- provider_pull and the records RLS policy both read notes through this function.
create or replace function household.note_visible_to_provider(p_payload jsonb, p_sp text, p_kind text)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select case
    when household.note_group_for_payload(p_payload) = 'tasks'
    then case
      when coalesce(p_payload->>'taskSpId', '') <> '' then p_payload->>'taskSpId' = coalesce(p_sp, '')
      else coalesce(p_payload->>'taskSpKind', '') <> '' and p_payload->>'taskSpKind' = coalesce(p_kind, '')
    end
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
$function$;

create or replace function household.task_stamp(p_payload jsonb)
returns timestamptz
language plpgsql
stable
set search_path to ''
as $function$
begin
  return nullif(p_payload->>'taskAssignedAt', '')::timestamptz;
exception when others then
  return null;
end;
$function$;

create or replace function household.task_stamp_text(p_at timestamptz)
returns text
language sql
stable
set search_path to ''
as $function$
  select pg_catalog.to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$function$;

-- Writes the assignment and the older sharing fields that follow from it.
create or replace function household.task_payload(
  p_payload jsonb,
  p_sp text,
  p_kind text,
  p_past text,
  p_stamp text
)
returns jsonb
language sql
immutable
set search_path to ''
as $function$
  select (
      p_payload - array['taskSpId', 'taskSpKind', 'taskPastSpId', 'taskAssignedAt', 'roomId', 'memberId', 'detail']
    )
    || pg_catalog.jsonb_build_object(
      'noteGroup', 'tasks',
      'category', 'tasks',
      'audienceMode', 'override',
      'audience', case when coalesce(p_kind, '') = '' then '[]'::jsonb else pg_catalog.jsonb_build_array(p_kind) end,
      'providerIds', pg_catalog.jsonb_build_array(case when coalesce(p_sp, '') = '' then 'all' else p_sp end)
    )
    || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'taskSpId', nullif(p_sp, ''),
      'taskSpKind', nullif(p_kind, ''),
      'taskPastSpId', case when coalesce(p_sp, '') = '' then nullif(p_past, '') end,
      'taskAssignedAt', nullif(p_stamp, '')
    ));
$function$;

-- Every device pushes whole notes, so a write can carry an assignment that is out of date, or, from a
-- cached older build, no task fields at all. The text of such a write still wins. The assignment does not.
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
    if v_found and (v_provider_deleted is not null or household.provider_is_removed(new.home_id, v_sp)) then
      -- The new choice left before this write arrived. Go back to where the task was, unless that person left too.
      if v_was_task and not v_keep and coalesce(v_old->>'taskSpId', '') <> v_sp
        and not household.provider_is_removed(new.home_id, coalesce(v_old->>'taskSpId', '')) then
        v_sp := coalesce(v_old->>'taskSpId', '');
        v_kind := coalesce(v_old->>'taskSpKind', '');
        v_past := coalesce(v_old->>'taskPastSpId', '');
        v_stamp := coalesce(v_old->>'taskAssignedAt', '');
      else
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

drop trigger if exists records_task_guard on household.records;
create trigger records_task_guard
  before insert or update on household.records
  for each row execute function household.guard_task_record();

-- Moves every task assigned to a provider in one home under that provider's stored type.
create or replace function household.recategorize_provider_tasks(p_home_id uuid, p_sp_id text)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_kind text;
  v_moved integer;
begin
  if p_home_id is null or coalesce(p_sp_id, '') = '' then
    return 0;
  end if;
  -- Same order as home_push and member_push: homes, then stats, then records.
  perform household.lock_home_for_event_decision(p_home_id);
  if not exists (select 1 from household.homes where id = p_home_id) then
    return 0;
  end if;
  select nullif(payload->>'kind', '') into v_kind
  from household.records
  where home_id = p_home_id and kind = 'provider' and record_id = p_sp_id;

  -- One millisecond, not now(): an edit typed before the move and pushed after it still saves its text.
  update household.records r
  set payload = household.task_payload(
        r.payload,
        '',
        coalesce(nullif(r.payload->>'taskSpKind', ''), v_kind),
        p_sp_id,
        household.task_stamp_text(greatest(
          pg_catalog.clock_timestamp(),
          coalesce(household.task_stamp(r.payload), '-infinity'::timestamptz) + interval '1 millisecond'
        ))
      ),
      updated_at = r.updated_at + interval '1 millisecond'
  where r.home_id = p_home_id
    and r.kind = 'note'
    and r.deleted_at is null
    and household.note_group_for_payload(r.payload) = 'tasks'
    and r.payload->>'taskSpId' = p_sp_id;
  get diagnostics v_moved = row_count;
  return v_moved;
end;
$function$;

-- A directory row can be removed by an RPC or by a pushed record. Both land here in the same transaction.
create or replace function household.move_tasks_when_provider_goes()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_was_gone boolean := false;
  v_gone boolean;
begin
  if new.kind <> 'provider' then
    return null;
  end if;
  v_gone := new.deleted_at is not null
    or coalesce(new.payload->>'removedAt', '') <> ''
    or lower(coalesce(new.payload->>'active', 'true')) = 'false';
  if tg_op = 'UPDATE' then
    v_was_gone := old.deleted_at is not null
      or coalesce(old.payload->>'removedAt', '') <> ''
      or lower(coalesce(old.payload->>'active', 'true')) = 'false';
  end if;
  if v_gone and not v_was_gone then
    perform household.recategorize_provider_tasks(new.home_id, new.record_id);
  end if;
  return null;
end;
$function$;

drop trigger if exists records_move_tasks_when_provider_goes on household.records;
create trigger records_move_tasks_when_provider_goes
  after insert or update of payload, deleted_at on household.records
  for each row execute function household.move_tasks_when_provider_goes();

-- Leaving a home keeps the directory row, so the end of the membership is the signal.
create or replace function household.move_tasks_when_provider_leaves()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_row jsonb := pg_catalog.to_jsonb(old);
  v_sp text := v_row->>'sp_id';
begin
  if coalesce(v_sp, '') = '' or coalesce(v_row->>'role', 'provider') <> 'provider' then
    return null;
  end if;
  if exists (
    select 1 from household.memberships m
    where m.home_id = old.home_id and m.role = 'provider' and m.sp_id = v_sp
  ) or exists (
    select 1 from household.provider_memberships p
    where p.home_id = old.home_id and p.sp_id = v_sp
  ) then
    return null;
  end if;
  perform household.recategorize_provider_tasks(old.home_id, v_sp);
  return null;
end;
$function$;

drop trigger if exists memberships_move_tasks_when_provider_leaves on household.memberships;
create trigger memberships_move_tasks_when_provider_leaves
  after delete on household.memberships
  for each row execute function household.move_tasks_when_provider_leaves();

drop trigger if exists provider_memberships_move_tasks_when_provider_leaves on household.provider_memberships;
create trigger provider_memberships_move_tasks_when_provider_leaves
  after delete on household.provider_memberships
  for each row execute function household.move_tasks_when_provider_leaves();

-- Realtime checks RLS against the new row, so a provider who can no longer read a task hears nothing about it.
-- Each provider can always read their own directory row. Rewriting it unchanged sends them an event to pull on,
-- and leaving updated_at alone means the rewrite can never beat an owner's edit to that provider.
create or replace function household.signal_task_hidden()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.kind <> 'note' or old.deleted_at is not null or household.note_group_for_payload(old.payload) <> 'tasks' then
    return null;
  end if;
  if new.deleted_at is null
    and new.payload->>'taskSpId' is not distinct from old.payload->>'taskSpId'
    and new.payload->>'taskSpKind' is not distinct from old.payload->>'taskSpKind' then
    return null;
  end if;
  update household.records p
  set payload = p.payload
  where p.home_id = new.home_id
    and p.kind = 'provider'
    and p.deleted_at is null
    and exists (
      select 1
      from unnest(household.provider_kind_list(p.payload)) as held(kind)
      where household.note_visible_to_provider(old.payload, p.record_id, held.kind)
        and (new.deleted_at is not null or not household.note_visible_to_provider(new.payload, p.record_id, held.kind))
    );
  return null;
end;
$function$;

drop trigger if exists records_signal_task_hidden on household.records;
create trigger records_signal_task_hidden
  after update of payload, deleted_at on household.records
  for each row execute function household.signal_task_hidden();

-- remove_provider and remove_provider_by_home both come through here. The lock is new: this function updates
-- records, and without the home lock first it could deadlock with a push or let one land between the steps.
create or replace function household.drop_provider_home_access(p_home_id uuid, p_sp_id text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform household.lock_home_for_event_decision(p_home_id);
  perform household.revoke_helper_invites(p_home_id, p_sp_id);
  perform household.recategorize_provider_tasks(p_home_id, p_sp_id);
  delete from household.memberships
  where home_id = p_home_id and role = 'provider' and sp_id = p_sp_id;
  delete from household.provider_memberships
  where home_id = p_home_id and sp_id = p_sp_id;
  delete from household.invites i
  using household.records r
  where i.home_id = p_home_id
    and r.home_id = p_home_id
    and r.kind = 'provider'
    and r.record_id = p_sp_id
    and (
      i.sp_id = p_sp_id
      or (
        coalesce(r.payload->>'email', '') <> ''
        and lower(i.email) = lower(r.payload->>'email')
      )
    );
  delete from household.invites
  where home_id = p_home_id and sp_id = p_sp_id;
end;
$function$;

-- leave_home must take the home lock before it deletes the membership, or it could deadlock with a removal of
-- the same provider. The live body is the one from 20261224210000, and a fresh database has the later one from
-- 20261224220000. This adds the lock to whichever is installed and leaves every other clause as it is.
do $patch$
declare
  v_def text := pg_catalog.pg_get_functiondef('public.leave_home(uuid)'::regprocedure);
  v_anchor constant text := 'perform household.hit_limit(''leave-home:'' || v_uid::text, 30, interval ''1 hour'');';
begin
  if position('household.lock_home_for_event_decision' in v_def) > 0 then
    return;
  end if;
  if position(v_anchor in v_def) = 0 then
    raise exception 'leave_home has changed. Add the home lock by hand.';
  end if;
  execute replace(
    v_def,
    v_anchor,
    v_anchor || E'\n  perform household.lock_home_for_event_decision(p_home_id);'
  );
end;
$patch$;

-- Tasks this account can read in every home where it is a provider.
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

revoke all on function household.task_stamp(jsonb) from public, anon, authenticated;
revoke all on function household.task_stamp_text(timestamptz) from public, anon, authenticated;
revoke all on function household.task_payload(jsonb, text, text, text, text) from public, anon, authenticated;
revoke all on function household.guard_task_record() from public, anon, authenticated;
revoke all on function household.recategorize_provider_tasks(uuid, text) from public, anon, authenticated;
revoke all on function household.move_tasks_when_provider_goes() from public, anon, authenticated;
revoke all on function household.move_tasks_when_provider_leaves() from public, anon, authenticated;
revoke all on function household.signal_task_hidden() from public, anon, authenticated;
revoke all on function public.provider_tasks_across_homes() from public, anon;
grant execute on function public.provider_tasks_across_homes() to authenticated, service_role;
