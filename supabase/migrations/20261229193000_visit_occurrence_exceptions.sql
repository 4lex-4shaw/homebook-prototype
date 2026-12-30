-- One occurrence of a recurring visit can move, change provider, or cancel
-- without changing the rest of the series.
-- Apply after 20261229190000_multi_slot_recurrence.sql.
-- Provider pull and record visibility keep household.assigned_event_provider
-- so events with no provider stay hidden unless one occurrence is reassigned.
-- Do not apply this from the coding agent against production.

create table if not exists household.visit_occurrence_exceptions (
  home_id uuid not null references household.homes(id) on delete cascade,
  visit_id text not null,
  occurrence_date date not null,
  slot_id text not null,
  cancelled boolean not null default false,
  start_at timestamptz,
  end_at timestamptz,
  sp_id text,
  updated_at timestamptz not null default now(),
  primary key (home_id, visit_id, occurrence_date, slot_id),
  constraint visit_occurrence_exceptions_visit_id_check check (visit_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint visit_occurrence_exceptions_slot_id_check check (slot_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint visit_occurrence_exceptions_sp_id_check check (sp_id is null or sp_id ~ '^[A-Za-z0-9_-]{1,80}$')
);

create index if not exists visit_occurrence_exceptions_home_visit_idx
  on household.visit_occurrence_exceptions (home_id, visit_id);

alter table household.visit_occurrence_exceptions enable row level security;
revoke all on table household.visit_occurrence_exceptions from public, anon, authenticated;
grant select on table household.visit_occurrence_exceptions to authenticated;

create or replace function household.sync_visit_occurrence_exceptions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_date date;
  v_slot text;
begin
  if new.kind is distinct from 'visit' then
    return new;
  end if;
  delete from household.visit_occurrence_exceptions
  where home_id = new.home_id and visit_id = new.record_id;
  if new.deleted_at is not null then
    return new;
  end if;
  if pg_catalog.jsonb_typeof(new.payload -> 'occurrenceExceptions') is distinct from 'array' then
    return new;
  end if;
  for v_item in select value from pg_catalog.jsonb_array_elements(new.payload -> 'occurrenceExceptions')
  loop
    begin
      v_date := (v_item->>'date')::date;
    exception
      when others then
        continue;
    end;
    v_slot := coalesce(nullif(v_item->>'slotId', ''), 'slot-1');
    if v_slot !~ '^[A-Za-z0-9_-]{1,80}$' then
      continue;
    end if;
    insert into household.visit_occurrence_exceptions (
      home_id, visit_id, occurrence_date, slot_id, cancelled, start_at, end_at, sp_id, updated_at
    ) values (
      new.home_id,
      new.record_id,
      v_date,
      v_slot,
      coalesce((v_item->>'cancelled')::boolean, false),
      case when coalesce(v_item->>'start', '') = '' then null else (v_item->>'start')::timestamptz end,
      case when coalesce(v_item->>'end', '') = '' then null else (v_item->>'end')::timestamptz end,
      nullif(v_item->>'spId', ''),
      now()
    )
    on conflict (home_id, visit_id, occurrence_date, slot_id) do update
      set cancelled = excluded.cancelled,
          start_at = excluded.start_at,
          end_at = excluded.end_at,
          sp_id = excluded.sp_id,
          updated_at = now();
  end loop;
  return new;
end;
$$;

revoke all on function household.sync_visit_occurrence_exceptions() from public, anon, authenticated;

drop trigger if exists records_sync_visit_occurrence_exceptions on household.records;
create trigger records_sync_visit_occurrence_exceptions
after insert or update of payload, deleted_at, kind
on household.records
for each row
execute function household.sync_visit_occurrence_exceptions();

drop policy if exists visit_occurrence_exceptions_admin_select on household.visit_occurrence_exceptions;
create policy visit_occurrence_exceptions_admin_select
on household.visit_occurrence_exceptions
for select
to authenticated
using (household.caller_is_home_admin(home_id));

drop policy if exists visit_occurrence_exceptions_provider_select on household.visit_occurrence_exceptions;
create policy visit_occurrence_exceptions_provider_select
on household.visit_occurrence_exceptions
for select
to authenticated
using (
  exists (
    select 1
    from household.records r
    where r.home_id = visit_occurrence_exceptions.home_id
      and r.kind = 'visit'
      and r.record_id = visit_occurrence_exceptions.visit_id
      and r.deleted_at is null
      and (
        household.caller_can_select_provider_record(r.home_id, r.kind, r.record_id, r.payload)
        or visit_occurrence_exceptions.sp_id = household.provider_sp_id(r.home_id, (select auth.uid()))
      )
  )
);

alter table household.visit_occurrence_exceptions replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'household' and tablename = 'visit_occurrence_exceptions'
  ) then
    alter publication supabase_realtime add table household.visit_occurrence_exceptions;
  end if;
end $$;

create or replace function household.expand_visit_windows(
  p_payload jsonb,
  p_from timestamptz,
  p_to timestamptz
)
returns table(occurrence_start timestamptz, occurrence_end timestamptz, slot_id text, occurrence_date date)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_recurrence text := coalesce(p_payload->>'recurrence', 'none');
  v_offset integer := household.visit_tz_offset_minutes(p_payload);
  v_series date := household.visit_series_date(p_payload);
  v_from_local date;
  v_to_local date;
  v_slot record;
  v_cursor date;
  v_day date;
  v_step integer;
  v_month date;
  v_last integer;
  v_guard integer := 0;
  v_exception jsonb;
  v_start timestamptz;
  v_end timestamptz;
begin
  if coalesce(p_payload->>'status', '') = 'cancelled' then
    return;
  end if;
  if p_from is null or p_to is null or v_series is null then
    return;
  end if;
  v_from_local := household.visit_local_timestamp(p_from, v_offset)::date - 14;
  v_to_local := household.visit_local_timestamp(p_to, v_offset)::date + 14;

  if v_recurrence = 'none' or v_recurrence = '' then
    if coalesce(p_payload->>'start', '') = '' or coalesce(p_payload->>'end', '') = '' then
      return;
    end if;
    occurrence_start := (p_payload->>'start')::timestamptz;
    occurrence_end := (p_payload->>'end')::timestamptz;
    slot_id := 'once';
    occurrence_date := household.visit_local_timestamp(occurrence_start, v_offset)::date;
    if occurrence_start <= p_to and occurrence_end >= p_from then
      return next;
    end if;
    return;
  end if;

  if v_recurrence = 'monthly' then
    select s.slot_id, s.start_time, s.end_time
      into v_slot
    from household.visit_slot_rows(p_payload) s
    limit 1;
    if v_slot.slot_id is null then
      return;
    end if;
    v_month := date_trunc('month', v_series)::date;
    while v_guard < 240 loop
      v_guard := v_guard + 1;
      v_last := extract(day from (date_trunc('month', v_month) + interval '1 month - 1 day'))::integer;
      v_day := make_date(extract(year from v_month)::integer, extract(month from v_month)::integer, least(extract(day from v_series)::integer, v_last));
      exit when v_day > v_to_local;
      if v_day >= v_series and v_day >= v_from_local then
        v_exception := null;
        if pg_catalog.jsonb_typeof(p_payload -> 'occurrenceExceptions') = 'array' then
          select item into v_exception
          from pg_catalog.jsonb_array_elements(p_payload -> 'occurrenceExceptions') item
          where item->>'date' = v_day::text
            and coalesce(item->>'slotId', v_slot.slot_id) = v_slot.slot_id
          limit 1;
        end if;
        if coalesce((v_exception->>'cancelled')::boolean, false) then
          v_month := (v_month + interval '1 month')::date;
          continue;
        end if;
        v_start := coalesce(nullif(v_exception->>'start', '')::timestamptz, household.visit_utc_from_local(v_day + v_slot.start_time, v_offset));
        v_end := coalesce(nullif(v_exception->>'end', '')::timestamptz, household.visit_utc_from_local(v_day + v_slot.end_time, v_offset));
        if v_start <= p_to and v_end >= p_from then
          occurrence_date := household.visit_local_timestamp(v_start, v_offset)::date;
          slot_id := v_slot.slot_id;
          occurrence_start := v_start;
          occurrence_end := v_end;
          return next;
        end if;
      end if;
      v_month := (v_month + interval '1 month')::date;
    end loop;
    return;
  end if;

  v_step := case when v_recurrence = 'biweekly' then 14 else 7 end;
  v_cursor := v_series - extract(dow from v_series)::integer;
  while v_guard < 400 and v_cursor <= v_to_local loop
    v_guard := v_guard + 1;
    for v_slot in select * from household.visit_slot_rows(p_payload)
    loop
      v_day := v_cursor + v_slot.weekday;
      if v_day < v_series or v_day < v_from_local or v_day > v_to_local then
        continue;
      end if;
      v_exception := null;
      if pg_catalog.jsonb_typeof(p_payload -> 'occurrenceExceptions') = 'array' then
        select item into v_exception
        from pg_catalog.jsonb_array_elements(p_payload -> 'occurrenceExceptions') item
        where item->>'date' = v_day::text
          and coalesce(item->>'slotId', v_slot.slot_id) = v_slot.slot_id
        limit 1;
      end if;
      if coalesce((v_exception->>'cancelled')::boolean, false) then
        continue;
      end if;
      v_start := coalesce(nullif(v_exception->>'start', '')::timestamptz, household.visit_utc_from_local(v_day + v_slot.start_time, v_offset));
      v_end := coalesce(nullif(v_exception->>'end', '')::timestamptz, household.visit_utc_from_local(v_day + v_slot.end_time, v_offset));
      if v_start <= p_to and v_end >= p_from then
        occurrence_date := household.visit_local_timestamp(v_start, v_offset)::date;
        slot_id := v_slot.slot_id;
        occurrence_start := v_start;
        occurrence_end := v_end;
        return next;
      end if;
    end loop;
    v_cursor := v_cursor + v_step;
  end loop;
end;
$$;

revoke all on function household.expand_visit_windows(jsonb, timestamptz, timestamptz) from public, anon, authenticated;

comment on table household.visit_occurrence_exceptions is
  'Per-day changes to a recurring visit. The series row stays intact.';

create or replace function household.visit_visible_to_provider(p_payload jsonb, p_sp text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_sp is not null
    and (
      household.assigned_event_provider('visit', p_payload) = p_sp
      or exists (
        select 1
        from pg_catalog.jsonb_array_elements(coalesce(p_payload -> 'occurrenceExceptions', '[]'::jsonb)) item
        where nullif(btrim(coalesce(item->>'spId', '')), '') = p_sp
          and coalesce((item->>'cancelled')::boolean, false) = false
      )
    );
$$;

revoke all on function household.visit_visible_to_provider(jsonb, text) from public, anon, authenticated;

create or replace function household.caller_can_select_provider_record(
  p_home uuid,
  p_kind text,
  p_record_id text,
  p_payload jsonb
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sp text;
  v_provider jsonb;
  v_kinds text[];
  v_kind text;
  v_assigned text;
begin
  if p_home is null or (select auth.uid()) is null then
    return false;
  end if;
  v_sp := household.provider_sp_id(p_home, (select auth.uid()));
  if v_sp is null then
    return false;
  end if;
  if p_kind = 'provider' then
    return p_record_id = v_sp;
  end if;
  if p_kind = 'visit' then
    return household.visit_visible_to_provider(p_payload, v_sp);
  end if;
  if p_kind = 'appointment' then
    v_assigned := household.assigned_event_provider('appointment', p_payload);
    return v_assigned is not null and v_assigned = v_sp;
  end if;
  if p_kind is distinct from 'note' then
    return false;
  end if;
  select payload into v_provider
  from household.records
  where home_id = p_home
    and kind = 'provider'
    and record_id = v_sp
    and deleted_at is null;
  v_kind := v_provider->>'kind';
  v_kinds := household.provider_kind_list(coalesce(v_provider, '{}'::jsonb));
  if coalesce(array_length(v_kinds, 1), 0) = 0 and v_kind is not null then
    v_kinds := array[v_kind];
  end if;
  return exists (
    select 1
    from unnest(v_kinds) as allowed(kind)
    where household.note_visible_to_provider(coalesce(p_payload, '{}'::jsonb), v_sp, allowed.kind)
  );
end;
$$;

revoke all on function household.caller_can_select_provider_record(uuid, text, text, jsonb) from public, anon;
grant execute on function household.caller_can_select_provider_record(uuid, text, text, jsonb) to authenticated;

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
  v_sp := household.provider_sp_id(p_home_id, v_uid);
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
      or (r.kind = 'visit' and household.visit_visible_to_provider(r.payload, v_sp))
      or (r.kind = 'appointment' and household.assigned_event_provider('appointment', r.payload) = v_sp)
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

create or replace function household.occurrence_provider(p_payload jsonb, p_date date, p_slot text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    (
      select nullif(btrim(coalesce(item->>'spId', '')), '')
      from pg_catalog.jsonb_array_elements(coalesce(p_payload -> 'occurrenceExceptions', '[]'::jsonb)) item
      where item->>'date' = p_date::text
        and coalesce(item->>'slotId', p_slot) = p_slot
      limit 1
    ),
    household.assigned_event_provider('visit', p_payload)
  );
$$;

revoke all on function household.occurrence_provider(jsonb, date, text) from public, anon, authenticated;

-- One-time visits still use the stored start and end. Recurring visits open the
-- window only for the provider assigned to that occurrence.
create or replace function household.helper_in_visit_window(p_home_id uuid, p_sp_id text, p_now timestamptz default now())
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from household.records r
    where r.home_id = p_home_id
      and r.kind = 'visit'
      and r.deleted_at is null
      and household.visit_visible_to_provider(r.payload, p_sp_id)
      and coalesce(r.payload->>'status', '') <> 'cancelled'
      and (
        (
          coalesce(nullif(r.payload->>'recurrence', ''), 'none') = 'none'
          and household.assigned_event_provider('visit', r.payload) = p_sp_id
          and r.payload->>'start' is not null
          and r.payload->>'end' is not null
          and p_now >= ((r.payload->>'start')::timestamptz - interval '30 minutes')
          and p_now <= ((r.payload->>'end')::timestamptz + interval '30 minutes')
        )
        or (
          coalesce(nullif(r.payload->>'recurrence', ''), 'none') <> 'none'
          and exists (
            select 1
            from household.expand_visit_windows(
              r.payload,
              p_now - interval '8 days',
              p_now + interval '8 days'
            ) w
            where household.occurrence_provider(r.payload, w.occurrence_date, w.slot_id) = p_sp_id
              and p_now >= (w.occurrence_start - interval '30 minutes')
              and p_now <= (w.occurrence_end + interval '30 minutes')
          )
        )
      )
  );
$$;

create or replace function public.provider_schedule_across_homes()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('provider-schedule:' || v_uid::text, 120, interval '1 hour');
  perform household.ensure_account_from_membership(v_uid);
  return coalesce((
    select jsonb_agg(home_row order by home_row->>'home_name')
    from (
      select jsonb_build_object(
        'home_id', h.id,
        'home_name', h.name,
        'home_address', h.address,
        'sp_id', roles.sp_id,
        'visits', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', r.record_id,
            'spId', r.payload->>'spId',
            'start', r.payload->>'start',
            'end', r.payload->>'end',
            'status', coalesce(r.payload->>'status', 'scheduled'),
            'title', coalesce(r.payload->>'title', ''),
            'kind', coalesce(r.payload->>'kind', 'booking'),
            'recurrence', coalesce(r.payload->>'recurrence', 'none'),
            'recurrenceSlots', coalesce(r.payload -> 'recurrenceSlots', '[]'::jsonb),
            'scheduleDate', r.payload->>'scheduleDate',
            'occurrenceExceptions', coalesce(r.payload -> 'occurrenceExceptions', '[]'::jsonb),
            'checkedInAt', r.payload->>'checkedInAt',
            'checkedOutAt', r.payload->>'checkedOutAt'
          ) order by r.payload->>'start')
          from household.records r
          where r.home_id = h.id
            and r.kind = 'visit'
            and r.deleted_at is null
            and household.visit_visible_to_provider(r.payload, roles.sp_id)
            and coalesce(r.payload->>'status', '') is distinct from 'cancelled'
        ), '[]'::jsonb),
        'appointments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', r.record_id,
            'providerId', r.payload->>'providerId',
            'date', r.payload->>'date',
            'startTime', r.payload->>'startTime',
            'endTime', r.payload->>'endTime',
            'title', coalesce(r.payload->>'title', '')
          ) order by r.payload->>'date', r.payload->>'startTime')
          from household.records r
          where r.home_id = h.id
            and r.kind = 'appointment'
            and r.deleted_at is null
            and household.assigned_event_provider('appointment', r.payload) = roles.sp_id
        ), '[]'::jsonb)
      ) as home_row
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
    ) homes
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.provider_schedule_across_homes() from public, anon;
grant execute on function public.provider_schedule_across_homes() to authenticated;

create or replace function public.provider_busy_slots(p_home_id uuid, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_payload jsonb;
  v_account household.provider_accounts;
  v_user uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  perform household.hit_limit('provider-busy:' || v_uid::text, 180, interval '1 hour');
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  select payload into v_payload
  from household.records
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;
  if v_payload is null then
    raise exception 'provider not found';
  end if;

  v_account := household.provider_account_by_keys(v_payload->>'phone', v_payload->>'email');
  v_user := v_account.user_id;
  if v_user is null then
    select coalesce(m.user_id, p.user_id) into v_user
    from household.records r
    left join household.memberships m
      on m.home_id = r.home_id and m.role = 'provider' and m.sp_id = r.record_id
    left join household.provider_memberships p
      on p.home_id = r.home_id and p.sp_id = r.record_id
    where r.home_id = p_home_id and r.kind = 'provider' and r.record_id = p_sp_id
    limit 1;
  end if;
  if v_user is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(slot order by slot->>'start')
    from (
      select jsonb_build_object(
        'start', w.occurrence_start,
        'end', w.occurrence_end,
        'label', 'Booked in-app'
      ) as slot
      from (
        select m.home_id, m.sp_id
        from household.memberships m
        where m.user_id = v_user and m.role = 'provider' and m.sp_id is not null
        union
        select p.home_id, p.sp_id
        from household.provider_memberships p
        where p.user_id = v_user
      ) roles
      join household.records r
        on r.home_id = roles.home_id
       and r.kind = 'visit'
       and r.deleted_at is null
       and household.visit_visible_to_provider(r.payload, roles.sp_id)
      cross join lateral household.expand_visit_windows(
        r.payload,
        now() - interval '7 days',
        now() + interval '90 days'
      ) w
      where roles.home_id is distinct from p_home_id
        and coalesce(r.payload->>'status', '') is distinct from 'cancelled'
        and r.payload->>'start' is not null
        and r.payload->>'end' is not null
        and household.occurrence_provider(r.payload, w.occurrence_date, w.slot_id) = roles.sp_id
    ) busy
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.provider_busy_slots(uuid, text) from public, anon;
grant execute on function public.provider_busy_slots(uuid, text) to authenticated;
