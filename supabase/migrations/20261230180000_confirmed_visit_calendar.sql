-- When a visit becomes confirmed, every occurrence is stored on the home
-- calendar for the owners and the assigned provider. Pending and rejected
-- visits are not stored as confirmed calendar rows. A later reject, cancel,
-- delete, or edit rebuilds those rows in the same transaction as the visit
-- write.
--
-- The old Schedule "Add to my calendar" control downloaded an .ics file for
-- the device calendar. It did not write a table or a per-user added flag, so
-- this migration does not move any such state. Existing confirmed and
-- scheduled visits are backfilled into calendar_entries without changing
-- visit payloads on real homes.
--
-- Apply after 20261230170000. This file does not redefine member_push,
-- home_push, accept_magic_invite, or sync_event_request_from_visit.
-- Do not apply this from the coding agent against production.

create table if not exists household.calendar_entries (
  home_id uuid not null references household.homes (id) on delete cascade,
  visit_id text not null,
  slot_id text not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  occurrence_date date not null,
  sp_id text not null default '',
  title text not null default '',
  location text not null default '',
  notes text not null default '',
  recurrence text not null default 'none',
  visit_status text not null default 'scheduled',
  event_status text,
  updated_at timestamptz not null default now(),
  primary key (home_id, visit_id, slot_id, start_at),
  constraint calendar_entries_visit_id_check check (visit_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint calendar_entries_slot_id_check check (slot_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint calendar_entries_sp_id_check check (sp_id = '' or sp_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint calendar_entries_visit_status_check check (visit_status = any (array['scheduled', 'completed']::text[])),
  constraint calendar_entries_event_status_check check (event_status is null or event_status = 'confirmed')
);

create index if not exists calendar_entries_home_sp_idx
  on household.calendar_entries (home_id, sp_id, start_at);

create index if not exists calendar_entries_home_start_idx
  on household.calendar_entries (home_id, start_at);

alter table household.calendar_entries enable row level security;
alter table household.calendar_entries replica identity full;

revoke all on table household.calendar_entries from public, anon, authenticated;
grant usage on schema household to authenticated;
grant select on table household.calendar_entries to authenticated;

drop policy if exists calendar_entries_select_own_home on household.calendar_entries;
create policy calendar_entries_select_own_home
on household.calendar_entries
for select
to authenticated
using (
  (select household.caller_is_home_admin(home_id))
  or (
    (select household.caller_sp_id(home_id)) is not null
    and sp_id <> ''
    and sp_id = (select household.caller_sp_id(home_id))
  )
);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'household'
      and tablename = 'calendar_entries'
  ) then
    alter publication supabase_realtime add table household.calendar_entries;
  end if;
end $$;

create or replace function household.visit_on_confirmed_calendar(p_payload jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_payload is not null
    and coalesce(p_payload->>'status', '') is distinct from 'cancelled'
    and coalesce(p_payload->>'status', '') is distinct from 'awaiting'
    and coalesce(p_payload->>'eventStatus', '') is distinct from 'pending'
    and coalesce(p_payload->>'eventStatus', '') is distinct from 'rejected'
    and coalesce(p_payload->>'confirmStatus', '') is distinct from 'awaiting'
    and coalesce(p_payload->>'confirmStatus', '') is distinct from 'no'
    and (
      coalesce(p_payload->>'eventStatus', '') = 'confirmed'
      or coalesce(p_payload->>'confirmStatus', '') = 'yes'
      or coalesce(p_payload->>'status', '') in ('scheduled', 'completed')
    );
$$;

revoke all on function household.visit_on_confirmed_calendar(jsonb) from public, anon, authenticated;

create or replace function household.calendar_occurrence_sp_id(
  p_payload jsonb,
  p_occurrence_date date,
  p_slot_id text
)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_exception jsonb;
  v_sp text;
begin
  if p_payload is null then
    return '';
  end if;
  if p_occurrence_date is not null
     and pg_catalog.jsonb_typeof(p_payload -> 'occurrenceExceptions') = 'array' then
    select item into v_exception
    from pg_catalog.jsonb_array_elements(p_payload -> 'occurrenceExceptions') item
    where item->>'date' = p_occurrence_date::text
      and coalesce(nullif(item->>'slotId', ''), p_slot_id) = p_slot_id
    limit 1;
    if v_exception is not null and nullif(btrim(coalesce(v_exception->>'spId', '')), '') is not null then
      v_sp := btrim(v_exception->>'spId');
      if v_sp ~ '^[A-Za-z0-9_-]{1,80}$' then
        return v_sp;
      end if;
    end if;
  end if;
  v_sp := nullif(btrim(coalesce(p_payload->>'spId', '')), '');
  if v_sp is null or v_sp !~ '^[A-Za-z0-9_-]{1,80}$' then
    return '';
  end if;
  return v_sp;
end;
$$;

revoke all on function household.calendar_occurrence_sp_id(jsonb, date, text) from public, anon, authenticated;

create or replace function household.replace_visit_calendar_entries(
  p_home_id uuid,
  p_visit_id text,
  p_payload jsonb,
  p_deleted_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_recurrence text := coalesce(nullif(v_payload->>'recurrence', ''), 'none');
  v_offset integer;
  v_title text;
  v_location text;
  v_notes text;
  v_status text;
  v_event text;
  v_start timestamptz;
  v_end timestamptz;
  v_date date;
  v_row record;
  v_original date;
begin
  if p_home_id is null or p_visit_id is null or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    return;
  end if;

  delete from household.calendar_entries
  where home_id = p_home_id
    and visit_id = p_visit_id;

  if p_deleted_at is not null then
    return;
  end if;
  if not household.visit_on_confirmed_calendar(v_payload) then
    return;
  end if;

  v_offset := household.visit_tz_offset_minutes(v_payload);
  v_title := left(coalesce(nullif(btrim(v_payload->>'title'), ''), 'Visit'), 200);
  v_location := left(coalesce(v_payload->>'location', ''), 240);
  v_notes := left(coalesce(v_payload->>'notes', ''), 2000);
  v_status := case
    when coalesce(v_payload->>'status', '') = 'completed' then 'completed'
    else 'scheduled'
  end;
  v_event := case
    when coalesce(v_payload->>'eventStatus', '') = 'confirmed' then 'confirmed'
    else null
  end;

  if v_recurrence = 'none' then
    if coalesce(v_payload->>'start', '') = '' or coalesce(v_payload->>'end', '') = '' then
      return;
    end if;
    begin
      v_start := (v_payload->>'start')::timestamptz;
      v_end := (v_payload->>'end')::timestamptz;
    exception
      when others then
        return;
    end;
    if v_end <= v_start then
      return;
    end if;
    v_date := household.visit_local_timestamp(v_start, v_offset)::date;
    insert into household.calendar_entries (
      home_id, visit_id, slot_id, start_at, end_at, occurrence_date, sp_id,
      title, location, notes, recurrence, visit_status, event_status, updated_at
    ) values (
      p_home_id,
      p_visit_id,
      'once',
      v_start,
      v_end,
      v_date,
      household.calendar_occurrence_sp_id(v_payload, v_date, 'once'),
      v_title,
      v_location,
      v_notes,
      'none',
      v_status,
      v_event,
      now()
    );
    return;
  end if;

  for v_row in
    select occurrence_start, occurrence_end, slot_id, occurrence_date
    from household.expand_visit_windows(
      v_payload,
      now() - interval '90 days',
      now() + interval '800 days'
    )
  loop
    v_original := v_row.occurrence_date;
    if pg_catalog.jsonb_typeof(v_payload -> 'occurrenceExceptions') = 'array' then
      select (item->>'date')::date into v_original
      from pg_catalog.jsonb_array_elements(v_payload -> 'occurrenceExceptions') item
      where coalesce(nullif(item->>'slotId', ''), v_row.slot_id) = v_row.slot_id
        and (
          item->>'date' = v_row.occurrence_date::text
          or (
            coalesce(item->>'start', '') <> ''
            and (item->>'start')::timestamptz = v_row.occurrence_start
          )
        )
      limit 1;
      if v_original is null then
        v_original := v_row.occurrence_date;
      end if;
    end if;
    insert into household.calendar_entries (
      home_id, visit_id, slot_id, start_at, end_at, occurrence_date, sp_id,
      title, location, notes, recurrence, visit_status, event_status, updated_at
    ) values (
      p_home_id,
      p_visit_id,
      v_row.slot_id,
      v_row.occurrence_start,
      v_row.occurrence_end,
      v_row.occurrence_date,
      household.calendar_occurrence_sp_id(v_payload, v_original, v_row.slot_id),
      v_title,
      v_location,
      v_notes,
      v_recurrence,
      v_status,
      v_event,
      now()
    )
    on conflict (home_id, visit_id, slot_id, start_at) do update
      set end_at = excluded.end_at,
          occurrence_date = excluded.occurrence_date,
          sp_id = excluded.sp_id,
          title = excluded.title,
          location = excluded.location,
          notes = excluded.notes,
          recurrence = excluded.recurrence,
          visit_status = excluded.visit_status,
          event_status = excluded.event_status,
          updated_at = now();
  end loop;
end;
$$;

revoke all on function household.replace_visit_calendar_entries(uuid, text, jsonb, timestamptz) from public, anon, authenticated;

create or replace function household.sync_calendar_from_visit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind is distinct from 'visit' then
    return new;
  end if;
  perform household.replace_visit_calendar_entries(new.home_id, new.record_id, new.payload, new.deleted_at);
  return new;
end;
$$;

revoke all on function household.sync_calendar_from_visit() from public, anon, authenticated;

drop trigger if exists records_calendar_sync on household.records;
create trigger records_calendar_sync
after insert or update of payload, deleted_at
on household.records
for each row
execute function household.sync_calendar_from_visit();

comment on table household.calendar_entries is
  'Confirmed visit occurrences on the in-app calendars of every owner and the assigned provider. Pending and rejected visits are omitted.';

comment on function household.sync_calendar_from_visit() is
  'Rebuilds calendar_entries in the same transaction as a visit insert, confirmation stamp, reject, cancel, delete, or edit.';

-- Backfill current confirmed and scheduled visits. Visit payloads stay unchanged.
do $$
declare
  v_row household.records;
begin
  for v_row in
    select *
    from household.records
    where kind = 'visit'
  loop
    perform household.replace_visit_calendar_entries(
      v_row.home_id,
      v_row.record_id,
      v_row.payload,
      v_row.deleted_at
    );
  end loop;
end $$;
