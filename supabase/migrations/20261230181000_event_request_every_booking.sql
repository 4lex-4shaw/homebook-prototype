-- Every owner or co-owner booking of a provider creates exactly one event
-- request and the YES/NO chat sentence. Eligibility is decided on the server
-- from the visit and the caller, not from a client-set kind.
-- Chat time requests create the awaiting visit in the same transaction.
-- Updates create a request when a visit first becomes eligible.
-- Backfill only future awaiting visits that have no request.
-- Do not apply this from the coding agent against production.
-- Apply after 20261230180039_provider_leave_and_access.
-- Keeps the live provider access check from that migration.

alter table household.homes add column if not exists timezone text;

create or replace function household.home_timezone(p_home_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_zone text;
  v_address text;
begin
  if p_home_id is null then
    return 'America/New_York';
  end if;
  select nullif(btrim(timezone), ''), address
    into v_zone, v_address
  from household.homes
  where id = p_home_id;
  if v_zone is not null then
    begin
      perform now() at time zone v_zone;
      return v_zone;
    exception
      when others then
        v_zone := null;
    end;
  end if;
  if coalesce(v_address, '') ~* '(denver|colorado|\mCO\M)' then
    return 'America/Denver';
  end if;
  if coalesce(v_address, '') ~* '(los angeles|california|\mCA\M|san francisco)' then
    return 'America/Los_Angeles';
  end if;
  if coalesce(v_address, '') ~* '(chicago|illinois|\mIL\M)' then
    return 'America/Chicago';
  end if;
  return 'America/New_York';
end;
$$;

revoke all on function household.home_timezone(uuid) from public, anon, authenticated;

create or replace function household.stamp_home_timezone(p_home_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_zone text := household.home_timezone(p_home_id);
  v_offset integer;
begin
  v_offset := (extract(epoch from (
    (now() at time zone v_zone) - (now() at time zone 'UTC')
  )) / 60)::integer;
  return coalesce(p_payload, '{}'::jsonb) || jsonb_build_object(
    'timezone', v_zone,
    'tzOffsetMinutes', -v_offset
  );
end;
$$;

revoke all on function household.stamp_home_timezone(uuid, jsonb) from public, anon, authenticated;

create or replace function household.visit_start_at(p_payload jsonb)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if coalesce(p_payload->>'start', '') = '' then
    return null;
  end if;
  return (p_payload->>'start')::timestamptz;
exception
  when others then
    return null;
end;
$$;

revoke all on function household.visit_start_at(jsonb) from public, anon, authenticated;

create or replace function household.visit_is_future_awaiting(p_payload jsonb)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_payload is not null
    and coalesce(p_payload->>'status', '') = 'awaiting'
    and coalesce(p_payload->>'status', '') is distinct from 'cancelled'
    and coalesce(p_payload->>'status', '') is distinct from 'scheduled'
    and coalesce(p_payload->>'status', '') is distinct from 'completed'
    and (
      coalesce(p_payload->>'recurrence', 'none') not in ('', 'none')
      or household.visit_start_at(p_payload) is null
      or household.visit_start_at(p_payload) > now()
    );
$$;

revoke all on function household.visit_is_future_awaiting(jsonb) from public, anon, authenticated;

-- Live is_owner_created_event. Eligibility no longer depends on client kind.
create or replace function household.is_owner_created_event(p_home_id uuid, p_payload jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_home_id is not null
    and p_payload is not null
    and (
      household.caller_is_home_admin(p_home_id)
      or current_setting('household.event_request_backfill', true) = 'on'
    )
    and nullif(btrim(coalesce(p_payload->>'spId', '')), '') is not null
    and coalesce(p_payload->>'status', '') is distinct from 'cancelled'
    and coalesce(p_payload->>'status', '') is distinct from 'completed';
$$;

revoke all on function household.is_owner_created_event(uuid, jsonb) from public, anon, authenticated;

-- Live event_request_when_label. Times use the home zone stamped on the payload.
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

-- Live event_reply_action. Case, surrounding whitespace, and a trailing period are ignored.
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

create or replace function household.stamp_visit_confirm_no(p_home_id uuid, p_visit_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update household.records
  set payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object(
        'confirmStatus', 'no',
        'eventStatus', coalesce(nullif(payload->>'eventStatus', ''), 'rejected')
      ),
      updated_at = now()
  where home_id = p_home_id
    and kind in ('visit', 'appointment')
    and record_id = p_visit_id
    and deleted_at is null
    and coalesce(payload->>'confirmStatus', '') is distinct from 'yes';
end;
$$;

revoke all on function household.stamp_visit_confirm_no(uuid, text) from public, anon, authenticated;

-- Live ensure_event_request. Stamp the home time zone before the request sentence.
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
  v_payload jsonb;
begin
  if p_home_id is null or p_visit_id is null or p_payload is null then
    return;
  end if;
  v_payload := household.stamp_home_timezone(p_home_id, p_payload);
  if household.is_owner_created_event(p_home_id, v_payload) is not true then
    return;
  end if;
  v_sp := nullif(btrim(coalesce(v_payload->>'spId', '')), '');
  if v_sp is null then
    return;
  end if;
  if v_sp !~ '^[A-Za-z0-9_-]{1,80}$' or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    return;
  end if;
  if household.provider_access_status(p_home_id, v_sp) is distinct from 'active' then
    raise exception 'provider does not have access';
  end if;
  v_owner := household.event_request_owner_name(p_home_id);
  if v_owner is null and current_setting('household.event_request_backfill', true) = 'on' then
    v_owner := household.public_display_name((
      select nullif(btrim(r.payload->>'name'), '')
      from household.records r
      where r.home_id = p_home_id
        and r.record_id = 'owner-profile'
        and r.deleted_at is null
    ));
  end if;
  if v_owner is null then
    raise exception 'Add your name before asking a provider to confirm.';
  end if;

  v_title := left(coalesce(nullif(btrim(v_payload->>'title'), ''), 'Visit'), 200);
  v_start := coalesce(v_payload->>'start', '');
  v_end := coalesce(v_payload->>'end', '');
  v_message_id := household.event_request_message_id(p_visit_id);
  v_body := left(
    household.event_request_first_name(household.event_request_provider_name(p_home_id, v_sp))
    || ', '
    || v_owner
    || ' has requested a '
    || case when coalesce(v_payload->>'recurrence', 'none') in ('', 'none') then 'one-time' else 'recurring' end
    || ' appointment for '
    || household.event_request_when_label(v_payload)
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
    household.event_request_when_label(v_payload),
    case when coalesce(v_payload->>'recurrence', 'none') in ('', 'none') then 'one-time' else 'recurring' end,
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
  set payload = household.stamp_visit_event_status(
        household.stamp_home_timezone(p_home_id, payload),
        coalesce(
          (select status from household.event_requests where home_id = p_home_id and visit_id = p_visit_id),
          'pending'
        )
      ),
      updated_at = now()
  where home_id = p_home_id
    and kind in ('visit', 'appointment')
    and record_id = p_visit_id
    and deleted_at is null
    and coalesce(payload->>'eventStatus', '') is distinct from coalesce(
      (select status from household.event_requests where home_id = p_home_id and visit_id = p_visit_id),
      'pending'
    );
end;
$$;

revoke all on function household.ensure_event_request(uuid, text, jsonb) from public, anon, authenticated;

create or replace function household.provider_decline_visit(p_home_id uuid, p_visit_id text, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visit household.records;
  v_status text;
  v_sp text;
begin
  perform household.lock_home_for_event_decision(p_home_id);

  select * into v_visit
  from household.records
  where home_id = p_home_id
    and kind in ('visit', 'appointment')
    and record_id = p_visit_id
  for update;
  if not found or v_visit.deleted_at is not null then
    raise exception 'visit not found';
  end if;

  v_sp := nullif(btrim(coalesce(v_visit.payload->>'spId', '')), '');
  if p_actor is not null then
    if household.provider_sp_id(p_home_id, p_actor) is distinct from v_sp
       and household.caller_sp_id(p_home_id) is distinct from v_sp then
      raise exception 'not allowed';
    end if;
  end if;

  select status into v_status
  from household.event_requests
  where home_id = p_home_id and visit_id = p_visit_id
  for update;

  if v_status = 'pending' then
    return household.finish_event_request_decision(p_home_id, p_visit_id, 'reject', p_actor);
  end if;
  if v_status in ('confirmed', 'rejected', 'canceled') then
    return jsonb_build_object(
      'visitId', p_visit_id,
      'status', v_status,
      'alreadyDecided', true
    );
  end if;

  perform household.finish_visit_reply_without_request(p_home_id, p_visit_id, 'reject', p_actor);
  return jsonb_build_object(
    'visitId', p_visit_id,
    'status', 'rejected',
    'alreadyDecided', false
  );
end;
$$;

revoke all on function household.provider_decline_visit(uuid, text, uuid) from public, anon, authenticated;

-- Live sync_event_request_from_visit. Create a request on UPDATE when a visit first becomes eligible.
create or replace function household.sync_event_request_from_visit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_sp text;
  v_old_sp text;
begin
  if new.kind is distinct from 'visit' and new.kind is distinct from 'appointment' then
    return new;
  end if;

  if new.deleted_at is not null
     or coalesce(new.payload->>'status', '') = 'cancelled'
     or nullif(btrim(coalesce(new.payload->>'spId', '')), '') is null then
    if coalesce(new.payload->>'status', '') = 'cancelled'
       and household.caller_sp_id(new.home_id) is not null
       and not household.caller_is_home_admin(new.home_id) then
      perform household.provider_decline_visit(new.home_id, new.record_id, auth.uid());
      return new;
    end if;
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
        and kind = new.kind
        and record_id = new.record_id;
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- A visit saved directly as scheduled is already on the calendar.
    -- Only an awaiting booking asks the provider to confirm.
    if coalesce(new.payload->>'status', '') = 'awaiting'
       or coalesce(new.payload->>'eventStatus', '') = 'pending'
       or coalesce(new.payload->>'confirmStatus', '') = 'awaiting' then
      perform household.ensure_event_request(new.home_id, new.record_id, new.payload);
    end if;
    return new;
  end if;

  v_sp := nullif(btrim(coalesce(new.payload->>'spId', '')), '');
  v_old_sp := nullif(btrim(coalesce(old.payload->>'spId', '')), '');
  if v_sp is not null
     and household.visit_is_future_awaiting(new.payload)
     and (
       v_old_sp is null
       or coalesce(old.payload->>'status', '') is distinct from 'awaiting'
       or coalesce(old.deleted_at, 'epoch'::timestamptz) is distinct from coalesce(new.deleted_at, 'epoch'::timestamptz)
     )
     and coalesce(new.payload->>'status', '') is distinct from 'scheduled'
     and coalesce(new.payload->>'eventStatus', '') is distinct from 'confirmed'
  then
    perform household.ensure_event_request(new.home_id, new.record_id, new.payload);
  end if;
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
  'Creates one confirmation request when a home admin inserts a visit with a provider, or when an update first makes a future awaiting visit eligible. Never reopens scheduled or accepted visits.';

create or replace function household.finish_visit_reply_without_request(
  p_home_id uuid,
  p_visit_id text,
  p_action text,
  p_actor uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visit household.records;
  v_payload jsonb;
  v_sp text;
  v_status text;
  v_decision_id text;
  v_body text;
  v_provider text;
begin
  perform household.lock_home_for_event_decision(p_home_id);
  select * into v_visit
  from household.records
  where home_id = p_home_id
    and kind in ('visit', 'appointment')
    and record_id = p_visit_id
  for update;
  if not found or v_visit.deleted_at is not null then
    raise exception 'visit not found';
  end if;
  perform 1
  from household.event_requests
  where home_id = p_home_id and visit_id = p_visit_id
  for update;
  perform 1
  from household.confirmations
  where home_id = p_home_id and visit_id = p_visit_id
  for update;

  v_payload := household.stamp_home_timezone(p_home_id, v_visit.payload);
  v_sp := nullif(btrim(coalesce(v_payload->>'spId', '')), '');
  if p_actor is not null then
    if household.provider_sp_id(p_home_id, p_actor) is distinct from v_sp
       and household.caller_sp_id(p_home_id) is distinct from v_sp then
      raise exception 'not allowed';
    end if;
  end if;
  if coalesce(v_payload->>'eventStatus', '') in ('confirmed', 'rejected')
     or coalesce(v_payload->>'confirmStatus', '') in ('yes', 'no') then
    return;
  end if;

  v_status := case when p_action = 'confirm' then 'confirmed' else 'rejected' end;
  update household.records
  set payload = household.stamp_visit_event_status(v_payload, v_status),
      updated_at = now()
  where home_id = p_home_id
    and kind in ('visit', 'appointment')
    and record_id = p_visit_id
    and deleted_at is null;

  update household.confirmations
  set status = case when v_status = 'confirmed' then 'yes' else 'no' end,
      answered_at = now()
  where home_id = p_home_id
    and visit_id = p_visit_id
    and status = 'pending';

  v_provider := household.event_request_provider_name(p_home_id, v_sp);
  v_decision_id := left('ed-' || p_visit_id, 80);
  v_body := left(
    household.event_request_first_name(v_provider)
    || case when v_status = 'confirmed' then ' confirmed the ' else ' rejected the ' end
    || case when coalesce(v_payload->>'recurrence', 'none') in ('', 'none') then 'one-time' else 'recurring' end
    || ' appointment for '
    || household.event_request_when_label(v_payload)
    || '.',
    4000
  );
  insert into household.home_messages (
    home_id, id, thread_id, sp_id, author_role, author_user_id, body
  )
  values (
    p_home_id,
    v_decision_id,
    'thread-' || v_sp,
    v_sp,
    'customer',
    null,
    v_body
  )
  on conflict (home_id, id) do nothing;
end;
$$;

revoke all on function household.finish_visit_reply_without_request(uuid, text, text, uuid) from public, anon, authenticated;

-- Live apply_event_reply_from_message. A typed YES/NO still works when no request row exists.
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
    on v.home_id = r.home_id and v.kind in ('visit', 'appointment') and v.record_id = r.visit_id
  where r.home_id = new.home_id
    and r.sp_id = v_sp
    and r.status = 'pending'
    and m.thread_id = new.thread_id
    and v.deleted_at is null
    and coalesce(v.payload->>'status', '') is distinct from 'cancelled'
    and nullif(btrim(coalesce(v.payload->>'spId', '')), '') = v_sp;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    select coalesce(array_agg(v.record_id order by v.record_id), array[]::text[])
      into v_ids
    from household.records v
    where v.home_id = new.home_id
      and v.kind in ('visit', 'appointment')
      and v.deleted_at is null
      and coalesce(v.payload->>'status', '') = 'awaiting'
      and nullif(btrim(coalesce(v.payload->>'spId', '')), '') = v_sp
      and not exists (
        select 1 from household.event_requests r
        where r.home_id = v.home_id and r.visit_id = v.record_id
      );
  end if;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return new;
  end if;

  if coalesce(array_length(v_ids, 1), 0) = 1 then
    perform household.lock_home_for_event_decision(new.home_id);
    perform 1
    from household.records
    where home_id = new.home_id
      and kind in ('visit', 'appointment')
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
    on v.home_id = r.home_id and v.kind in ('visit', 'appointment') and v.record_id = r.visit_id
  where r.home_id = new.home_id
    and r.sp_id = v_sp
    and r.status = 'pending'
    and m.thread_id = new.thread_id
    and v.deleted_at is null
    and coalesce(v.payload->>'status', '') is distinct from 'cancelled'
    and nullif(btrim(coalesce(v.payload->>'spId', '')), '') = v_sp;
  if v_pending = 0 then
    select count(*)::integer into v_pending
    from household.records v
    where v.home_id = new.home_id
      and v.kind in ('visit', 'appointment')
      and v.deleted_at is null
      and coalesce(v.payload->>'status', '') = 'awaiting'
      and nullif(btrim(coalesce(v.payload->>'spId', '')), '') = v_sp
      and v.record_id = any (v_ids);
  end if;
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
    on v.home_id = r.home_id and v.kind in ('visit', 'appointment') and v.record_id = r.visit_id
  where r.home_id = new.home_id
    and r.sp_id = v_sp
    and r.status = 'pending'
    and m.thread_id = new.thread_id
    and v.deleted_at is null
    and coalesce(v.payload->>'status', '') is distinct from 'cancelled'
    and nullif(btrim(coalesce(v.payload->>'spId', '')), '') = v_sp
  limit 1;
  if v_visit_id is null then
    v_visit_id := v_ids[1];
  end if;
  if v_visit_id is null then
    return new;
  end if;

  if exists (
    select 1 from household.event_requests
    where home_id = new.home_id and visit_id = v_visit_id
  ) then
    perform household.finish_event_request_decision(new.home_id, v_visit_id, v_action, new.author_user_id);
  else
    perform household.finish_visit_reply_without_request(new.home_id, v_visit_id, v_action, new.author_user_id);
  end if;
  return new;
exception
  when others then
    if sqlerrm in ('not allowed', 'visit not found') then
      return new;
    end if;
    raise;
end;
$$;

-- Live confirmation_revoke. Also writes the visit confirmStatus.
CREATE OR REPLACE FUNCTION public.confirmation_revoke(p_key text, p_visit_id text, p_home_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_home uuid;
begin
  if p_visit_id is null or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid confirmation';
  end if;
  if p_home_id is not null then
    v_home := p_home_id;
    if auth.uid() is null then
      raise exception 'sign in first';
    end if;
    if not household.caller_is_home_admin(v_home) and household.caller_sp_id(v_home) is null then
      raise exception 'not allowed';
    end if;
  elsif p_key is not null and p_key <> '' then
    select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  end if;
  if v_home is null then
    raise exception 'home not found';
  end if;
  perform household.lock_home_for_event_decision(v_home);
  perform 1
  from household.records
  where home_id = v_home
    and kind in ('visit', 'appointment')
    and record_id = p_visit_id
  for update;
  perform 1
  from household.event_requests
  where home_id = v_home
    and visit_id = p_visit_id
  for update;
  perform 1
  from household.confirmations
  where home_id = v_home
    and visit_id = p_visit_id
  for update;
  update household.confirmations
  set status = 'canceled', answered_at = pg_catalog.now()
  where home_id = v_home
    and visit_id = p_visit_id
    and status = 'pending';
  if household.caller_sp_id(v_home) is not null
     and not household.caller_is_home_admin(v_home) then
    update household.records
    set payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object('confirmStatus', 'no'),
        updated_at = now()
    where home_id = v_home
      and kind in ('visit', 'appointment')
      and record_id = p_visit_id
      and deleted_at is null
      and coalesce(payload->>'confirmStatus', '') is distinct from 'yes';
  end if;
end;
$function$;

revoke all on function public.confirmation_revoke(text, text, uuid) from public, anon;
grant execute on function public.confirmation_revoke(text, text, uuid) to authenticated;

-- Live provider_visit_save. A provider cancel of a waiting request records the rejection.
CREATE OR REPLACE FUNCTION public.provider_visit_save(p_home_id uuid, p_visit jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id text := p_visit->>'id';
  v_sp text;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  if v_id is null or v_id = '' then
    raise exception 'visit not found';
  end if;
  if not household.provider_can_write_visit(p_home_id, v_id) then
    raise exception 'not allowed';
  end if;
  select payload into v_existing
  from household.records
  where home_id = p_home_id and kind = 'visit' and record_id = v_id and deleted_at is null;
  if v_existing is null then
    raise exception 'visit not found';
  end if;
  v_sp := household.caller_sp_id(p_home_id);
  if v_sp is not null and v_existing->>'spId' is distinct from v_sp then
    raise exception 'not allowed';
  end if;
  if coalesce(p_visit->>'status', '') = 'cancelled'
     and coalesce(v_existing->>'status', '') in ('awaiting', 'scheduled')
     and (
       coalesce(v_existing->>'eventStatus', '') = 'pending'
       or coalesce(v_existing->>'confirmStatus', '') = 'awaiting'
       or exists (
         select 1 from household.event_requests
         where home_id = p_home_id and visit_id = v_id and status = 'pending'
       )
     ) then
    perform household.provider_decline_visit(p_home_id, v_id, auth.uid());
    return jsonb_build_object('ok', true);
  end if;
  update household.records
  set payload = v_existing
        || jsonb_build_object(
          'status', coalesce(p_visit->>'status', v_existing->>'status'),
          'paymentStatus', coalesce(p_visit->>'paymentStatus', v_existing->>'paymentStatus'),
          'checkedInAt', coalesce(p_visit->>'checkedInAt', v_existing->>'checkedInAt'),
          'checkedOutAt', coalesce(p_visit->>'checkedOutAt', v_existing->>'checkedOutAt'),
          'checklist', coalesce(p_visit->'checklist', v_existing->'checklist'),
          'leaveChecklist', coalesce(p_visit->'leaveChecklist', v_existing->'leaveChecklist'),
          'proof', coalesce(p_visit->'proof', v_existing->'proof'),
          'feedback', coalesce(p_visit->'feedback', v_existing->'feedback'),
          'updatedAt', now()
        ),
      updated_at = now()
  where home_id = p_home_id and kind = 'visit' and record_id = v_id;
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
$function$;

create or replace function public.request_provider_time(
  p_home_id uuid,
  p_sp_id text,
  p_start text,
  p_end text,
  p_note text default '',
  p_visit_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_visit_id text;
  v_payload jsonb;
  v_now timestamptz := now();
  v_existing household.records;
  v_provider jsonb;
  v_rate numeric := 0;
  v_client text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  if coalesce(p_start, '') = '' or coalesce(p_end, '') = '' then
    raise exception 'invalid time';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  v_visit_id := coalesce(nullif(btrim(p_visit_id), ''), 'visit-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  if v_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid visit';
  end if;
  select * into v_existing
  from household.records
  where home_id = p_home_id
    and kind = 'visit'
    and record_id = v_visit_id
  for update;
  if found then
    if v_existing.deleted_at is not null then
      raise exception 'visit was deleted';
    end if;
    return jsonb_build_object(
      'visitId', v_visit_id,
      'messageId', coalesce(
        (select message_id from household.event_requests where home_id = p_home_id and visit_id = v_visit_id),
        household.event_request_message_id(v_visit_id)
      ),
      'unchanged', true
    );
  end if;
  select payload into v_provider
  from household.records
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;
  if v_provider is null then
    raise exception 'invalid provider';
  end if;
  begin
    v_rate := coalesce((v_provider->>'rate')::numeric, 0);
  exception
    when others then
      v_rate := 0;
  end;
  v_client := nullif(btrim(coalesce(v_provider->>'clientId', '')), '');
  if v_client is null then
    select nullif(btrim(coalesce(payload->>'clientId', '')), '')
      into v_client
    from household.records
    where home_id = p_home_id
      and kind = 'visit'
      and deleted_at is null
      and nullif(btrim(coalesce(payload->>'clientId', '')), '') is not null
    order by updated_at desc
    limit 1;
  end if;
  if v_client is null then
    v_client := 'self';
  end if;
  v_payload := household.stamp_home_timezone(p_home_id, jsonb_build_object(
    'id', v_visit_id,
    'spId', p_sp_id,
    'clientId', v_client,
    'start', p_start,
    'end', p_end,
    'status', 'awaiting',
    'kind', 'booking',
    'eventStatus', 'pending',
    'confirmStatus', 'awaiting',
    'paymentStatus', 'unpaid',
    'amount', v_rate,
    'notes', left(coalesce(p_note, ''), 2000),
    'createdAt', v_now,
    'updatedAt', v_now
  ));
  perform household.assert_new_booking_allowed(p_home_id, 'visit', v_visit_id, v_payload, null);
  insert into household.records (home_id, kind, record_id, payload, updated_at, deleted_at)
  values (p_home_id, 'visit', v_visit_id, v_payload, v_now, null);
  perform household.ensure_event_request(p_home_id, v_visit_id, v_payload);
  return jsonb_build_object(
    'visitId', v_visit_id,
    'messageId', household.event_request_message_id(v_visit_id),
    'unchanged', false
  );
end;
$$;

revoke all on function public.request_provider_time(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.request_provider_time(uuid, text, text, text, text, text) to authenticated;

create or replace function public.provider_decline_visit(p_home_id uuid, p_visit_id text, p_as_provider boolean default true)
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
  if p_home_id is null or p_visit_id is null or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'visit not found';
  end if;
  if household.caller_is_home_admin(p_home_id) and not p_as_provider then
    raise exception 'not allowed';
  end if;
  return household.provider_decline_visit(p_home_id, p_visit_id, v_uid);
end;
$$;

revoke all on function public.provider_decline_visit(uuid, text, boolean) from public, anon;
grant execute on function public.provider_decline_visit(uuid, text, boolean) to authenticated;

-- Live home_create. New homes store the time zone resolved from the address.
CREATE OR REPLACE FUNCTION public.home_create(p_key text, p_name text, p_address text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_hash text;
  v_home household.homes;
  v_name text;
  v_address text;
  v_count integer;
begin
  v_hash := household.key_hash(p_key);
  select * into v_home from household.homes where key_hash = v_hash;
  if found then
    perform household.require_owner(v_home.id);
    return pg_catalog.jsonb_build_object(
      'id', v_home.id,
      'name', v_home.name,
      'address', v_home.address,
      'phone', v_home.phone,
      'updated_at', v_home.updated_at
    );
  end if;

  perform household.hit_limit('create:global', 240, interval '1 hour');
  perform household.hit_limit('create:' || household.client_ip(), 40, interval '1 hour');

  v_name := left(btrim(coalesce(p_name, '')), 120);
  v_address := left(btrim(coalesce(p_address, '')), 240);
  if v_name = '' and v_address = '' then
    raise exception 'name or address required';
  end if;
  if v_name = '' then
    v_name := left(v_address, 120);
  end if;
  if household.address_is_owned(household.normalize_address(v_address), null::uuid) then
    raise exception 'address_owned';
  end if;

  select home_count into v_count from household.stats where id for update;
  if coalesce(v_count, 0) >= 4000 then
    raise exception 'storage is full';
  end if;

  insert into household.homes (key_hash, name, address)
  values (v_hash, v_name, v_address)
  returning * into v_home;

  update household.homes
  set timezone = household.home_timezone(v_home.id)
  where id = v_home.id
  returning * into v_home;

  update household.stats
  set home_count = home_count + 1
  where id;

  return pg_catalog.jsonb_build_object(
    'id', v_home.id,
    'name', v_home.name,
    'address', v_home.address,
    'phone', v_home.phone,
    'updated_at', v_home.updated_at
  );
end;
$function$;

revoke all on function public.home_create(text, text, text) from public;
grant execute on function public.home_create(text, text, text) to anon, authenticated, service_role;

update household.homes
set timezone = household.home_timezone(id)
where timezone is null or btrim(timezone) = '';

-- Backfill future awaiting visits that have a provider and no request.
-- Scheduled, accepted, past, and cancelled visits stay unchanged.
do $$
declare
  v_row household.records;
begin
  perform set_config('household.event_request_backfill', 'on', true);
  for v_row in
    select r.*
    from household.records r
    where r.kind in ('visit', 'appointment')
      and r.deleted_at is null
      and household.visit_is_future_awaiting(r.payload)
      and nullif(btrim(coalesce(r.payload->>'spId', '')), '') is not null
      and household.provider_access_status(r.home_id, btrim(r.payload->>'spId')) = 'active'
      and not exists (
        select 1
        from household.event_requests er
        where er.home_id = r.home_id
          and er.visit_id = r.record_id
      )
  loop
    perform household.ensure_event_request(v_row.home_id, v_row.record_id, v_row.payload);
  end loop;
end $$;

-- Live post_home_message. Request, decision, and proposal ids are server-owned.
CREATE OR REPLACE FUNCTION public.post_home_message(p_key text, p_id text, p_thread_id text, p_sp_id text, p_role text, p_body text, p_home_id uuid DEFAULT NULL::uuid, p_kind text DEFAULT NULL::text, p_media jsonb DEFAULT NULL::jsonb, p_proposal jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if p_id like 'er-%' or p_id like 'ed-%' or p_id like 'ep-%' then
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
$function$;

revoke all on function public.post_home_message(text, text, text, text, text, text, uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.post_home_message(text, text, text, text, text, text, uuid, text, jsonb, jsonb) to authenticated, service_role;

-- Live home_pull. Returns the stored home time zone.
CREATE OR REPLACE FUNCTION public.home_pull(p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_home household.homes;
  v_records jsonb;
begin
  perform household.hit_limit('pull:' || household.client_ip(), 600, interval '1 hour');
  select * into v_home from household.homes where key_hash = household.key_hash(p_key);
  if not found then
    raise exception 'home not found';
  end if;
  perform household.require_owner(v_home.id);
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'kind', r.kind,
    'id', r.record_id,
    'payload', r.payload,
    'updated_at', r.updated_at,
    'deleted_at', r.deleted_at
  ) order by r.updated_at), '[]'::jsonb)
  into v_records
  from household.records r
  where r.home_id = v_home.id;
  return pg_catalog.jsonb_build_object(
    'home', pg_catalog.jsonb_build_object(
      'id', v_home.id,
      'name', v_home.name,
      'address', v_home.address,
      'phone', v_home.phone,
      'timezone', v_home.timezone,
      'updated_at', v_home.updated_at
    ),
    'records', v_records
  );
end;
$function$
;

revoke all on function public.home_pull(text) from public;
grant execute on function public.home_pull(text) to anon, authenticated, service_role;

-- Live member_pull. Returns the stored home time zone.
CREATE OR REPLACE FUNCTION public.member_pull(p_home_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_home household.homes;
  v_records jsonb;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('member-pull:' || v_uid::text, 600, interval '1 hour');
  if p_home_id is null or not exists (
    select 1 from household.memberships
    where home_id = p_home_id
      and user_id = v_uid
      and role in ('customer', 'co_owner')
  ) then
    raise exception 'not allowed';
  end if;
  select * into v_home from household.homes where id = p_home_id;
  if not found then
    raise exception 'home not found';
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'kind', r.kind,
    'id', r.record_id,
    'payload', r.payload,
    'updated_at', r.updated_at,
    'deleted_at', r.deleted_at
  ) order by r.updated_at), '[]'::jsonb)
  into v_records
  from household.records r
  where r.home_id = v_home.id;
  return pg_catalog.jsonb_build_object(
    'home', pg_catalog.jsonb_build_object(
      'id', v_home.id,
      'name', v_home.name,
      'address', v_home.address,
      'phone', v_home.phone,
      'timezone', v_home.timezone,
      'updated_at', v_home.updated_at
    ),
    'records', v_records
  );
end;
$function$
;

revoke all on function public.member_pull(uuid) from public, anon;
grant execute on function public.member_pull(uuid) to authenticated, service_role;

-- Live provider_pull. Returns the stored home time zone.
CREATE OR REPLACE FUNCTION public.provider_pull(p_home_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      'timezone', v_home.timezone,
      'updated_at', v_home.updated_at
    ),
    'records', v_records
  );
end;
$function$
;

revoke all on function public.provider_pull(uuid) from public, anon;
grant execute on function public.provider_pull(uuid) to authenticated, service_role;
