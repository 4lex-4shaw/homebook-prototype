-- Owner-only events with no provider stay private to the home's owners.
-- Providers cannot read those visit or appointment rows through pull RPCs,
-- schedule RPCs, busy-slot RPCs, or Realtime SELECT policies.
-- Empty, missing, and JSON-null provider ids are stored as JSON null.
-- Apply after 20261228010000_narrow_house_manager_note_visibility.sql.
-- NOT applied live. Do not run this from the coding agent against production.

create or replace function household.assigned_event_provider(p_kind text, p_payload jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_kind = 'visit' then nullif(btrim(coalesce(p_payload->>'spId', '')), '')
    when p_kind = 'appointment' then nullif(btrim(coalesce(p_payload->>'providerId', '')), '')
    else null
  end;
$$;

revoke all on function household.assigned_event_provider(text, jsonb) from public, anon;
grant execute on function household.assigned_event_provider(text, jsonb) to authenticated;

create or replace function household.normalize_unassigned_event_payload()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind = 'visit' and household.assigned_event_provider('visit', new.payload) is null then
    new.payload := jsonb_set(coalesce(new.payload, '{}'::jsonb), '{spId}', 'null'::jsonb, true);
  elsif new.kind = 'appointment' and household.assigned_event_provider('appointment', new.payload) is null then
    new.payload := jsonb_set(coalesce(new.payload, '{}'::jsonb), '{providerId}', 'null'::jsonb, true);
  end if;
  return new;
end;
$$;

drop trigger if exists records_normalize_unassigned_event on household.records;
create trigger records_normalize_unassigned_event
before insert or update of payload, kind on household.records
for each row
execute function household.normalize_unassigned_event_payload();

update household.records
set payload = jsonb_set(payload, '{spId}', 'null'::jsonb, true)
where kind = 'visit'
  and household.assigned_event_provider('visit', payload) is null
  and payload->'spId' is distinct from 'null'::jsonb;

update household.records
set payload = jsonb_set(payload, '{providerId}', 'null'::jsonb, true)
where kind = 'appointment'
  and household.assigned_event_provider('appointment', payload) is null
  and payload ? 'providerId'
  and payload->'providerId' is distinct from 'null'::jsonb;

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
  if p_kind in ('visit', 'appointment') then
    v_assigned := household.assigned_event_provider(p_kind, p_payload);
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
      or (r.kind = 'visit' and household.assigned_event_provider('visit', r.payload) = v_sp)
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
        'start', r.payload->>'start',
        'end', r.payload->>'end',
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
  'Home owners and co-owners see other in-app booked times for a linked provider. The payload has start, end, and a booked label only.';

comment on function household.assigned_event_provider(text, jsonb) is
  'Provider id on a visit or appointment. Empty, missing, and JSON-null ids mean the event has no provider.';

grant select on table household.records to authenticated;
alter table household.records replica identity full;
