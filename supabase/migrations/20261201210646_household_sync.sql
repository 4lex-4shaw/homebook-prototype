-- Household backup for anonymous visitors.
-- Anonymous sign-ins are disabled on project ffhmsxgqzmljpyyidfrz
-- (auth returns anonymous_provider_disabled), so each home is opened with a
-- device-generated 128-bit key. The database stores only a SHA-256 hash.
-- These functions do not read or write feedback_tickets, ticket_events, or ticket_builds.

create schema if not exists household;

revoke all on schema household from public;
revoke all on schema household from anon, authenticated;

create table if not exists household.homes (
  id uuid primary key default gen_random_uuid(),
  key_hash text not null unique,
  name text not null,
  address text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint homes_name_len check (char_length(name) between 1 and 120),
  constraint homes_address_len check (char_length(address) <= 240)
);

create table if not exists household.records (
  home_id uuid not null references household.homes (id) on delete cascade,
  kind text not null,
  record_id text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  primary key (home_id, kind, record_id),
  constraint records_kind_check check (kind = any (array['provider', 'note', 'visit', 'appointment']::text[])),
  constraint records_id_check check (record_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint records_payload_size check (octet_length(payload::text) <= 48000)
);

create index if not exists records_home_id_idx on household.records (home_id);

create table if not exists household.limits (
  bucket text primary key,
  window_start timestamptz not null default now(),
  hits integer not null default 0
);

create table if not exists household.stats (
  id boolean primary key default true,
  payload_bytes bigint not null default 0,
  home_count integer not null default 0,
  constraint stats_singleton check (id)
);

insert into household.stats (id)
values (true)
on conflict (id) do nothing;

alter table household.homes enable row level security;
alter table household.records enable row level security;
alter table household.limits enable row level security;
alter table household.stats enable row level security;

revoke all on all tables in schema household from public, anon, authenticated;

create or replace function household.key_hash(p_key text)
returns text
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{22,64}$' then
    raise exception 'invalid household key';
  end if;
  return encode(extensions.digest(convert_to(p_key, 'utf8'), 'sha256'), 'hex');
end;
$$;

create or replace function household.client_ip()
returns text
language sql
stable
set search_path = ''
as $$
  select left(split_part(coalesce(
    nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for',
    pg_catalog.inet_client_addr()::text,
    'unknown'
  ), ',', 1), 80);
$$;

create or replace function household.hit_limit(p_bucket text, p_max integer, p_window interval)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_hits integer;
begin
  insert into household.limits as lim (bucket, window_start, hits)
  values (p_bucket, pg_catalog.now(), 1)
  on conflict (bucket) do update
    set
      hits = case
        when lim.window_start < pg_catalog.now() - p_window then 1
        else lim.hits + 1
      end,
      window_start = case
        when lim.window_start < pg_catalog.now() - p_window then pg_catalog.now()
        else lim.window_start
      end
  returning hits into v_hits;
  if v_hits > p_max then
    raise exception 'too many requests';
  end if;
end;
$$;

revoke all on function household.key_hash(text) from public, anon, authenticated;
revoke all on function household.client_ip() from public, anon, authenticated;
revoke all on function household.hit_limit(text, integer, interval) from public, anon, authenticated;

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
    if v_profile_at is not null
      and v_profile_at > v_home.updated_at
      and v_profile_at <= pg_catalog.now() + interval '10 minutes'
      and (v_profile_name <> '' or v_profile_address <> '')
    then
      update household.homes
      set
        name = case when v_profile_name <> '' then v_profile_name else name end,
        address = v_profile_address,
        updated_at = v_profile_at
      where id = v_home.id;
    end if;
  end if;

  return pg_catalog.jsonb_build_object('ok', true, 'accepted', v_accepted, 'skipped', v_skipped);
end;
$$;

create or replace function public.home_delete(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform household.hit_limit('delete:' || household.client_ip(), 30, interval '1 hour');
  select id into v_id from household.homes where key_hash = household.key_hash(p_key) for update;
  if not found then
    raise exception 'home not found';
  end if;
  delete from household.homes where id = v_id;
  update household.stats
  set
    home_count = (select count(*) from household.homes),
    payload_bytes = (select coalesce(sum(pg_catalog.octet_length(payload::text)), 0) from household.records)
  where id;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.home_create(text, text, text) from public;
revoke all on function public.home_pull(text) from public;
revoke all on function public.home_push(text, jsonb, jsonb) from public;
revoke all on function public.home_delete(text) from public;

grant execute on function public.home_create(text, text, text) to anon, authenticated;
grant execute on function public.home_pull(text) to anon, authenticated;
grant execute on function public.home_push(text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.home_delete(text) to anon, authenticated;

comment on function public.home_create(text, text, text) is
  'Create or reopen a household from its recovery key. The key is hashed before it is stored.';
comment on function public.home_pull(text) is
  'Read one household. The key selects the row; other households are not visible.';
comment on function public.home_push(text, jsonb, jsonb) is
  'Upsert records for one household. Last write wins per record by updated_at.';
comment on function public.home_delete(text) is
  'Delete one household and its records. The recovery key is required.';

notify pgrst, 'reload schema';
