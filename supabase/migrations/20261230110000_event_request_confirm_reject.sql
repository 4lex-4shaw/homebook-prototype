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
  primary key (home_id, visit_id),
  constraint event_requests_status_check check (status = any (array['pending', 'confirmed', 'rejected']::text[])),
  constraint event_requests_visit_id_check check (visit_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint event_requests_sp_id_check check (sp_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint event_requests_message_id_check check (message_id ~ '^[A-Za-z0-9_-]{1,80}$')
);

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

  v_title := left(coalesce(nullif(btrim(p_payload->>'title'), ''), 'Visit'), 200);
  v_start := coalesce(p_payload->>'start', '');
  v_end := coalesce(p_payload->>'end', '');
  v_message_id := household.event_request_message_id(p_visit_id);
  v_body := left(
    case
      when nullif(btrim(coalesce(p_payload->>'title', '')), '') is null then 'Please confirm this visit.'
      else 'Please confirm this event: ' || v_title || '.'
    end,
    4000
  );

  insert into household.event_requests (
    home_id, visit_id, sp_id, message_id, status, title, start_at, end_at
  )
  values (
    p_home_id, p_visit_id, v_sp, v_message_id, 'pending', v_title, v_start, v_end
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

create or replace function household.sync_event_request_from_visit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if new.kind is distinct from 'visit' then
    return new;
  end if;
  if new.deleted_at is not null then
    return new;
  end if;

  select status into v_status
  from household.event_requests
  where home_id = new.home_id and visit_id = new.record_id;

  if v_status is not null then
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

  -- Existing visits have no request row. Later edits, check-in, check-out,
  -- and sync writes must not create one or restamp status.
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
  'Creates one confirmation request only when a home admin inserts a new event or Request a visit booking with a provider. Updates, including one-occurrence edits, never create a request. A multi-slot series is one visit row, so it gets one request.';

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
  v_row household.event_requests;
  v_next text;
  v_proposal_status text;
  v_updated integer := 0;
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

  select * into v_row
  from household.event_requests
  where home_id = p_home_id and visit_id = p_visit_id
  for update;
  if not found then
    raise exception 'visit not found';
  end if;
  if v_row.sp_id is distinct from v_sp then
    raise exception 'not allowed';
  end if;
  if household.provider_lacks_home_access(p_home_id, v_sp) then
    raise exception 'not allowed';
  end if;

  v_next := case when p_action = 'confirm' then 'confirmed' else 'rejected' end;
  v_proposal_status := case when p_action = 'confirm' then 'accepted' else 'declined' end;

  update household.event_requests
  set status = v_next,
      decided_at = now(),
      decided_by = v_uid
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
  end if;

  return jsonb_build_object(
    'visitId', v_row.visit_id,
    'status', v_row.status,
    'messageId', v_row.message_id,
    'alreadyDecided', v_updated = 0
  );
end;
$$;

revoke all on function public.respond_event_request(uuid, text, text, boolean) from public, anon;
grant execute on function public.respond_event_request(uuid, text, text, boolean) to authenticated;

comment on function public.respond_event_request(uuid, text, text, boolean) is
  'Assigned provider confirms or rejects an owner-created event. The first decision wins. Later presses return the stored status.';

comment on table household.event_requests is
  'One confirmation request per owner-created event that names a provider. Status is pending, confirmed, or rejected.';

create or replace function household.apply_phone_confirmation_to_event_request(p_home_id uuid, p_visit_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row household.event_requests;
  v_updated integer := 0;
begin
  if p_home_id is null or p_visit_id is null then
    return;
  end if;
  update household.event_requests
  set status = 'confirmed',
      decided_at = now()
  where home_id = p_home_id
    and visit_id = p_visit_id
    and status = 'pending';
  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    return;
  end if;
  select * into v_row
  from household.event_requests
  where home_id = p_home_id and visit_id = p_visit_id;
  update household.records
  set payload = household.stamp_visit_event_status(payload, 'confirmed'),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'visit'
    and record_id = p_visit_id
    and deleted_at is null;
  update household.home_messages
  set proposal = coalesce(proposal, '{}'::jsonb) || jsonb_build_object(
    'kind', 'event_request',
    'status', 'accepted',
    'visitId', p_visit_id
  )
  where home_id = p_home_id
    and id = v_row.message_id;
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
  if v_row.status = 'pending' and not household.confirmation_visit_live(v_row.home_id, v_row.visit_id, p_token) then
    if exists (
      select 1
      from household.records
      where home_id = v_row.home_id
        and record_id = v_row.visit_id
        and kind in ('visit', 'appointment')
    ) then
      update household.confirmations
      set status = 'no', answered_at = pg_catalog.now()
      where token_hash = v_row.token_hash and status = 'pending';
    end if;
    return pg_catalog.jsonb_build_object('status', 'no', 'summary', v_row.summary, 'profile', null);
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
    perform household.apply_phone_confirmation_to_event_request(v_row.home_id, v_row.visit_id);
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
  if p_visit_id is null or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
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
  insert into household.confirmations (token_hash, home_id, visit_id, summary, profile, status, answered_at)
  values (
    v_hash,
    v_home,
    p_visit_id,
    btrim(p_summary),
    p_profile,
    v_status,
    case when v_status = 'pending' then null else now() end
  )
  on conflict (token_hash) do update
    set
      summary = excluded.summary,
      profile = coalesce(excluded.profile, household.confirmations.profile),
      status = case
        when household.confirmations.status = 'pending' and excluded.status <> 'pending' then excluded.status
        else household.confirmations.status
      end,
      answered_at = case
        when household.confirmations.status = 'pending' and excluded.status <> 'pending' then now()
        else household.confirmations.answered_at
      end
    where household.confirmations.home_id = excluded.home_id
      and household.confirmations.status = 'pending';
end;
$$;

notify pgrst, 'reload schema';
