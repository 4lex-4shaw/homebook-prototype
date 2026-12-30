-- Owner-created events assigned to a provider ask that provider to confirm.
-- The request row and chat message are created on the server when the visit
-- record is stored, so two devices cannot post two request messages.
-- Confirm and Reject update the same row once. A second press returns the
-- status that already landed.
-- Apply after 20261229193000_visit_occurrence_exceptions.sql.
-- Does not redefine functions changed by no_provider_event_privacy,
-- multi_slot_recurrence, or visit_occurrence_exceptions.
-- A recurring series, including a multi-slot series, is one visit row and
-- gets one request. Editing one occurrence updates that row and does not
-- create another request.
-- Phone confirmation and the chat Confirm/Reject request stay in sync:
-- a yes on either path marks the event confirmed for everyone.
-- Do not apply this from the coding agent against production.

create table if not exists household.event_requests (
  home_id uuid not null references household.homes (id) on delete cascade,
  visit_id text not null,
  sp_id text not null,
  message_id text not null,
  status text not null default 'pending',
  title text not null default '',
  start_at text not null default '',
  end_at text not null default '',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid,
  when_label text not null default '',
  kind_word text not null default 'one-time',
  owner_name text not null default '',
  provider_name text not null default '',
  decision_message_id text,
  primary key (home_id, visit_id),
  constraint event_requests_status_check check (status = any (array['pending', 'confirmed', 'rejected', 'canceled']::text[])),
  constraint event_requests_visit_id_check check (visit_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint event_requests_sp_id_check check (sp_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint event_requests_message_id_check check (message_id ~ '^[A-Za-z0-9_-]{1,80}$')
);

alter table household.event_requests add column if not exists when_label text not null default '';
alter table household.event_requests add column if not exists kind_word text not null default 'one-time';
alter table household.event_requests add column if not exists owner_name text not null default '';
alter table household.event_requests add column if not exists provider_name text not null default '';
alter table household.event_requests add column if not exists decision_message_id text;
alter table household.event_requests add column if not exists request_id text;
update household.event_requests
set request_id = substr(replace(gen_random_uuid()::text, '-', ''), 1, 32)
where request_id is null or request_id = '';
alter table household.event_requests alter column request_id set default substr(replace(gen_random_uuid()::text, '-', ''), 1, 32);
alter table household.event_requests alter column request_id set not null;

alter table household.confirmations drop constraint if exists confirmations_status_check;
alter table household.confirmations
  add constraint confirmations_status_check
  check (status = any (array['pending', 'yes', 'no', 'canceled']::text[]));
alter table household.confirmations add column if not exists request_id text;

create or replace function household.lock_home_for_event_decision(p_home_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from household.homes where id = p_home_id for update;
  perform 1 from household.stats where id for update;
end;
$$;

revoke all on function household.lock_home_for_event_decision(uuid) from public, anon, authenticated;

create or replace function household.revoke_visit_phone_links(p_home_id uuid, p_visit_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update household.confirmations
  set status = 'canceled',
      answered_at = now()
  where home_id = p_home_id
    and visit_id = p_visit_id
    and status in ('pending', 'yes');
end;
$$;

revoke all on function household.revoke_visit_phone_links(uuid, text) from public, anon, authenticated;

alter table household.event_requests drop constraint if exists event_requests_status_check;
alter table household.event_requests
  add constraint event_requests_status_check
  check (status = any (array['pending', 'confirmed', 'rejected', 'canceled']::text[]));

create table if not exists household.person_names (
  home_id uuid not null references household.homes (id) on delete cascade,
  user_id uuid not null,
  display_name text not null,
  updated_at timestamptz not null default now(),
  primary key (home_id, user_id),
  constraint person_names_display_name_check check (char_length(btrim(display_name)) between 2 and 80)
);

alter table household.person_names enable row level security;
revoke all on table household.person_names from public, anon, authenticated;
grant select on table household.person_names to authenticated;

drop policy if exists person_names_select_own on household.person_names;
create policy person_names_select_own
on household.person_names
for select
to authenticated
using (user_id = (select auth.uid()));

create index if not exists event_requests_home_sp_idx
  on household.event_requests (home_id, sp_id, status);

alter table household.event_requests enable row level security;
alter table household.event_requests replica identity full;

revoke all on table household.event_requests from public, anon, authenticated;
grant usage on schema household to authenticated;
grant select on table household.event_requests to authenticated;

drop policy if exists event_requests_select_own_home on household.event_requests;
create policy event_requests_select_own_home
on household.event_requests
for select
to authenticated
using (
  (select household.caller_is_home_admin(home_id))
  or (
    (select household.caller_sp_id(home_id)) is not null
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
      and tablename = 'event_requests'
  ) then
    alter publication supabase_realtime add table household.event_requests;
  end if;
end $$;

create or replace function household.event_request_message_id(p_visit_id text)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'er-' || p_visit_id;
$$;

revoke all on function household.event_request_message_id(text) from public, anon, authenticated;

create or replace function household.event_request_first_name(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(split_part(btrim(coalesce(p_name, '')), ' ', 1), ''), 'there');
$$;

revoke all on function household.event_request_first_name(text) from public, anon, authenticated;

create or replace function household.event_request_clock_range(p_start timestamp, p_end timestamp)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_start_hour integer := extract(hour from p_start)::integer;
  v_end_hour integer := extract(hour from p_end)::integer;
  v_start_min integer := extract(minute from p_start)::integer;
  v_end_min integer := extract(minute from p_end)::integer;
  v_start_suffix text := case when v_start_hour >= 12 then 'PM' else 'AM' end;
  v_end_suffix text := case when v_end_hour >= 12 then 'PM' else 'AM' end;
  v_start_12 integer := case when v_start_hour % 12 = 0 then 12 else v_start_hour % 12 end;
  v_end_12 integer := case when v_end_hour % 12 = 0 then 12 else v_end_hour % 12 end;
  v_start_label text;
  v_end_label text;
begin
  v_start_label := case when v_start_min = 0 then v_start_12::text else v_start_12::text || ':' || lpad(v_start_min::text, 2, '0') end;
  v_end_label := case when v_end_min = 0 then v_end_12::text else v_end_12::text || ':' || lpad(v_end_min::text, 2, '0') end;
  if v_start_suffix = v_end_suffix then
    return v_start_label || ' to ' || v_end_label || ' ' || v_end_suffix;
  end if;
  return v_start_label || ' ' || v_start_suffix || ' to ' || v_end_label || ' ' || v_end_suffix;
end;
$$;

revoke all on function household.event_request_clock_range(timestamp, timestamp) from public, anon, authenticated;

drop function if exists household.event_request_local_timestamp(text, integer);

create or replace function household.event_request_local_timestamp(p_instant text, p_offset integer, p_zone text default null)
returns timestamp
language plpgsql
stable
set search_path = ''
as $$
begin
  if coalesce(p_instant, '') = '' then
    return null;
  end if;
  if nullif(btrim(coalesce(p_zone, '')), '') is not null then
    return p_instant::timestamptz at time zone p_zone;
  end if;
  return (p_instant::timestamptz at time zone 'UTC') - make_interval(mins => coalesce(p_offset, 0));
exception
  when others then
    return null;
end;
$$;

revoke all on function household.event_request_local_timestamp(text, integer, text) from public, anon, authenticated;

create or replace function household.event_request_when_label(p_payload jsonb)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_offset integer := coalesce((p_payload->>'tzOffsetMinutes')::integer, 0);
  v_zone text := nullif(btrim(coalesce(p_payload->>'timezone', '')), '');
  v_start timestamp;
  v_end timestamp;
  v_recurrence text := coalesce(p_payload->>'recurrence', 'none');
  v_slot jsonb;
  v_parts text[] := array[]::text[];
  v_joined text;
  v_date date;
  v_weekdays text[] := array['Sundays','Mondays','Tuesdays','Wednesdays','Thursdays','Fridays','Saturdays'];
  v_weekday_names text[] := array['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  v_slot_label text;
  v_day integer;
  v_short text[] := array['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  v_months text[] := array['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  v_start_clock timestamp;
  v_end_clock timestamp;
begin
  v_start := household.event_request_local_timestamp(p_payload->>'start', v_offset, v_zone);
  v_end := household.event_request_local_timestamp(p_payload->>'end', v_offset, v_zone);
  if v_recurrence is distinct from 'none' and v_recurrence <> '' then
    if jsonb_typeof(p_payload->'recurrenceSlots') = 'array' and jsonb_array_length(p_payload->'recurrenceSlots') > 0 then
      for v_slot in select value from jsonb_array_elements(p_payload->'recurrenceSlots')
      loop
        begin
          v_start_clock := ('2026-01-01 ' || coalesce(v_slot->>'startTime', '09:00'))::timestamp;
          v_end_clock := ('2026-01-01 ' || coalesce(v_slot->>'endTime', '10:00'))::timestamp;
          v_slot_label := case
            when v_recurrence = 'biweekly' then 'every other ' || v_weekday_names[coalesce((v_slot->>'weekday')::integer, 0) + 1]
            when v_recurrence = 'monthly' then 'monthly'
            else v_weekdays[coalesce((v_slot->>'weekday')::integer, 0) + 1]
          end;
          v_parts := v_parts || (v_slot_label || ' ' || household.event_request_clock_range(v_start_clock, v_end_clock));
        exception
          when others then
            continue;
        end;
      end loop;
    end if;
    if coalesce(array_length(v_parts, 1), 0) = 0 and v_start is not null and v_end is not null then
      v_parts := array[
        case
          when v_recurrence = 'biweekly' then 'every other ' || v_weekday_names[extract(dow from v_start)::integer + 1]
          when v_recurrence = 'monthly' then 'monthly'
          else v_weekdays[extract(dow from v_start)::integer + 1]
        end
        || ' '
        || household.event_request_clock_range(v_start, v_end)
      ];
    end if;
    if coalesce(array_length(v_parts, 1), 0) = 1 then
      v_joined := v_parts[1];
    elsif coalesce(array_length(v_parts, 1), 0) = 2 then
      v_joined := v_parts[1] || ' and ' || v_parts[2];
    else
      v_joined := array_to_string(v_parts[1:array_length(v_parts, 1) - 1], ', ') || ' and ' || v_parts[array_length(v_parts, 1)];
    end if;
    begin
      v_date := coalesce(nullif(p_payload->>'scheduleDate', ''), to_char(v_start, 'YYYY-MM-DD'))::date;
    exception
      when others then
        v_date := v_start::date;
    end;
    v_day := extract(day from v_date)::integer;
    if v_recurrence = 'monthly' then
      v_joined := 'monthly on the ' || v_day::text || case
        when v_day % 100 between 11 and 13 then 'th'
        when v_day % 10 = 1 then 'st'
        when v_day % 10 = 2 then 'nd'
        when v_day % 10 = 3 then 'rd'
        else 'th'
      end || case
        when v_start is not null and v_end is not null then ', ' || household.event_request_clock_range(
          ('2026-01-01 ' || to_char(v_start, 'HH24:MI'))::timestamp,
          ('2026-01-01 ' || to_char(v_end, 'HH24:MI'))::timestamp
        )
        else ''
      end;
    end if;
    return coalesce(v_joined, 'the series') || ' starting ' || v_months[extract(month from v_date)::integer] || ' ' || extract(day from v_date)::integer;
  end if;
  if v_start is null or v_end is null then
    return 'the scheduled time';
  end if;
  return v_short[extract(dow from v_start)::integer + 1]
    || ', '
    || v_months[extract(month from v_start)::integer]
    || ' '
    || extract(day from v_start)::integer
    || ', '
    || household.event_request_clock_range(v_start, v_end);
end;
$$;

revoke all on function household.event_request_when_label(jsonb) from public, anon, authenticated;

create or replace function household.caller_is_primary_owner(p_home_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.memberships m
    where m.home_id = p_home_id
      and m.user_id = auth.uid()
      and m.role = 'customer'
      and m.is_owner
  );
$$;

revoke all on function household.caller_is_primary_owner(uuid) from public, anon, authenticated;

create or replace function household.event_request_owner_name(p_home_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    case when household.caller_is_primary_owner(p_home_id) then
      household.public_display_name((
        select nullif(btrim(r.payload->>'name'), '')
        from household.records r
        where r.home_id = p_home_id
          and r.record_id = 'owner-profile'
          and r.deleted_at is null
      ))
    else
      household.public_display_name((
        select n.display_name
        from household.person_names n
        where n.home_id = p_home_id
          and n.user_id = auth.uid()
      ))
    end,
    household.public_display_name((
      select inv.helper_name
      from household.magic_invites inv
      where inv.home_id = p_home_id
        and inv.accepted_by = auth.uid()
        and inv.role_label = 'co_owner'
        and not household.caller_is_primary_owner(p_home_id)
      order by inv.accepted_at desc nulls last
      limit 1
    )),
    household.public_display_name((
      select coalesce(
        u.raw_user_meta_data->>'full_name',
        u.raw_user_meta_data->>'name',
        u.raw_user_meta_data->>'display_name'
      )
      from auth.users u
      where u.id = auth.uid()
    ))
  );
$$;

create or replace function public.my_person_name(p_home_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_home_id is null then
    return null;
  end if;
  if not exists (
    select 1 from household.memberships m
    where m.home_id = p_home_id and m.user_id = auth.uid()
  ) and household.provider_sp_id(p_home_id, auth.uid()) is null then
    raise exception 'not a member';
  end if;
  return household.event_request_owner_name(p_home_id);
end;
$$;

revoke all on function public.my_person_name(uuid) from public, anon;
grant execute on function public.my_person_name(uuid) to authenticated;

create or replace function public.save_my_person_name(p_home_id uuid, p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := nullif(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), '');
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or v_name is null or char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Add your name.';
  end if;
  if not exists (
    select 1 from household.memberships m
    where m.home_id = p_home_id and m.user_id = auth.uid()
  ) and household.provider_sp_id(p_home_id, auth.uid()) is null then
    raise exception 'not a member';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  if household.caller_is_primary_owner(p_home_id) then
    update household.records
    set payload = jsonb_set(
          coalesce(payload, '{}'::jsonb) || jsonb_build_object(
            'id', 'owner-profile',
            'recordType', 'owner_profile',
            'name', v_name,
            'title', v_name,
            'nameUpdatedAt', now()
          ),
          '{updatedAt}',
          to_jsonb(now())
        ),
        updated_at = now()
    where home_id = p_home_id
      and record_id = 'owner-profile'
      and deleted_at is null;
    if not found then
      insert into household.records (home_id, kind, record_id, payload, updated_at)
      values (
        p_home_id,
        'note',
        'owner-profile',
        jsonb_build_object(
          'id', 'owner-profile',
          'recordType', 'owner_profile',
          'name', v_name,
          'title', v_name,
          'body', '',
          'category', 'general',
          'audience', jsonb_build_array('all'),
          'images', '[]'::jsonb,
          'updatedAt', now(),
          'nameUpdatedAt', now()
        ),
        now()
      );
    end if;
  else
    insert into household.person_names (home_id, user_id, display_name, updated_at)
    values (p_home_id, auth.uid(), v_name, now())
    on conflict (home_id, user_id) do update
      set display_name = excluded.display_name,
          updated_at = now();
  end if;
  return v_name;
end;
$$;

create or replace function household.guard_owner_profile_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_name text;
  v_new_name text;
begin
  if new.record_id is distinct from 'owner-profile' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not household.caller_is_primary_owner(new.home_id) then
      new.payload := coalesce(new.payload, '{}'::jsonb) - 'name';
    end if;
    return new;
  end if;
  v_old_name := nullif(btrim(coalesce(old.payload->>'name', '')), '');
  v_new_name := nullif(btrim(coalesce(new.payload->>'name', '')), '');
  if not household.caller_is_primary_owner(new.home_id) then
    new.payload := jsonb_set(coalesce(new.payload, '{}'::jsonb), '{name}', to_jsonb(coalesce(old.payload->>'name', '')), true);
    if coalesce(old.payload->>'title', '') <> '' then
      new.payload := jsonb_set(new.payload, '{title}', to_jsonb(old.payload->>'title'), true);
    end if;
    if coalesce(old.payload->>'nameUpdatedAt', '') <> '' then
      new.payload := jsonb_set(new.payload, '{nameUpdatedAt}', to_jsonb(old.payload->>'nameUpdatedAt'), true);
    end if;
    return new;
  end if;
  if coalesce(old.payload->>'nameUpdatedAt', '') <> ''
     and (
       coalesce(new.payload->>'nameUpdatedAt', '') = ''
       or (new.payload->>'nameUpdatedAt')::timestamptz < (old.payload->>'nameUpdatedAt')::timestamptz
     ) then
    if v_old_name is not null then
      new.payload := jsonb_set(coalesce(new.payload, '{}'::jsonb), '{name}', to_jsonb(old.payload->>'name'), true);
      new.payload := jsonb_set(new.payload, '{title}', to_jsonb(coalesce(old.payload->>'title', old.payload->>'name')), true);
    end if;
    new.payload := jsonb_set(coalesce(new.payload, '{}'::jsonb), '{nameUpdatedAt}', to_jsonb(old.payload->>'nameUpdatedAt'), true);
  end if;
  return new;
end;
$$;

revoke all on function household.guard_owner_profile_name() from public, anon, authenticated;

drop trigger if exists records_owner_profile_name_guard on household.records;
create trigger records_owner_profile_name_guard
before insert or update of payload, updated_at
on household.records
for each row
execute function household.guard_owner_profile_name();

revoke all on function public.save_my_person_name(uuid, text) from public, anon;
grant execute on function public.save_my_person_name(uuid, text) to authenticated;

revoke all on function household.event_request_owner_name(uuid) from public, anon, authenticated;

create or replace function household.event_request_provider_name(p_home_id uuid, p_sp_id text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    household.public_display_name((
      select r.payload->>'name'
      from household.records r
      where r.home_id = p_home_id
        and r.kind = 'provider'
        and r.record_id = p_sp_id
        and r.deleted_at is null
    )),
    'Provider'
  );
$$;

revoke all on function household.event_request_provider_name(uuid, text) from public, anon, authenticated;

drop function if exists household.is_owner_created_event(jsonb);

create or replace function household.is_owner_created_event(p_home_id uuid, p_payload jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_home_id is not null
    and p_payload is not null
    and household.caller_is_home_admin(p_home_id)
    and nullif(btrim(coalesce(p_payload->>'spId', '')), '') is not null
    and (
      (
        nullif(btrim(coalesce(p_payload->>'title', '')), '') is not null
        and coalesce(p_payload->>'kind', '') = any (array['adhoc', 'booking', 'recurring']::text[])
      )
      or coalesce(p_payload->>'kind', '') = 'booking'
    );
$$;

revoke all on function household.is_owner_created_event(uuid, jsonb) from public, anon, authenticated;

create or replace function household.stamp_visit_event_status(p_payload jsonb, p_status text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
begin
  if p_status = 'confirmed' then
    return v_payload || jsonb_build_object(
      'eventStatus', 'confirmed',
      'confirmStatus', 'yes',
      'status', case
        when coalesce(v_payload->>'status', '') in ('completed', 'cancelled') then v_payload->>'status'
        else 'scheduled'
      end
    );
  end if;
  if p_status = 'rejected' then
    return v_payload || jsonb_build_object(
      'eventStatus', 'rejected',
      'confirmStatus', 'no',
      'status', case
        when coalesce(v_payload->>'status', '') = 'completed' then 'completed'
        else 'scheduled'
      end
    );
  end if;
  return v_payload || jsonb_build_object(
    'eventStatus', 'pending',
    'confirmStatus', 'awaiting',
    'status', case
      when coalesce(v_payload->>'status', '') in ('completed', 'cancelled') then v_payload->>'status'
      else 'awaiting'
    end
  );
end;
$$;

revoke all on function household.stamp_visit_event_status(jsonb, text) from public, anon, authenticated;

create or replace function household.ensure_event_request(p_home_id uuid, p_visit_id text, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sp text;
  v_title text;
  v_start text;
  v_end text;
  v_message_id text;
  v_body text;
  v_owner text;
  v_inserted integer := 0;
begin
  if p_home_id is null or p_visit_id is null or p_payload is null then
    return;
  end if;
  if not household.is_owner_created_event(p_home_id, p_payload) then
    return;
  end if;
  v_sp := nullif(btrim(coalesce(p_payload->>'spId', '')), '');
  if v_sp is null then
    return;
  end if;
  if v_sp !~ '^[A-Za-z0-9_-]{1,80}$' or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    return;
  end if;
  v_owner := household.event_request_owner_name(p_home_id);
  if v_owner is null then
    raise exception 'Add your name before asking a provider to confirm.';
  end if;

  v_title := left(coalesce(nullif(btrim(p_payload->>'title'), ''), 'Visit'), 200);
  v_start := coalesce(p_payload->>'start', '');
  v_end := coalesce(p_payload->>'end', '');
  v_message_id := household.event_request_message_id(p_visit_id);
  v_body := left(
    household.event_request_first_name(household.event_request_provider_name(p_home_id, v_sp))
    || ', '
    || v_owner
    || ' has requested a '
    || case when coalesce(p_payload->>'recurrence', 'none') in ('', 'none') then 'one-time' else 'recurring' end
    || ' appointment for '
    || household.event_request_when_label(p_payload)
    || '. Please reply YES to confirm, or NO to reject.',
    4000
  );

  insert into household.event_requests (
    home_id, visit_id, request_id, sp_id, message_id, status, title, start_at, end_at, when_label, kind_word, owner_name, provider_name
  )
  values (
    p_home_id,
    p_visit_id,
    substr(replace(gen_random_uuid()::text, '-', ''), 1, 32),
    v_sp,
    v_message_id,
    'pending',
    v_title,
    v_start,
    v_end,
    household.event_request_when_label(p_payload),
    case when coalesce(p_payload->>'recurrence', 'none') in ('', 'none') then 'one-time' else 'recurring' end,
    v_owner,
    household.event_request_provider_name(p_home_id, v_sp)
  )
  on conflict (home_id, visit_id) do nothing;
  get diagnostics v_inserted = row_count;

  insert into household.home_messages (
    home_id, id, thread_id, sp_id, author_role, author_user_id, body, proposal
  )
  values (
    p_home_id,
    v_message_id,
    'thread-' || v_sp,
    v_sp,
    'customer',
    (select auth.uid()),
    v_body,
    jsonb_build_object(
      'kind', 'event_request',
      'status', 'pending',
      'visitId', p_visit_id,
      'slots', jsonb_build_array(jsonb_build_object('start', v_start, 'end', v_end))
    )
  )
  on conflict (home_id, id) do nothing;

  update household.records
  set payload = household.stamp_visit_event_status(payload, coalesce(
        (select status from household.event_requests where home_id = p_home_id and visit_id = p_visit_id),
        'pending'
      )),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'visit'
    and record_id = p_visit_id
    and deleted_at is null
    and coalesce(payload->>'eventStatus', '') is distinct from coalesce(
      (select status from household.event_requests where home_id = p_home_id and visit_id = p_visit_id),
      'pending'
    );
end;
$$;

revoke all on function household.ensure_event_request(uuid, text, jsonb) from public, anon, authenticated;

create or replace function household.event_request_body(p_home_id uuid, p_sp text, p_owner text, p_payload jsonb)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select left(
    household.event_request_first_name(household.event_request_provider_name(p_home_id, p_sp))
    || ', '
    || p_owner
    || ' has requested a '
    || case when coalesce(p_payload->>'recurrence', 'none') in ('', 'none') then 'one-time' else 'recurring' end
    || ' appointment for '
    || household.event_request_when_label(p_payload)
    || '. Please reply YES to confirm, or NO to reject.',
    4000
  );
$$;

revoke all on function household.event_request_body(uuid, text, text, jsonb) from public, anon, authenticated;

create or replace function household.next_event_request_message_id(p_visit_id text, p_current text)
returns text
language sql
volatile
set search_path = ''
as $$
  select case
    when coalesce(p_current, '') = '' then left('er-' || p_visit_id, 80)
    else left('er-' || p_visit_id || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12), 80)
  end;
$$;

revoke all on function household.next_event_request_message_id(text, text) from public, anon, authenticated;

create or replace function household.mark_event_request_message_canceled(p_home_id uuid, p_message_id text, p_visit_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update household.home_messages
  set proposal = coalesce(proposal, '{}'::jsonb) || jsonb_build_object(
    'kind', 'event_request',
    'status', 'canceled',
    'visitId', p_visit_id
  )
  where home_id = p_home_id and id = p_message_id;
end;
$$;

revoke all on function household.mark_event_request_message_canceled(uuid, text, text) from public, anon, authenticated;

create or replace function household.cancel_event_request(p_home_id uuid, p_visit_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row household.event_requests;
begin
  perform household.lock_home_for_event_decision(p_home_id);

  perform 1
  from household.records
  where home_id = p_home_id and kind = 'visit' and record_id = p_visit_id
  for update;

  select * into v_row
  from household.event_requests
  where home_id = p_home_id and visit_id = p_visit_id
  for update;
  if not found or v_row.status is distinct from 'pending' then
    return;
  end if;

  update household.event_requests
  set status = 'canceled',
      decided_at = now()
  where home_id = p_home_id and visit_id = p_visit_id and status = 'pending';

  perform household.mark_event_request_message_canceled(p_home_id, v_row.message_id, p_visit_id);

  perform household.revoke_visit_phone_links(p_home_id, p_visit_id);

  update household.records
  set payload = payload - 'eventStatus' - 'confirmStatus',
      updated_at = now()
  where home_id = p_home_id
    and kind = 'visit'
    and record_id = p_visit_id
    and deleted_at is null;
end;
$$;

revoke all on function household.cancel_event_request(uuid, text) from public, anon, authenticated;

create or replace function household.post_event_request_message(
  p_home_id uuid,
  p_visit_id text,
  p_sp text,
  p_message_id text,
  p_body text,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into household.home_messages (
    home_id, id, thread_id, sp_id, author_role, author_user_id, body, proposal
  )
  values (
    p_home_id,
    p_message_id,
    'thread-' || p_sp,
    p_sp,
    'customer',
    (select auth.uid()),
    p_body,
    jsonb_build_object(
      'kind', 'event_request',
      'status', 'pending',
      'visitId', p_visit_id,
      'slots', jsonb_build_array(jsonb_build_object('start', coalesce(p_payload->>'start', ''), 'end', coalesce(p_payload->>'end', '')))
    )
  )
  on conflict (home_id, id) do nothing;
end;
$$;

revoke all on function household.post_event_request_message(uuid, text, text, text, text, jsonb) from public, anon, authenticated;

create or replace function household.refresh_pending_event_request(
  p_home_id uuid,
  p_visit_id text,
  p_old jsonb,
  p_new jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row household.event_requests;
  v_sp text;
  v_owner text;
  v_body text;
  v_changed boolean;
  v_message_id text;
begin
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;

  perform household.lock_home_for_event_decision(p_home_id);

  perform 1
  from household.records
  where home_id = p_home_id and kind = 'visit' and record_id = p_visit_id
  for update;

  select * into v_row
  from household.event_requests
  where home_id = p_home_id and visit_id = p_visit_id
  for update;
  if not found then
    return;
  end if;

  v_changed := coalesce(p_old->>'start', '') is distinct from coalesce(p_new->>'start', '')
    or coalesce(p_old->>'end', '') is distinct from coalesce(p_new->>'end', '')
    or coalesce(p_old->>'spId', '') is distinct from coalesce(p_new->>'spId', '')
    or coalesce(p_old->>'recurrence', 'none') is distinct from coalesce(p_new->>'recurrence', 'none')
    or coalesce(p_old->'recurrenceSlots', '[]'::jsonb) is distinct from coalesce(p_new->'recurrenceSlots', '[]'::jsonb)
    or coalesce(p_old->>'scheduleDate', '') is distinct from coalesce(p_new->>'scheduleDate', '');

  v_sp := nullif(btrim(coalesce(p_new->>'spId', '')), '');
  if v_sp is null or coalesce(p_new->>'status', '') = 'cancelled' then
    perform household.cancel_event_request(p_home_id, p_visit_id);
    return;
  end if;
  if not v_changed then
    return;
  end if;

  v_owner := coalesce(nullif(v_row.owner_name, ''), household.event_request_owner_name(p_home_id));
  if v_owner is null then
    raise exception 'Add your name before asking a provider to confirm.';
  end if;
  v_body := household.event_request_body(p_home_id, v_sp, v_owner, p_new);

  if v_row.status = 'pending' and v_row.sp_id is not distinct from v_sp then
    update household.event_requests
    set start_at = coalesce(p_new->>'start', ''),
        end_at = coalesce(p_new->>'end', ''),
        when_label = household.event_request_when_label(p_new),
        kind_word = case when coalesce(p_new->>'recurrence', 'none') in ('', 'none') then 'one-time' else 'recurring' end,
        provider_name = household.event_request_provider_name(p_home_id, v_sp),
        owner_name = v_owner
    where home_id = p_home_id and visit_id = p_visit_id and status = 'pending';
    update household.home_messages
    set body = v_body,
        proposal = coalesce(proposal, '{}'::jsonb) || jsonb_build_object(
          'kind', 'event_request',
          'status', 'pending',
          'visitId', p_visit_id,
          'slots', jsonb_build_array(jsonb_build_object('start', coalesce(p_new->>'start', ''), 'end', coalesce(p_new->>'end', '')))
        )
    where home_id = p_home_id and id = v_row.message_id;
    perform household.revoke_visit_phone_links(p_home_id, p_visit_id);
    return;
  end if;

  if v_row.status = 'pending' then
    perform household.mark_event_request_message_canceled(p_home_id, v_row.message_id, p_visit_id);
  elsif v_row.status in ('confirmed', 'rejected') then
    update household.home_messages
    set proposal = coalesce(proposal, '{}'::jsonb) || jsonb_build_object(
      'kind', 'event_request',
      'status', 'superseded',
      'visitId', p_visit_id
    )
    where home_id = p_home_id and id = v_row.message_id;
  end if;

  perform household.revoke_visit_phone_links(p_home_id, p_visit_id);

  v_message_id := household.next_event_request_message_id(p_visit_id, v_row.message_id);
  update household.event_requests
  set sp_id = v_sp,
      request_id = substr(replace(gen_random_uuid()::text, '-', ''), 1, 32),
      message_id = v_message_id,
      status = 'pending',
      decided_at = null,
      decided_by = null,
      decision_message_id = null,
      start_at = coalesce(p_new->>'start', ''),
      end_at = coalesce(p_new->>'end', ''),
      when_label = household.event_request_when_label(p_new),
      kind_word = case when coalesce(p_new->>'recurrence', 'none') in ('', 'none') then 'one-time' else 'recurring' end,
      provider_name = household.event_request_provider_name(p_home_id, v_sp),
      owner_name = v_owner,
      created_at = now()
  where home_id = p_home_id and visit_id = p_visit_id;

  perform household.post_event_request_message(p_home_id, p_visit_id, v_sp, v_message_id, v_body, p_new);

  update household.records
  set payload = household.stamp_visit_event_status(payload, 'pending'),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'visit'
    and record_id = p_visit_id
    and deleted_at is null;
end;
$$;

revoke all on function household.refresh_pending_event_request(uuid, text, jsonb, jsonb) from public, anon, authenticated;

create or replace function household.sync_event_request_from_visit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_sp text;
begin
  if new.kind is distinct from 'visit' then
    return new;
  end if;

  if new.deleted_at is not null
     or coalesce(new.payload->>'status', '') = 'cancelled'
     or nullif(btrim(coalesce(new.payload->>'spId', '')), '') is null then
    perform household.cancel_event_request(new.home_id, new.record_id);
    return new;
  end if;

  select status into v_status
  from household.event_requests
  where home_id = new.home_id and visit_id = new.record_id;

  if v_status is not null and tg_op = 'UPDATE' and household.caller_is_home_admin(new.home_id) then
    perform household.refresh_pending_event_request(new.home_id, new.record_id, old.payload, new.payload);
    select status into v_status
    from household.event_requests
    where home_id = new.home_id and visit_id = new.record_id;
  end if;

  if v_status is not null then
    if v_status = 'canceled' then
      return new;
    end if;
    if coalesce(new.payload->>'eventStatus', '') is distinct from v_status
      or (
        v_status = 'pending'
        and coalesce(new.payload->>'status', '') not in ('awaiting', 'completed', 'cancelled')
      )
      or (
        v_status = 'confirmed'
        and coalesce(new.payload->>'confirmStatus', '') is distinct from 'yes'
      )
      or (
        v_status = 'rejected'
        and coalesce(new.payload->>'confirmStatus', '') is distinct from 'no'
      )
    then
      update household.records
      set payload = household.stamp_visit_event_status(new.payload, v_status)
      where home_id = new.home_id
        and kind = 'visit'
        and record_id = new.record_id;
    end if;
    return new;
  end if;

  if tg_op is distinct from 'INSERT' then
    return new;
  end if;

  perform household.ensure_event_request(new.home_id, new.record_id, new.payload);
  return new;
end;
$$;

revoke all on function household.sync_event_request_from_visit() from public, anon, authenticated;

drop trigger if exists records_event_request_sync on household.records;
create trigger records_event_request_sync
after insert or update of payload, deleted_at
on household.records
for each row
execute function household.sync_event_request_from_visit();

comment on function household.sync_event_request_from_visit() is
  'Creates one confirmation request only when a home admin inserts a new event or Request a visit booking with a provider. Updates refresh or reopen that request. Deleting, cancelling, or clearing the provider cancels a pending request.';

create or replace function household.finish_event_request_decision(
  p_home_id uuid,
  p_visit_id text,
  p_action text,
  p_actor uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row household.event_requests;
  v_visit household.records;
  v_next text;
  v_proposal_status text;
  v_updated integer := 0;
  v_decision_id text;
  v_body text;
  v_sp text;
begin
  v_next := case when p_action = 'confirm' then 'confirmed' else 'rejected' end;
  v_proposal_status := case when p_action = 'confirm' then 'accepted' else 'declined' end;

  perform household.lock_home_for_event_decision(p_home_id);

  select * into v_visit
  from household.records
  where home_id = p_home_id
    and kind = 'visit'
    and record_id = p_visit_id
  for update;
  if not found then
    raise exception 'visit not found';
  end if;

  select * into v_row
  from household.event_requests
  where home_id = p_home_id and visit_id = p_visit_id
  for update;
  if not found then
    raise exception 'visit not found';
  end if;

  v_sp := nullif(btrim(coalesce(v_visit.payload->>'spId', '')), '');
  if v_visit.deleted_at is not null
     or coalesce(v_visit.payload->>'status', '') = 'cancelled'
     or v_sp is null
     or v_sp is distinct from v_row.sp_id
     or v_row.status = 'canceled' then
    if v_row.status = 'pending' then
      perform household.cancel_event_request(p_home_id, p_visit_id);
    end if;
    raise exception 'not allowed';
  end if;

  if p_actor is not null then
    if household.provider_sp_id(p_home_id, p_actor) is distinct from v_sp
       and household.caller_sp_id(p_home_id) is distinct from v_sp then
      raise exception 'not allowed';
    end if;
  end if;

  update household.event_requests
  set status = v_next,
      decided_at = now(),
      decided_by = p_actor
  where home_id = p_home_id
    and visit_id = p_visit_id
    and status = 'pending';
  get diagnostics v_updated = row_count;

  select * into v_row
  from household.event_requests
  where home_id = p_home_id and visit_id = p_visit_id;

  if v_updated > 0 then
    update household.records
    set payload = household.stamp_visit_event_status(payload, v_row.status),
        updated_at = now()
    where home_id = p_home_id
      and kind = 'visit'
      and record_id = p_visit_id
      and deleted_at is null;

    update household.home_messages
    set proposal = coalesce(proposal, '{}'::jsonb) || jsonb_build_object(
      'kind', 'event_request',
      'status', v_proposal_status,
      'visitId', p_visit_id
    )
    where home_id = p_home_id
      and id = v_row.message_id;

    update household.confirmations
    set status = case when v_row.status = 'confirmed' then 'yes' else 'no' end,
        answered_at = now()
    where home_id = p_home_id
      and visit_id = p_visit_id
      and status = 'pending';

    v_decision_id := left('ed-' || coalesce(nullif(v_row.request_id, ''), p_visit_id), 80);
    v_body := left(
      household.event_request_first_name(v_row.provider_name)
      || case when v_row.status = 'confirmed' then ' confirmed the ' else ' rejected the ' end
      || coalesce(nullif(v_row.kind_word, ''), 'one-time')
      || ' appointment for '
      || coalesce(nullif(v_row.when_label, ''), 'the scheduled time')
      || '.',
      4000
    );
    insert into household.home_messages (
      home_id, id, thread_id, sp_id, author_role, author_user_id, body
    )
    values (
      p_home_id,
      v_decision_id,
      'thread-' || v_row.sp_id,
      v_row.sp_id,
      'customer',
      null,
      v_body
    )
    on conflict (home_id, id) do nothing;

    update household.event_requests
    set decision_message_id = v_decision_id
    where home_id = p_home_id and visit_id = p_visit_id;
  end if;

  return jsonb_build_object(
    'visitId', v_row.visit_id,
    'status', v_row.status,
    'messageId', v_row.message_id,
    'alreadyDecided', v_updated = 0
  );
end;
$$;

revoke all on function household.finish_event_request_decision(uuid, text, text, uuid) from public, anon, authenticated;

create or replace function public.respond_event_request(
  p_home_id uuid,
  p_visit_id text,
  p_action text,
  p_as_provider boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_sp text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or p_visit_id is null or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'visit not found';
  end if;
  if p_action is distinct from 'confirm' and p_action is distinct from 'reject' then
    raise exception 'not allowed';
  end if;

  v_sp := household.provider_sp_id(p_home_id, v_uid);
  if v_sp is null then
    v_sp := household.caller_sp_id(p_home_id);
  end if;
  if v_sp is null then
    raise exception 'not allowed';
  end if;
  if household.caller_is_home_admin(p_home_id) and not p_as_provider then
    raise exception 'not allowed';
  end if;
  if household.provider_lacks_home_access(p_home_id, v_sp) then
    raise exception 'not allowed';
  end if;

  return household.finish_event_request_decision(p_home_id, p_visit_id, p_action, v_uid);
end;
$$;

revoke all on function public.respond_event_request(uuid, text, text, boolean) from public, anon;
grant execute on function public.respond_event_request(uuid, text, text, boolean) to authenticated;

comment on function public.respond_event_request(uuid, text, text, boolean) is
  'Assigned provider confirms or rejects an owner-created event. The first decision wins. Later presses return the stored status.';

comment on table household.event_requests is
  'One confirmation request per owner-created event that names a provider. Status is pending, confirmed, rejected, or canceled.';

create or replace function household.apply_phone_confirmation_to_event_request(p_home_id uuid, p_visit_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_home_id is null or p_visit_id is null then
    return;
  end if;
  if not exists (
    select 1 from household.event_requests
    where home_id = p_home_id and visit_id = p_visit_id and status = 'pending'
  ) then
    return;
  end if;
  perform household.finish_event_request_decision(p_home_id, p_visit_id, 'confirm', null);
end;
$$;

revoke all on function household.apply_phone_confirmation_to_event_request(uuid, text) from public, anon, authenticated;

create or replace function public.confirmation_yes(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row household.confirmations;
begin
  perform household.hit_limit('confirm-yes:' || household.client_ip(), 30, interval '1 hour');
  select * into v_row from household.confirmations where token_hash = household.token_hash(p_token);
  if not found then
    return null;
  end if;
  perform household.lock_home_for_event_decision(v_row.home_id);
  perform 1
  from household.records
  where home_id = v_row.home_id
    and kind = 'visit'
    and record_id = v_row.visit_id
  for update;
  perform 1
  from household.event_requests
  where home_id = v_row.home_id
    and visit_id = v_row.visit_id
  for update;
  select * into v_row
  from household.confirmations
  where token_hash = household.token_hash(p_token)
  for update;
  if not found then
    return null;
  end if;
  if v_row.status = 'canceled' then
    return pg_catalog.jsonb_build_object('status', 'canceled', 'summary', v_row.summary, 'profile', null);
  end if;
  if v_row.status = 'pending' and not household.confirmation_visit_live(v_row.home_id, v_row.visit_id, p_token) then
    update household.confirmations
    set status = 'canceled', answered_at = pg_catalog.now()
    where token_hash = v_row.token_hash and status = 'pending';
    return pg_catalog.jsonb_build_object('status', 'canceled', 'summary', v_row.summary, 'profile', null);
  end if;
  update household.confirmations
  set status = 'yes', answered_at = pg_catalog.now()
  where token_hash = household.token_hash(p_token)
    and status = 'pending'
  returning * into v_row;
  if not found then
    select * into v_row from household.confirmations where token_hash = household.token_hash(p_token);
  end if;
  if not found then
    return null;
  end if;
  if v_row.status = 'yes' then
    if v_row.request_id is null
       or v_row.request_id = (
         select request_id from household.event_requests
         where home_id = v_row.home_id and visit_id = v_row.visit_id
       ) then
      perform household.apply_phone_confirmation_to_event_request(v_row.home_id, v_row.visit_id);
    end if;
  end if;
  return pg_catalog.jsonb_build_object('status', v_row.status, 'summary', v_row.summary, 'profile', v_row.profile);
end;
$$;

create or replace function public.confirmation_create(
  p_key text,
  p_token text,
  p_visit_id text,
  p_summary text,
  p_profile jsonb default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_home uuid;
  v_hash text;
  v_status text := 'pending';
begin
  perform household.hit_limit('confirm-create:' || household.client_ip(), 60, interval '1 hour');
  select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  if not found then
    raise exception 'home not found';
  end if;
  perform household.require_owner(v_home);
  perform household.lock_home_for_event_decision(v_home);
  perform 1
  from household.records
  where home_id = v_home and kind = 'visit' and record_id = p_visit_id
  for update;
  perform 1
  from household.event_requests
  where home_id = v_home and visit_id = p_visit_id
  for update;
  perform 1
  from household.confirmations
  where home_id = v_home and visit_id = p_visit_id
  for update;
  if p_visit_id is null or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid confirmation';
  end if;
  if not exists (
    select 1 from household.records
    where home_id = v_home
      and kind = 'visit'
      and record_id = p_visit_id
      and deleted_at is null
      and nullif(btrim(coalesce(payload->>'spId', '')), '') is not null
  ) then
    raise exception 'invalid confirmation';
  end if;
  if exists (
    select 1 from household.event_requests
    where home_id = v_home and visit_id = p_visit_id and status is distinct from 'pending'
  ) then
    raise exception 'invalid confirmation';
  end if;
  if p_summary is null or char_length(btrim(p_summary)) < 1 or char_length(p_summary) > 500 then
    raise exception 'invalid confirmation';
  end if;
  if p_profile is not null and (jsonb_typeof(p_profile) <> 'object' or octet_length(p_profile::text) > 8000) then
    raise exception 'invalid confirmation';
  end if;
  select case
    when status = 'confirmed' then 'yes'
    when status = 'rejected' then 'no'
    else 'pending'
  end
  into v_status
  from household.event_requests
  where home_id = v_home and visit_id = p_visit_id;
  if v_status is null then
    v_status := 'pending';
  end if;
  v_hash := household.token_hash(p_token);
  insert into household.confirmations (token_hash, home_id, visit_id, summary, profile, request_id)
  values (
    v_hash,
    v_home,
    p_visit_id,
    btrim(p_summary),
    p_profile,
    (select request_id from household.event_requests where home_id = v_home and visit_id = p_visit_id)
  )
  on conflict (token_hash) do update
    set
      summary = excluded.summary,
      profile = coalesce(excluded.profile, household.confirmations.profile)
    where household.confirmations.home_id = excluded.home_id
      and household.confirmations.status = 'pending';
  if v_status in ('yes', 'no') then
    update household.confirmations
    set status = v_status, answered_at = now()
    where token_hash = v_hash
      and home_id = v_home
      and status = 'pending';
  end if;
end;
$$;

create or replace function household.event_reply_action(p_body text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when regexp_replace(lower(btrim(coalesce(p_body, ''))), '[.!]+$', '') in ('yes', 'y') then 'confirm'
    when regexp_replace(lower(btrim(coalesce(p_body, ''))), '[.!]+$', '') in ('no', 'n') then 'reject'
    else null
  end;
$$;

revoke all on function household.event_reply_action(text) from public, anon, authenticated;

create or replace function household.apply_event_reply_from_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text;
  v_visit_id text;
  v_sp text;
  v_pending integer := 0;
  v_ids text[];
begin
  if new.author_role is distinct from 'provider' then
    return new;
  end if;
  if new.id like 'ed-%' or new.id like 'er-%' or new.id like 'ep-%' then
    return new;
  end if;
  v_action := household.event_reply_action(new.body);
  if v_action is null then
    return new;
  end if;
  v_sp := household.provider_sp_id(new.home_id, new.author_user_id);
  if v_sp is null then
    v_sp := new.sp_id;
  end if;
  if v_sp is null or v_sp is distinct from new.sp_id then
    return new;
  end if;
  if household.provider_lacks_home_access(new.home_id, v_sp) then
    return new;
  end if;

  select coalesce(array_agg(r.visit_id order by r.visit_id), array[]::text[])
    into v_ids
  from household.event_requests r
  join household.home_messages m
    on m.home_id = r.home_id and m.id = r.message_id
  join household.records v
    on v.home_id = r.home_id and v.kind = 'visit' and v.record_id = r.visit_id
  where r.home_id = new.home_id
    and r.sp_id = v_sp
    and r.status = 'pending'
    and m.thread_id = new.thread_id
    and v.deleted_at is null
    and coalesce(v.payload->>'status', '') is distinct from 'cancelled'
    and nullif(btrim(coalesce(v.payload->>'spId', '')), '') = v_sp;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return new;
  end if;

  if coalesce(array_length(v_ids, 1), 0) = 1 then
    perform household.lock_home_for_event_decision(new.home_id);
    perform 1
    from household.records
    where home_id = new.home_id
      and kind = 'visit'
      and record_id = v_ids[1]
    for update;
    perform 1
    from household.event_requests
    where home_id = new.home_id
      and visit_id = v_ids[1]
    for update;
  end if;

  select count(*)::integer into v_pending
  from household.event_requests r
  join household.home_messages m
    on m.home_id = r.home_id and m.id = r.message_id
  join household.records v
    on v.home_id = r.home_id and v.kind = 'visit' and v.record_id = r.visit_id
  where r.home_id = new.home_id
    and r.sp_id = v_sp
    and r.status = 'pending'
    and m.thread_id = new.thread_id
    and v.deleted_at is null
    and coalesce(v.payload->>'status', '') is distinct from 'cancelled'
    and nullif(btrim(coalesce(v.payload->>'spId', '')), '') = v_sp;
  if v_pending = 0 then
    return new;
  end if;
  if v_pending > 1 then
    insert into household.home_messages (
      home_id, id, thread_id, sp_id, author_role, author_user_id, body
    )
    values (
      new.home_id,
      left('ep-' || new.id, 80),
      new.thread_id,
      v_sp,
      'customer',
      null,
      'More than one appointment is waiting. Tap Confirm or Reject on the specific request.'
    )
    on conflict (home_id, id) do nothing;
    return new;
  end if;

  select r.visit_id into v_visit_id
  from household.event_requests r
  join household.home_messages m
    on m.home_id = r.home_id and m.id = r.message_id
  join household.records v
    on v.home_id = r.home_id and v.kind = 'visit' and v.record_id = r.visit_id
  where r.home_id = new.home_id
    and r.sp_id = v_sp
    and r.status = 'pending'
    and m.thread_id = new.thread_id
    and v.deleted_at is null
    and coalesce(v.payload->>'status', '') is distinct from 'cancelled'
    and nullif(btrim(coalesce(v.payload->>'spId', '')), '') = v_sp
  limit 1;
  if v_visit_id is null then
    return new;
  end if;

  perform household.finish_event_request_decision(new.home_id, v_visit_id, v_action, new.author_user_id);
  return new;
exception
  when others then
    if sqlerrm in ('not allowed', 'visit not found') then
      return new;
    end if;
    raise;
end;
$$;

revoke all on function household.apply_event_reply_from_message() from public, anon, authenticated;

drop trigger if exists home_messages_event_reply on household.home_messages;
create trigger home_messages_event_reply
after insert on household.home_messages
for each row
execute function household.apply_event_reply_from_message();

create or replace function public.list_home_messages(
  p_key text default null,
  p_home_id uuid default null,
  p_as_provider boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
  v_role text;
  v_sp text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('list-messages:' || v_uid::text, 600, interval '1 hour');
  if p_home_id is not null then
    v_home := p_home_id;
  elsif p_key is not null and p_key <> '' then
    select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  end if;
  if v_home is null then
    raise exception 'home not found';
  end if;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = v_home and user_id = v_uid;
  if p_as_provider or v_role = 'provider' or v_role is null then
    v_sp := household.provider_sp_id(v_home, v_uid);
    if v_sp is null then
      raise exception 'not a member';
    end if;
    v_role := 'provider';
  elsif v_role is null then
    raise exception 'not a member';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', m.id,
      'threadId', m.thread_id,
      'spId', m.sp_id,
      'from', m.author_role,
      'authorUserId', m.author_user_id,
      'authorName', case
        when m.id like 'ed-%' or m.id like 'ep-%' then 'Homebook'
        when m.author_role = 'provider' then coalesce(
          household.public_display_name((
            select r.payload->>'name'
            from household.records r
            where r.home_id = m.home_id
              and r.kind = 'provider'
              and r.record_id = m.sp_id
              and r.deleted_at is null
          )),
          'Provider'
        )
        else coalesce(
          household.public_display_name((
            select r.payload->>'name'
            from household.records r
            join household.memberships owner_row
              on owner_row.home_id = r.home_id
             and owner_row.user_id = m.author_user_id
             and owner_row.role = 'customer'
             and owner_row.is_owner
            where r.home_id = m.home_id
              and r.record_id = 'owner-profile'
              and r.deleted_at is null
          )),
          household.public_display_name((
            select n.display_name
            from household.person_names n
            where n.home_id = m.home_id and n.user_id = m.author_user_id
          )),
          household.public_display_name((
            select inv.helper_name
            from household.magic_invites inv
            where inv.home_id = m.home_id
              and inv.accepted_by = m.author_user_id
              and inv.role_label = 'co_owner'
            order by inv.accepted_at desc nulls last
            limit 1
          )),
          household.public_display_name((
            select coalesce(
              u.raw_user_meta_data->>'full_name',
              u.raw_user_meta_data->>'name',
              u.raw_user_meta_data->>'display_name'
            )
            from auth.users u
            where u.id = m.author_user_id
          )),
          'Owner'
        )
      end,
      'body', m.body,
      'createdAt', m.created_at,
      'kind', m.kind,
      'media', m.media,
      'proposal', m.proposal,
      'readByMe', exists (
        select 1
        from household.message_reads r
        where r.home_id = m.home_id
          and r.message_id = m.id
          and (
            r.reader_user_id = v_uid
            or (
              r.reader_user_id is null
              and r.reader_role = v_role
              and r.reader_sp_id = coalesce(v_sp, '')
            )
          )
      )
    ) order by m.created_at)
    from household.home_messages m
    where m.home_id = v_home
      and (v_role in ('customer', 'co_owner') or m.sp_id = v_sp)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_home_messages(text, uuid, boolean) from public, anon;
grant execute on function public.list_home_messages(text, uuid, boolean) to authenticated;

create or replace function public.confirmation_preview(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row household.confirmations;
begin
  perform household.hit_limit('confirm-read:' || household.client_ip(), 120, interval '1 hour');
  select * into v_row from household.confirmations where token_hash = household.token_hash(p_token);
  if not found then
    return null;
  end if;
  if v_row.status = 'canceled' then
    return pg_catalog.jsonb_build_object('status', 'canceled', 'summary', v_row.summary, 'profile', null);
  end if;
  if v_row.status = 'pending' and not household.confirmation_visit_live(v_row.home_id, v_row.visit_id, p_token) then
    return pg_catalog.jsonb_build_object('status', 'canceled', 'summary', v_row.summary, 'profile', null);
  end if;
  return pg_catalog.jsonb_build_object(
    'status', v_row.status,
    'summary', v_row.summary,
    'profile', case when v_row.status = 'yes' then v_row.profile else null end
  );
end;
$$;

create or replace function public.post_home_message(
  p_key text,
  p_id text,
  p_thread_id text,
  p_sp_id text,
  p_role text,
  p_body text,
  p_home_id uuid default null,
  p_kind text default null,
  p_media jsonb default null,
  p_proposal jsonb default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
  v_role text;
  v_author_role text;
  v_sp text;
  v_provider_sp text;
  v_body text;
  v_email text;
  v_added integer;
  v_home_bytes bigint;
  v_global bigint;
  v_kind text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('message:' || v_uid::text, 120, interval '1 hour');
  perform household.hit_limit('message:global', 2000, interval '1 hour');
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid record id';
  end if;
  if p_id like 'ed-%' or p_id like 'ep-%' then
    raise exception 'invalid record id';
  end if;
  if p_thread_id is null or p_thread_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid record id';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  if p_thread_id is distinct from ('thread-' || p_sp_id) then
    raise exception 'thread mismatch';
  end if;
  v_body := regexp_replace(coalesce(p_body, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if v_body = '' then
    raise exception 'empty message';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'invalid message';
  end if;
  if p_proposal is not null and (jsonb_typeof(p_proposal) <> 'object' or octet_length(p_proposal::text) > 4000) then
    raise exception 'invalid message';
  end if;
  if p_home_id is not null then
    v_home := p_home_id;
  elsif p_key is not null and p_key <> '' then
    select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  end if;
  if v_home is null then
    raise exception 'home not found';
  end if;
  perform 1 from household.homes where id = v_home for update;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = v_home and user_id = v_uid;
  v_provider_sp := household.provider_sp_id(v_home, v_uid);
  if v_role is null and v_provider_sp is null then
    raise exception 'not a member';
  end if;
  if p_role = 'provider' and v_provider_sp is not null then
    v_role := 'provider';
    v_sp := v_provider_sp;
  elsif v_role is null then
    v_role := 'provider';
    v_sp := v_provider_sp;
  end if;
  if v_role = 'provider' and (v_sp is null or v_sp <> p_sp_id) then
    raise exception 'not allowed';
  end if;
  v_author_role := case
    when v_role = 'provider' then 'provider'
    when v_role = 'co_owner' then 'customer'
    else v_role
  end;
  if v_role in ('customer', 'co_owner') and not exists (
    select 1
    from household.memberships m
    where m.home_id = v_home and m.role = 'provider' and m.sp_id = p_sp_id
  ) and not exists (
    select 1
    from household.provider_memberships m
    where m.home_id = v_home and m.sp_id = p_sp_id
  ) then
    if not exists (
      select 1
      from household.records r
      where r.home_id = v_home
        and r.kind = 'provider'
        and r.record_id = p_sp_id
        and r.deleted_at is null
    ) then
      raise exception 'provider not found';
    end if;
    if not household.provider_has_helper_invite(v_home, p_sp_id) then
      select lower(btrim(coalesce(r.payload->>'email', ''))) into v_email
      from household.records r
      where r.home_id = v_home
        and r.kind = 'provider'
        and r.record_id = p_sp_id
        and r.deleted_at is null;
      if v_email = '' then
        raise exception 'provider has no email';
      end if;
      if not exists (
        select 1
        from household.invites i
        where i.home_id = v_home
          and i.email_sent_at is not null
          and (i.sp_id = p_sp_id or i.email = v_email)
      ) then
        raise exception 'provider not invited';
      end if;
    end if;
  end if;
  select coalesce(sum(pg_catalog.octet_length(body)), 0)
  into v_home_bytes
  from household.home_messages
  where home_id = v_home;
  if v_home_bytes + pg_catalog.octet_length(v_body) > 2 * 1024 * 1024 then
    raise exception 'household storage limit reached';
  end if;
  select payload_bytes into v_global from household.stats where id for update;
  if coalesce(v_global, 0) + pg_catalog.octet_length(v_body) > 350 * 1024 * 1024 then
    raise exception 'storage is full';
  end if;
  v_kind := nullif(btrim(coalesce(p_kind, '')), '');
  insert into household.home_messages (home_id, id, thread_id, sp_id, author_role, author_user_id, body, kind, media, proposal)
  values (v_home, p_id, p_thread_id, p_sp_id, v_author_role, v_uid, v_body, v_kind, p_media, p_proposal)
  on conflict (home_id, id) do nothing;
  get diagnostics v_added = row_count;
  if v_added > 0 then
    update household.stats
    set payload_bytes = payload_bytes + pg_catalog.octet_length(v_body)
    where id;
    if p_media is not null and jsonb_typeof(p_media) = 'object' then
      insert into household.message_media (home_id, message_id, kind, media_path, mime_type, transcript)
      values (
        v_home,
        p_id,
        case when v_kind in ('voice', 'photo', 'markup') then v_kind else 'photo' end,
        coalesce(p_media->>'mediaPath', p_media->>'photoSrc', ''),
        coalesce(p_media->>'mimeType', 'image/jpeg'),
        p_media->>'transcript'
      );
    end if;
  end if;
end;
$$;

revoke all on function public.post_home_message(text, text, text, text, text, text, uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.post_home_message(text, text, text, text, text, text, uuid, text, jsonb, jsonb) to authenticated;

create or replace function public.confirmation_revoke(p_key text, p_visit_id text, p_home_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_home uuid;
  v_key_home uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if p_visit_id is null or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid confirmation';
  end if;
  if p_home_id is not null then
    v_home := p_home_id;
    if p_key is not null and p_key <> '' then
      select id into v_key_home from household.homes where key_hash = household.key_hash(p_key);
      if v_key_home is not null and v_key_home is distinct from v_home then
        raise exception 'not allowed';
      end if;
    end if;
    if not household.caller_is_home_admin(v_home) and household.caller_sp_id(v_home) is null then
      raise exception 'not allowed';
    end if;
  elsif p_key is not null and p_key <> '' then
    select id into v_home from household.homes where key_hash = household.key_hash(p_key);
    if v_home is not null then
      perform household.require_owner(v_home);
      if exists (
        select 1 from household.memberships
        where home_id = v_home and role = 'customer'
      ) and not household.caller_is_home_admin(v_home) then
        raise exception 'not allowed';
      end if;
    end if;
  end if;
  if v_home is null then
    raise exception 'home not found';
  end if;
  perform household.lock_home_for_event_decision(v_home);
  update household.confirmations
  set status = 'canceled', answered_at = pg_catalog.now()
  where home_id = v_home
    and visit_id = p_visit_id
    and status = 'pending';
end;
$$;

revoke all on function public.confirmation_revoke(text, text, uuid) from public, anon;
grant execute on function public.confirmation_revoke(text, text, uuid) to authenticated;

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
  v_kind text;
  v_id text;
  v_updated timestamptz;
  v_deleted timestamptz;
  v_existing_at timestamptz;
  v_payload jsonb;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  if p_profile is not null then
    v_phone := null;
    if pg_catalog.jsonb_typeof(p_profile) = 'object' and pg_catalog.jsonb_exists(p_profile, 'phone') then
      v_phone_raw := btrim(coalesce(p_profile->>'phone', ''));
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
      v_kind := v_item->>'kind';
      v_id := v_item->>'id';
      v_updated := coalesce((v_item->>'updated_at')::timestamptz, now());
      v_deleted := case when v_item->>'deleted_at' is null or v_item->>'deleted_at' = '' then null else (v_item->>'deleted_at')::timestamptz end;
      v_payload := coalesce(v_item->'payload', '{}'::jsonb);
      select updated_at into v_existing_at
      from household.records
      where home_id = p_home_id and kind = v_kind and record_id = v_id;
      if v_existing_at is not null and v_existing_at >= v_updated then
        continue;
      end if;
      insert into household.records (home_id, kind, record_id, payload, updated_at, deleted_at)
      values (p_home_id, v_kind, v_id, v_payload, v_updated, v_deleted)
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

create or replace function public.provider_visit_save(p_home_id uuid, p_visit jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text := p_visit->>'id';
  v_sp text;
  v_existing jsonb;
  v_deleted timestamptz;
  v_payload jsonb;
  v_admin boolean;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'visit not found';
  end if;
  v_sp := household.caller_sp_id(p_home_id);
  v_admin := household.caller_is_home_admin(p_home_id);
  if v_sp is null and not v_admin then
    raise exception 'not allowed';
  end if;
  if v_sp is not null and coalesce(p_visit->>'spId', v_sp) is distinct from v_sp then
    raise exception 'not allowed';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  select payload, deleted_at into v_existing, v_deleted
  from household.records
  where home_id = p_home_id and kind = 'visit' and record_id = v_id
  for update;
  if found and v_deleted is not null then
    raise exception 'visit not found';
  end if;
  if v_existing is null then
    if v_sp is null then
      raise exception 'visit not found';
    end if;
    if coalesce(p_visit->>'start', '') = '' or coalesce(p_visit->>'end', '') = '' then
      raise exception 'visit not found';
    end if;
    v_payload := jsonb_build_object(
      'id', v_id,
      'spId', v_sp,
      'clientId', coalesce(nullif(p_visit->>'clientId', ''), 'self'),
      'start', p_visit->>'start',
      'end', p_visit->>'end',
      'status', coalesce(nullif(p_visit->>'status', ''), 'scheduled'),
      'paymentStatus', coalesce(nullif(p_visit->>'paymentStatus', ''), 'unpaid'),
      'amount', coalesce((p_visit->>'amount')::numeric, 0),
      'updatedAt', now()
    );
    insert into household.records (home_id, kind, record_id, payload, updated_at, deleted_at)
    values (p_home_id, 'visit', v_id, v_payload, now(), null);
    v_existing := v_payload;
  else
    if not household.provider_can_write_visit(p_home_id, v_id) then
      raise exception 'not allowed';
    end if;
    if v_sp is not null and v_existing->>'spId' is distinct from v_sp then
      raise exception 'not allowed';
    end if;
  end if;
  update household.records
  set payload = v_existing
        || jsonb_build_object(
          'status', coalesce(p_visit->>'status', v_existing->>'status'),
          'paymentStatus', coalesce(p_visit->>'paymentStatus', v_existing->>'paymentStatus'),
          'start', coalesce(p_visit->>'start', v_existing->>'start'),
          'end', coalesce(p_visit->>'end', v_existing->>'end'),
          'checkedInAt', coalesce(p_visit->>'checkedInAt', v_existing->>'checkedInAt'),
          'checkedOutAt', coalesce(p_visit->>'checkedOutAt', v_existing->>'checkedOutAt'),
          'checklist', coalesce(p_visit->'checklist', v_existing->'checklist'),
          'leaveChecklist', coalesce(p_visit->'leaveChecklist', v_existing->'leaveChecklist'),
          'proof', coalesce(p_visit->'proof', v_existing->'proof'),
          'feedback', coalesce(p_visit->'feedback', v_existing->'feedback'),
          'updatedAt', now()
        ),
      updated_at = now()
  where home_id = p_home_id and kind = 'visit' and record_id = v_id and deleted_at is null;
  insert into household.visit_live (home_id, visit_id, sp_id, checked_in_at, checked_out_at, checklist, leave_checklist, proof, updated_at)
  values (
    p_home_id,
    v_id,
    coalesce(v_sp, v_existing->>'spId', ''),
    nullif(p_visit->>'checkedInAt', '')::timestamptz,
    nullif(p_visit->>'checkedOutAt', '')::timestamptz,
    coalesce(p_visit->'checklist', '[]'::jsonb),
    coalesce(p_visit->'leaveChecklist', '[]'::jsonb),
    coalesce(p_visit->'proof', '[]'::jsonb),
    now()
  )
  on conflict (home_id, visit_id) do update
    set checked_in_at = coalesce(excluded.checked_in_at, household.visit_live.checked_in_at),
        checked_out_at = coalesce(excluded.checked_out_at, household.visit_live.checked_out_at),
        checklist = excluded.checklist,
        leave_checklist = excluded.leave_checklist,
        proof = excluded.proof,
        updated_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.provider_visit_save(uuid, jsonb) from public, anon;
grant execute on function public.provider_visit_save(uuid, jsonb) to authenticated;

alter table household.records disable trigger records_owner_profile_name_guard;
update household.records
set payload = payload || jsonb_build_object('nameUpdatedAt', updated_at)
where record_id = 'owner-profile'
  and nullif(btrim(coalesce(payload->>'name', '')), '') is not null
  and coalesce(payload->>'nameUpdatedAt', '') = '';
alter table household.records enable trigger records_owner_profile_name_guard;

notify pgrst, 'reload schema';
