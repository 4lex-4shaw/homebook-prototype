-- Customer phone lives on the home, next to name and address.
-- The app models a customer as the owner of one household. That profile
-- already syncs through home_create, home_pull, and home_push, including
-- for a home that has not been claimed by an account. Memberships only
-- record who claimed the home. There is no separate member profile.
--
-- household.homes already has row level security on, and anon and
-- authenticated have no table privileges. This column stays behind the
-- same recovery-key and membership checks that already return name and
-- address. A missing "phone" key leaves the stored number unchanged.

alter table household.homes
  add column if not exists phone text;

alter table household.homes
  drop constraint if exists homes_phone_check;

alter table household.homes
  add constraint homes_phone_check check (
    phone is null
    or (
      char_length(phone) <= 40
      and char_length(regexp_replace(phone, '[^0-9]', '', 'g')) between 7 and 15
    )
  );

comment on column household.homes.phone is
  'Customer phone for this home. Null until they enter one. Same readers as name and address.';

create or replace function public.home_create(p_key text, p_name text, p_address text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
    return pg_catalog.jsonb_build_object(
      'id', v_home.id,
      'name', v_home.name,
      'address', v_home.address,
      'phone', v_home.phone,
      'updated_at', v_home.updated_at
    );
  end if;

  perform household.hit_limit('create:' || household.client_ip(), 40, interval '1 hour');

  v_name := left(btrim(coalesce(p_name, '')), 120);
  v_address := left(btrim(coalesce(p_address, '')), 240);
  if v_name = '' and v_address = '' then
    raise exception 'name or address required';
  end if;
  if v_name = '' then
    v_name := left(v_address, 120);
  end if;

  select home_count into v_count from household.stats where id for update;
  if coalesce(v_count, 0) >= 4000 then
    raise exception 'storage is full';
  end if;

  insert into household.homes (key_hash, name, address)
  values (v_hash, v_name, v_address)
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
$$;

create or replace function public.home_pull(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_home household.homes;
  v_records jsonb;
begin
  perform household.hit_limit('pull:' || household.client_ip(), 600, interval '1 hour');
  select * into v_home from household.homes where key_hash = household.key_hash(p_key);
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
      'updated_at', v_home.updated_at
    ),
    'records', v_records
  );
end;
$$;

create or replace function public.home_push(p_key text, p_records jsonb, p_profile jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_home household.homes;
  v_row jsonb;
  v_kind text;
  v_id text;
  v_payload jsonb;
  v_updated timestamptz;
  v_deleted timestamptz;
  v_existing_at timestamptz;
  v_old integer;
  v_new integer;
  v_home_bytes bigint;
  v_global bigint;
  v_count integer;
  v_cap integer;
  v_accepted integer := 0;
  v_skipped integer := 0;
  v_seen integer := 0;
  v_profile_at timestamptz;
  v_profile_name text;
  v_profile_address text;
  v_phone_present boolean := false;
  v_phone_raw text;
  v_profile_phone text;
begin
  if p_records is null or pg_catalog.jsonb_typeof(p_records) <> 'array' then
    raise exception 'records must be a list';
  end if;
  if pg_catalog.octet_length(p_records::text) > 2000000 then
    raise exception 'payload too large';
  end if;
  perform household.hit_limit('push:' || household.client_ip(), 600, interval '1 hour');

  select * into v_home from household.homes where key_hash = household.key_hash(p_key) for update;
  if not found then
    raise exception 'home not found';
  end if;

  select coalesce(sum(pg_catalog.octet_length(payload::text)), 0)
  into v_home_bytes
  from household.records
  where home_id = v_home.id;

  select payload_bytes into v_global from household.stats where id for update;

  for v_row in select value from pg_catalog.jsonb_array_elements(p_records)
  loop
    v_seen := v_seen + 1;
    if v_seen > 40 then
      raise exception 'too many records in one save';
    end if;
    v_kind := v_row->>'kind';
    v_id := v_row->>'id';
    if v_kind is null or v_kind <> all (array['provider', 'note', 'visit', 'appointment']::text[]) then
      raise exception 'unknown record kind';
    end if;
    if v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,80}$' then
      raise exception 'invalid record id';
    end if;
    begin
      v_updated := (v_row->>'updated_at')::timestamptz;
    exception when others then
      raise exception 'invalid updated_at';
    end;
    if v_updated is null then
      raise exception 'invalid updated_at';
    end if;
    if v_updated > pg_catalog.now() + interval '10 minutes' then
      v_updated := pg_catalog.now();
    end if;
    v_deleted := null;
    if nullif(v_row->>'deleted_at', '') is not null then
      begin
        v_deleted := (v_row->>'deleted_at')::timestamptz;
      exception when others then
        raise exception 'invalid deleted_at';
      end;
    end if;
    if v_deleted is not null then
      v_payload := '{}'::jsonb;
    else
      v_payload := coalesce(v_row->'payload', '{}'::jsonb);
      if pg_catalog.jsonb_typeof(v_payload) <> 'object' then
        raise exception 'record payload must be an object';
      end if;
    end if;
    if pg_catalog.octet_length(v_payload::text) > 48000 then
      raise exception 'record is too large';
    end if;

    v_cap := case v_kind
      when 'provider' then 50
      when 'note' then 250
      when 'visit' then 250
      else 400
    end;
    if v_deleted is null and not exists (
      select 1 from household.records
      where home_id = v_home.id and kind = v_kind and record_id = v_id and deleted_at is null
    ) then
      select count(*) into v_count
      from household.records
      where home_id = v_home.id and kind = v_kind and deleted_at is null;
      if v_count >= v_cap then
        raise exception 'household row limit reached';
      end if;
    end if;

    select updated_at, pg_catalog.octet_length(payload::text)
    into v_existing_at, v_old
    from household.records
    where home_id = v_home.id and kind = v_kind and record_id = v_id;
    if not found then
      v_old := 0;
    end if;
    if v_existing_at is not null and v_existing_at >= v_updated then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_new := pg_catalog.octet_length(v_payload::text);
    if v_home_bytes - coalesce(v_old, 0) + v_new > 1500 * 1024 then
      raise exception 'household storage limit reached';
    end if;
    if v_global - coalesce(v_old, 0) + v_new > 350 * 1024 * 1024 then
      raise exception 'storage is full';
    end if;

    insert into household.records as rec (home_id, kind, record_id, payload, updated_at, deleted_at)
    values (v_home.id, v_kind, v_id, v_payload, v_updated, v_deleted)
    on conflict (home_id, kind, record_id) do update
      set payload = excluded.payload,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at;

    v_home_bytes := v_home_bytes - coalesce(v_old, 0) + v_new;
    v_global := v_global - coalesce(v_old, 0) + v_new;
    v_accepted := v_accepted + 1;
  end loop;

  update household.stats
  set payload_bytes = (
    select coalesce(sum(pg_catalog.octet_length(payload::text)), 0) from household.records
  )
  where id;

  if p_profile is not null and pg_catalog.jsonb_typeof(p_profile) = 'object' then
    begin
      v_profile_at := nullif(p_profile->>'updated_at', '')::timestamptz;
    exception when others then
      v_profile_at := null;
    end;
    v_profile_name := left(btrim(coalesce(p_profile->>'name', '')), 120);
    v_profile_address := left(btrim(coalesce(p_profile->>'address', '')), 240);
    v_phone_present := pg_catalog.jsonb_exists(p_profile, 'phone');
    v_profile_phone := null;
    if v_phone_present then
      v_phone_raw := btrim(coalesce(p_profile->>'phone', ''));
      if v_phone_raw <> '' then
        if char_length(v_phone_raw) > 40
          or char_length(regexp_replace(v_phone_raw, '[^0-9]', '', 'g')) < 7
          or char_length(regexp_replace(v_phone_raw, '[^0-9]', '', 'g')) > 15
        then
          raise exception 'invalid phone';
        end if;
        v_profile_phone := v_phone_raw;
      end if;
    end if;
    if v_profile_at is not null
      and v_profile_at > v_home.updated_at
      and v_profile_at <= pg_catalog.now() + interval '10 minutes'
      and (v_profile_name <> '' or v_profile_address <> '' or v_phone_present)
    then
      update household.homes
      set
        name = case when v_profile_name <> '' then v_profile_name else name end,
        address = v_profile_address,
        phone = case when v_phone_present then v_profile_phone else phone end,
        updated_at = v_profile_at
      where id = v_home.id;
    elsif v_phone_present
      and v_profile_phone is not null
      and v_home.phone is null
      and v_home.updated_at = v_home.created_at
    then
      -- The insert timestamp can land after the client's clock, so the
      -- first profile write would otherwise be dropped. Fill a still-empty
      -- phone only before any later profile edit.
      update household.homes
      set phone = v_profile_phone
      where id = v_home.id
        and phone is null
        and updated_at = created_at;
    end if;
  end if;

  return pg_catalog.jsonb_build_object('ok', true, 'accepted', v_accepted, 'skipped', v_skipped);
end;
$$;

create or replace function public.my_homes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', h.id,
      'name', h.name,
      'address', h.address,
      'phone', h.phone,
      'role', m.role,
      'recovery_key', k.recovery_key
    ) order by h.name)
    from household.memberships m
    join household.homes h on h.id = m.home_id
    join household.home_keys k on k.home_id = h.id
    where m.user_id = v_uid
  ), '[]'::jsonb);
end;
$$;

comment on function public.home_push(text, jsonb, jsonb) is
  'Upsert records for one household. Last write wins per record by updated_at. Profile phone is optional.';

revoke all on function public.home_create(text, text, text) from public;
revoke all on function public.home_pull(text) from public;
revoke all on function public.home_push(text, jsonb, jsonb) from public;
revoke all on function public.my_homes() from public;

grant execute on function public.home_create(text, text, text) to anon, authenticated;
grant execute on function public.home_pull(text) to anon, authenticated;
grant execute on function public.home_push(text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.my_homes() to authenticated;

notify pgrst, 'reload schema';
