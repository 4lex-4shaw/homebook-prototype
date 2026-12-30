-- One recurring visit can hold several weekly slots, such as Monday 1-3 PM,
-- Wednesday 2-4 PM, and Friday 1:30-3:30 PM. Existing single-slot series keep
-- working after a backfill. Apply after 20261229180234_no_provider_event_privacy.sql.
-- Provider schedule and busy-slot functions keep household.assigned_event_provider
-- so events with no provider stay hidden from providers.
-- Do not apply this from the coding agent against production.

create table if not exists household.visit_recurrence_slots (
  home_id uuid not null references household.homes(id) on delete cascade,
  visit_id text not null,
  slot_id text not null,
  weekday smallint not null,
  start_time time not null,
  end_time time not null,
  updated_at timestamptz not null default now(),
  primary key (home_id, visit_id, slot_id),
  constraint visit_recurrence_slots_visit_id_check check (visit_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint visit_recurrence_slots_slot_id_check check (slot_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint visit_recurrence_slots_weekday_check check (weekday between 0 and 6),
  constraint visit_recurrence_slots_time_check check (end_time > start_time)
);

create index if not exists visit_recurrence_slots_home_visit_idx
  on household.visit_recurrence_slots (home_id, visit_id);

alter table household.visit_recurrence_slots enable row level security;
revoke all on table household.visit_recurrence_slots from public, anon, authenticated;
grant usage on schema household to authenticated;
grant select on table household.visit_recurrence_slots to authenticated;

create or replace function household.visit_tz_offset_minutes(p_payload jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select coalesce((p_payload->>'tzOffsetMinutes')::integer, 0);
$$;

create or replace function household.visit_local_timestamp(p_instant timestamptz, p_offset integer)
returns timestamp
language sql
immutable
set search_path = ''
as $$
  select ((p_instant at time zone 'UTC') - (coalesce(p_offset, 0) * interval '1 minute'));
$$;

create or replace function household.visit_utc_from_local(p_local timestamp, p_offset integer)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select (p_local + (coalesce(p_offset, 0) * interval '1 minute')) at time zone 'UTC';
$$;

create or replace function household.visit_series_date(p_payload jsonb)
returns date
language plpgsql
stable
set search_path = ''
as $$
declare
  v_offset integer := household.visit_tz_offset_minutes(p_payload);
  v_start timestamptz;
begin
  if coalesce(p_payload->>'scheduleDate', '') ~ '^\d{4}-\d{2}-\d{2}$' then
    return (p_payload->>'scheduleDate')::date;
  end if;
  if coalesce(p_payload->>'start', '') = '' then
    return null;
  end if;
  v_start := (p_payload->>'start')::timestamptz;
  return household.visit_local_timestamp(v_start, v_offset)::date;
exception
  when others then
    return null;
end;
$$;

create or replace function household.visit_slot_rows(p_payload jsonb)
returns table(slot_id text, weekday integer, start_time time, end_time time)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_item jsonb;
  v_index integer := 0;
  v_weekday integer;
  v_start time;
  v_end time;
  v_id text;
  v_found boolean := false;
  v_offset integer := household.visit_tz_offset_minutes(p_payload);
  v_local_start timestamp;
  v_local_end timestamp;
begin
  if pg_catalog.jsonb_typeof(p_payload -> 'recurrenceSlots') = 'array' then
    for v_item in select value from pg_catalog.jsonb_array_elements(p_payload -> 'recurrenceSlots')
    loop
      v_index := v_index + 1;
      begin
        v_weekday := (v_item->>'weekday')::integer;
        v_start := (v_item->>'startTime')::time;
        v_end := (v_item->>'endTime')::time;
      exception
        when others then
          continue;
      end;
      if v_weekday is null or v_weekday < 0 or v_weekday > 6 then
        continue;
      end if;
      if v_start is null or v_end is null or v_end <= v_start then
        continue;
      end if;
      v_id := coalesce(nullif(v_item->>'id', ''), 'slot-' || v_index::text);
      if v_id !~ '^[A-Za-z0-9_-]{1,80}$' then
        v_id := 'slot-' || v_index::text;
      end if;
      v_found := true;
      slot_id := v_id;
      weekday := v_weekday;
      start_time := v_start;
      end_time := v_end;
      return next;
    end loop;
  end if;
  if v_found then
    return;
  end if;
  if coalesce(p_payload->>'recurrence', 'none') in ('weekly', 'biweekly', 'monthly')
     and coalesce(p_payload->>'start', '') <> ''
     and coalesce(p_payload->>'end', '') <> '' then
    begin
      v_local_start := household.visit_local_timestamp((p_payload->>'start')::timestamptz, v_offset);
      v_local_end := household.visit_local_timestamp((p_payload->>'end')::timestamptz, v_offset);
      slot_id := 'slot-1';
      weekday := extract(dow from v_local_start)::integer;
      start_time := v_local_start::time;
      end_time := v_local_end::time;
      if end_time > start_time then
        return next;
      end if;
    exception
      when others then
        return;
    end;
  end if;
end;
$$;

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
begin
  if coalesce(p_payload->>'status', '') = 'cancelled' then
    return;
  end if;
  if p_from is null or p_to is null or v_series is null then
    return;
  end if;
  v_from_local := household.visit_local_timestamp(p_from, v_offset)::date;
  v_to_local := household.visit_local_timestamp(p_to, v_offset)::date;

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
        occurrence_date := v_day;
        slot_id := v_slot.slot_id;
        occurrence_start := household.visit_utc_from_local(v_day + v_slot.start_time, v_offset);
        occurrence_end := household.visit_utc_from_local(v_day + v_slot.end_time, v_offset);
        return next;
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
      occurrence_date := v_day;
      slot_id := v_slot.slot_id;
      occurrence_start := household.visit_utc_from_local(v_day + v_slot.start_time, v_offset);
      occurrence_end := household.visit_utc_from_local(v_day + v_slot.end_time, v_offset);
      return next;
    end loop;
    v_cursor := v_cursor + v_step;
  end loop;
end;
$$;

revoke all on function household.visit_tz_offset_minutes(jsonb) from public, anon, authenticated;
revoke all on function household.visit_local_timestamp(timestamptz, integer) from public, anon, authenticated;
revoke all on function household.visit_utc_from_local(timestamp, integer) from public, anon, authenticated;
revoke all on function household.visit_series_date(jsonb) from public, anon, authenticated;
revoke all on function household.visit_slot_rows(jsonb) from public, anon, authenticated;
revoke all on function household.expand_visit_windows(jsonb, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function household.sync_visit_recurrence_slots()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind is distinct from 'visit' then
    return new;
  end if;
  delete from household.visit_recurrence_slots
  where home_id = new.home_id and visit_id = new.record_id;
  if new.deleted_at is not null then
    return new;
  end if;
  if coalesce(new.payload->>'recurrence', 'none') in ('weekly', 'biweekly', 'monthly') then
    insert into household.visit_recurrence_slots (home_id, visit_id, slot_id, weekday, start_time, end_time, updated_at)
    select new.home_id, new.record_id, s.slot_id, s.weekday, s.start_time, s.end_time, now()
    from household.visit_slot_rows(new.payload) s
    on conflict (home_id, visit_id, slot_id) do update
      set weekday = excluded.weekday,
          start_time = excluded.start_time,
          end_time = excluded.end_time,
          updated_at = now();
  end if;
  return new;
end;
$$;

revoke all on function household.sync_visit_recurrence_slots() from public, anon, authenticated;

drop trigger if exists records_sync_visit_recurrence_slots on household.records;
create trigger records_sync_visit_recurrence_slots
after insert or update of payload, deleted_at, kind
on household.records
for each row
execute function household.sync_visit_recurrence_slots();

insert into household.visit_recurrence_slots (home_id, visit_id, slot_id, weekday, start_time, end_time, updated_at)
select r.home_id, r.record_id, s.slot_id, s.weekday, s.start_time, s.end_time, now()
from household.records r
cross join lateral household.visit_slot_rows(r.payload) s
where r.kind = 'visit'
  and r.deleted_at is null
  and coalesce(r.payload->>'recurrence', 'none') in ('weekly', 'biweekly', 'monthly')
on conflict (home_id, visit_id, slot_id) do nothing;

update household.records r
set payload = r.payload || jsonb_build_object(
  'recurrenceSlots', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.slot_id,
      'weekday', s.weekday,
      'startTime', to_char(s.start_time, 'HH24:MI'),
      'endTime', to_char(s.end_time, 'HH24:MI')
    ) order by s.weekday, s.start_time)
    from household.visit_slot_rows(r.payload) s
  ), '[]'::jsonb),
  'scheduleDate', coalesce(r.payload->>'scheduleDate', household.visit_series_date(r.payload)::text)
)
where r.kind = 'visit'
  and r.deleted_at is null
  and coalesce(r.payload->>'recurrence', 'none') in ('weekly', 'biweekly', 'monthly')
  and (
    pg_catalog.jsonb_typeof(r.payload -> 'recurrenceSlots') is distinct from 'array'
    or pg_catalog.jsonb_array_length(r.payload -> 'recurrenceSlots') = 0
  );

drop policy if exists visit_recurrence_slots_admin_select on household.visit_recurrence_slots;
create policy visit_recurrence_slots_admin_select
on household.visit_recurrence_slots
for select
to authenticated
using (household.caller_is_home_admin(home_id));

drop policy if exists visit_recurrence_slots_provider_select on household.visit_recurrence_slots;
create policy visit_recurrence_slots_provider_select
on household.visit_recurrence_slots
for select
to authenticated
using (
  exists (
    select 1
    from household.records r
    where r.home_id = visit_recurrence_slots.home_id
      and r.kind = 'visit'
      and r.record_id = visit_recurrence_slots.visit_id
      and r.deleted_at is null
      and household.caller_can_select_provider_record(r.home_id, r.kind, r.record_id, r.payload)
  )
);

alter table household.visit_recurrence_slots replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'household' and tablename = 'visit_recurrence_slots'
  ) then
    alter publication supabase_realtime add table household.visit_recurrence_slots;
  end if;
end $$;

-- One-time visits keep the live window: stored start/end, 30 minutes on each side.
-- Recurring visits also open that window on each expanded occurrence.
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
      and household.assigned_event_provider('visit', r.payload) = p_sp_id
      and coalesce(r.payload->>'status', '') <> 'cancelled'
      and (
        (
          coalesce(nullif(r.payload->>'recurrence', ''), 'none') = 'none'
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
            where p_now >= (w.occurrence_start - interval '30 minutes')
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
            'checkedInAt', r.payload->>'checkedInAt',
            'checkedOutAt', r.payload->>'checkedOutAt'
          ) order by r.payload->>'start')
          from household.records r
          where r.home_id = h.id
            and r.kind = 'visit'
            and r.deleted_at is null
            and household.assigned_event_provider('visit', r.payload) = roles.sp_id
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
       and household.assigned_event_provider('visit', r.payload) = roles.sp_id
      cross join lateral household.expand_visit_windows(
        r.payload,
        now() - interval '7 days',
        now() + interval '90 days'
      ) w
      where roles.home_id is distinct from p_home_id
        and coalesce(r.payload->>'status', '') is distinct from 'cancelled'
        and r.payload->>'start' is not null
        and r.payload->>'end' is not null
    ) busy
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.provider_busy_slots(uuid, text) from public, anon;
grant execute on function public.provider_busy_slots(uuid, text) to authenticated;

comment on function public.provider_busy_slots(uuid, text) is
  'Home owners and co-owners see other in-app booked times for a linked provider, including every slot of a repeating series. The payload has start, end, and a booked label only.';

comment on table household.visit_recurrence_slots is
  'Weekly slots that belong to one recurring visit. Existing single-slot series are backfilled here.';
