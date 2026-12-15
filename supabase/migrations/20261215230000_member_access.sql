-- Member access, sealed recovery keys, and rate limits that a caller cannot reset.
-- Apply after 20261215203000_customer_phone.sql.
-- Existing homes keep their recovery keys: plaintext rows are sealed in this file
-- and the plaintext column is cleared. A provider membership does not receive the key.

do $ext$
begin
  create extension if not exists pgcrypto with schema extensions;
exception when others then
  null;
end
$ext$;

alter table household.memberships
  add column if not exists sp_id text;

alter table household.memberships
  drop constraint if exists memberships_sp_id_check;

alter table household.memberships
  add constraint memberships_sp_id_check check (
    sp_id is null or sp_id ~ '^[A-Za-z0-9_-]{1,80}$'
  );

create index if not exists memberships_home_sp_idx
  on household.memberships (home_id, sp_id)
  where sp_id is not null;

alter table household.invites
  add column if not exists sp_id text;

alter table household.home_keys
  add column if not exists sealed bytea;

comment on column household.home_keys.recovery_key is
  'Legacy plaintext. Empty once sealed is set. Readers use household.reveal_recovery_key.';

comment on column household.home_keys.sealed is
  'pgp_sym_encrypt of the recovery key. The wrap secret is not stored in this table.';

alter table household.home_messages
  add column if not exists author_user_id uuid;

create index if not exists limits_window_idx on household.limits (window_start);

create table if not exists household.recovery_wrap (
  id boolean primary key default true,
  secret text not null,
  constraint recovery_wrap_singleton check (id)
);

alter table household.recovery_wrap enable row level security;
revoke all on household.recovery_wrap from public, anon, authenticated;

-- The wrap secret is generated here, never written in source.
-- Vault keeps it outside this table when the extension is available.
insert into household.recovery_wrap (id, secret)
select true, 'pending'
where not exists (select 1 from household.recovery_wrap);

do $wrap$
declare
  v_secret text;
  v_use_vault boolean := false;
begin
  select secret into v_secret from household.recovery_wrap where id;
  if v_secret is not null and v_secret <> 'pending' and v_secret <> '' then
    return;
  end if;
  if to_regnamespace('vault') is not null
     and to_regprocedure('vault.create_secret(text, text, text)') is not null
  then
    begin
      if not exists (select 1 from vault.secrets where name = 'household_recovery_wrap') then
        perform vault.create_secret(
          encode(extensions.gen_random_bytes(32), 'hex'),
          'household_recovery_wrap',
          'Wraps household recovery keys. Generated in the database.'
        );
      end if;
      v_use_vault := true;
    exception when others then
      v_use_vault := false;
    end;
  end if;
  if v_use_vault then
    update household.recovery_wrap
    set secret = 'vault:household_recovery_wrap'
    where id;
    return;
  end if;
  update household.recovery_wrap
  set secret = encode(extensions.gen_random_bytes(32), 'hex')
  where id
    and (secret = 'pending' or secret = '');
end
$wrap$;

create or replace function household.recovery_secret()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_plain text;
begin
  select secret into v_secret from household.recovery_wrap where id;
  if v_secret is null or v_secret = '' or v_secret = 'pending' then
    raise exception 'recovery wrap is not configured';
  end if;
  if v_secret like 'vault:%' then
    select decrypted_secret into v_plain
    from vault.decrypted_secrets
    where name = substr(v_secret, 7)
    limit 1;
    if v_plain is null or v_plain = '' then
      raise exception 'recovery wrap is not configured';
    end if;
    return v_plain;
  end if;
  return v_secret;
end;
$$;

revoke all on function household.recovery_secret() from public, anon, authenticated;

create or replace function household.reveal_recovery_key(p_home uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sealed bytea;
begin
  select sealed into v_sealed from household.home_keys where home_id = p_home;
  if v_sealed is null then
    return null;
  end if;
  begin
    return extensions.pgp_sym_decrypt(v_sealed, household.recovery_secret());
  exception when others then
    return null;
  end;
end;
$$;

revoke all on function household.reveal_recovery_key(uuid) from public, anon, authenticated;

-- Seal keys that are still plaintext. Idempotent: a sealed row is left alone.
update household.home_keys
set
  sealed = extensions.pgp_sym_encrypt(recovery_key, household.recovery_secret()),
  recovery_key = ''
where sealed is null
  and recovery_key <> '';

create or replace function household.client_ip()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_headers json;
  v_xff text;
  v_parts text[];
  v_last text;
begin
  -- A signed-in caller cannot reset the bucket by changing X-Forwarded-For.
  if auth.uid() is not null then
    return auth.uid()::text;
  end if;
  begin
    v_headers := nullif(pg_catalog.current_setting('request.headers', true), '')::json;
  exception when others then
    v_headers := null;
  end;
  v_xff := coalesce(v_headers->>'x-forwarded-for', '');
  if v_xff <> '' then
    v_parts := pg_catalog.regexp_split_to_array(v_xff, '\s*,\s*');
    if pg_catalog.cardinality(v_parts) > 0 then
      -- The last hop is the one a proxy appends. The first entry is caller-controlled.
      v_last := nullif(btrim(v_parts[pg_catalog.cardinality(v_parts)]), '');
    end if;
  end if;
  return left(coalesce(v_last, pg_catalog.inet_client_addr()::text, 'unknown'), 80);
end;
$$;

revoke all on function household.client_ip() from public, anon, authenticated;

create or replace function household.hit_limit(p_bucket text, p_max integer, p_window interval)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hits integer;
begin
  delete from household.limits
  where window_start < pg_catalog.now() - interval '3 hours';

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

revoke all on function household.hit_limit(text, integer, interval) from public, anon, authenticated;

-- Once a home has an owner, the recovery key alone is not enough.
-- Unclaimed homes still open with the key, which is how a phone starts a home before sign-in.
create or replace function household.require_owner(p_home uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from household.memberships
    where home_id = p_home and role = 'customer'
  ) then
    return;
  end if;
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if not exists (
    select 1 from household.memberships
    where home_id = p_home and user_id = auth.uid() and role = 'customer'
  ) then
    raise exception 'not allowed';
  end if;
end;
$$;

revoke all on function household.require_owner(uuid) from public, anon, authenticated;

-- Match provider memberships that were accepted before sp_id existed.
update household.memberships m
set sp_id = matched.record_id
from (
  select distinct on (m2.home_id, m2.user_id) m2.home_id, m2.user_id, r.record_id
  from household.memberships m2
  join auth.users u on u.id = m2.user_id
  join household.records r
    on r.home_id = m2.home_id
   and r.kind = 'provider'
   and r.deleted_at is null
   and lower(coalesce(r.payload->>'email', '')) = lower(u.email)
  where m2.role = 'provider'
    and m2.sp_id is null
    and coalesce(r.payload->>'email', '') <> ''
  order by m2.home_id, m2.user_id, r.record_id
) matched
where m.home_id = matched.home_id
  and m.user_id = matched.user_id
  and m.sp_id is null;

update household.invites i
set sp_id = r.record_id
from household.records r
where i.sp_id is null
  and r.home_id = i.home_id
  and r.kind = 'provider'
  and r.deleted_at is null
  and lower(coalesce(r.payload->>'email', '')) = lower(i.email)
  and coalesce(r.payload->>'email', '') <> '';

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
  perform household.hit_limit('push:global', 3000, interval '1 hour');
  perform household.hit_limit('push:' || household.client_ip(), 600, interval '1 hour');

  select * into v_home from household.homes where key_hash = household.key_hash(p_key) for update;
  if not found then
    raise exception 'home not found';
  end if;
  perform household.require_owner(v_home.id);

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
  ) + (
    select coalesce(sum(pg_catalog.octet_length(body)), 0) from household.home_messages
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
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('homes:' || v_uid::text, 120, interval '1 hour');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', h.id,
      'name', h.name,
      'address', h.address,
      'phone', h.phone,
      'role', m.role,
      'sp_id', m.sp_id,
      'recovery_key', case when m.role = 'customer' then household.reveal_recovery_key(h.id) else null end
    ) order by h.name)
    from household.memberships m
    join household.homes h on h.id = m.home_id
    where m.user_id = v_uid
  ), '[]'::jsonb);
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
  perform household.require_owner(v_id);
  delete from household.homes where id = v_id;
  update household.stats
  set
    home_count = (select count(*) from household.homes),
    payload_bytes = (
      select coalesce(sum(pg_catalog.octet_length(payload::text)), 0) from household.records
    ) + (
      select coalesce(sum(pg_catalog.octet_length(body)), 0) from household.home_messages
    )
  where id;
  return pg_catalog.jsonb_build_object('ok', true);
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
  v_hash := household.token_hash(p_token);
  insert into household.confirmations (token_hash, home_id, visit_id, summary, profile)
  values (v_hash, v_home, p_visit_id, btrim(p_summary), p_profile)
  on conflict (token_hash) do update
    set
      summary = excluded.summary,
      profile = coalesce(excluded.profile, household.confirmations.profile)
    where household.confirmations.home_id = excluded.home_id
      and household.confirmations.status = 'pending';
end;
$$;

create or replace function public.confirmation_status(p_key text, p_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_home uuid;
begin
  perform household.hit_limit('confirm-status:' || household.client_ip(), 240, interval '1 hour');
  select c.status, c.home_id into v_status, v_home
  from household.confirmations c
  join household.homes h on h.id = c.home_id
  where c.token_hash = household.token_hash(p_token)
    and h.key_hash = household.key_hash(p_key);
  if not found then
    return 'missing';
  end if;
  perform household.require_owner(v_home);
  return v_status;
end;
$$;
create or replace function public.claim_home(p_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_home_id uuid;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('claim:' || v_uid::text, 30, interval '1 hour');
  select id into v_home_id
  from household.homes
  where key_hash = household.key_hash(p_key);
  if v_home_id is null then
    raise exception 'home not found';
  end if;
  if exists (
    select 1 from household.memberships
    where home_id = v_home_id and user_id <> v_uid and role = 'customer'
  ) then
    raise exception 'this home already belongs to an account';
  end if;
  if exists (
    select 1 from household.memberships
    where home_id = v_home_id and user_id = v_uid and role = 'provider'
  ) then
    raise exception 'not allowed';
  end if;
  insert into household.memberships (home_id, user_id, role)
  values (v_home_id, v_uid, 'customer')
  on conflict (home_id, user_id) do nothing;
  insert into household.home_keys (home_id, recovery_key, sealed)
  values (
    v_home_id,
    '',
    extensions.pgp_sym_encrypt(p_key, household.recovery_secret())
  )
  on conflict (home_id) do update
    set
      sealed = coalesce(household.home_keys.sealed, excluded.sealed),
      recovery_key = ''
    where household.home_keys.sealed is null;
  return v_home_id;
end;
$$;

revoke all on function public.claim_home(text) from public;
grant execute on function public.claim_home(text) to authenticated;

create or replace function public.invite_provider(p_key text, p_email text, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('invite:' || v_uid::text, 60, interval '1 hour');
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 200 then
    raise exception 'invalid email';
  end if;
  if p_sp_id is not null and p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  if v_home is null then
    raise exception 'home not found';
  end if;
  perform household.require_owner(v_home);
  if exists (
    select 1
    from household.memberships m
    join auth.users u on u.id = m.user_id
    where m.home_id = v_home
      and lower(u.email) = v_email
  ) then
    return pg_catalog.jsonb_build_object('status', 'already_member');
  end if;
  if exists (
    select 1 from household.invites
    where home_id = v_home and email = v_email
  ) then
    update household.invites
    set sp_id = coalesce(p_sp_id, sp_id)
    where home_id = v_home and email = v_email;
    return pg_catalog.jsonb_build_object('status', 'already_invited');
  end if;
  insert into household.invites (home_id, email, sp_id)
  values (v_home, v_email, p_sp_id);
  return pg_catalog.jsonb_build_object('status', 'invited');
end;
$$;

create or replace function public.invite_provider(p_key text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.invite_provider(p_key, p_email, null::text);
end;
$$;

revoke all on function public.invite_provider(text, text, text) from public;
revoke all on function public.invite_provider(text, text) from public;
grant execute on function public.invite_provider(text, text, text) to authenticated;
grant execute on function public.invite_provider(text, text) to authenticated;

create or replace function public.accept_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('accept:' || v_uid::text, 60, interval '1 hour');
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email = '' then
    return 0;
  end if;
  insert into household.memberships (home_id, user_id, role, sp_id)
  select i.home_id, v_uid, 'provider', i.sp_id
  from household.invites i
  where i.email = v_email
    and not exists (
      select 1 from household.memberships m
      where m.home_id = i.home_id and m.user_id = v_uid
    );
  get diagnostics v_count = row_count;
  update household.memberships m
  set sp_id = i.sp_id
  from household.invites i
  where m.user_id = v_uid
    and m.role = 'provider'
    and m.sp_id is null
    and i.home_id = m.home_id
    and i.email = v_email
    and i.sp_id is not null;
  return v_count;
end;
$$;

revoke all on function public.accept_invites() from public;
grant execute on function public.accept_invites() to authenticated;

create or replace function public.remove_provider(p_key text, p_sp_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  perform household.hit_limit('remove:' || v_uid::text, 30, interval '1 hour');
  select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  if v_home is null then
    raise exception 'home not found';
  end if;
  perform household.require_owner(v_home);
  delete from household.memberships
  where home_id = v_home and role = 'provider' and sp_id = p_sp_id;
  delete from household.invites i
  using household.records r
  where i.home_id = v_home
    and r.home_id = v_home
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
  where home_id = v_home and sp_id = p_sp_id;
end;
$$;

revoke all on function public.remove_provider(text, text) from public;
grant execute on function public.remove_provider(text, text) to authenticated;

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
  v_home household.homes;
  v_records jsonb;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('provider-pull:' || v_uid::text, 600, interval '1 hour');
  select sp_id into v_sp
  from household.memberships
  where home_id = p_home_id and user_id = v_uid and role = 'provider';
  if v_sp is null then
    raise exception 'not a member';
  end if;
  select * into v_home from household.homes where id = p_home_id;
  if not found then
    raise exception 'home not found';
  end if;
  select payload->>'kind' into v_kind
  from household.records
  where home_id = p_home_id and kind = 'provider' and record_id = v_sp and deleted_at is null;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'kind', r.kind,
    'id', r.record_id,
    'payload', r.payload,
    'updated_at', r.updated_at,
    'deleted_at', r.deleted_at
  ) order by r.updated_at), '[]'::jsonb)
  into v_records
  from household.records r
  where r.home_id = p_home_id
    and r.deleted_at is null
    and (
      (r.kind = 'provider' and r.record_id = v_sp)
      or (r.kind = 'visit' and r.payload->>'spId' = v_sp)
      or (r.kind = 'appointment' and r.payload->>'providerId' = v_sp)
      or (
        r.kind = 'note'
        and case
          when pg_catalog.jsonb_typeof(r.payload->'providerIds') = 'array'
            and pg_catalog.jsonb_array_length(r.payload->'providerIds') > 0
          then (r.payload->'providerIds') ? v_sp or (r.payload->'providerIds') ? 'all'
          else pg_catalog.jsonb_typeof(r.payload->'audience') = 'array'
            and (
              (r.payload->'audience') ? coalesce(v_kind, '')
              or (r.payload->'audience') ? 'all'
            )
        end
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

revoke all on function public.provider_pull(uuid) from public;
grant execute on function public.provider_pull(uuid) to authenticated;

create or replace function public.join_confirmed_home(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.confirmations;
  v_home household.homes;
  v_sp text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('join:' || v_uid::text, 30, interval '1 hour');
  select * into v_row
  from household.confirmations
  where token_hash = household.token_hash(p_token);
  if not found or v_row.status <> 'yes' then
    raise exception 'confirmation not found';
  end if;
  select * into v_home from household.homes where id = v_row.home_id;
  if not found then
    raise exception 'home not found';
  end if;
  if exists (
    select 1 from household.memberships
    where home_id = v_home.id and user_id = v_uid and role = 'customer'
  ) then
    return pg_catalog.jsonb_build_object(
      'role', 'customer',
      'id', v_home.id,
      'name', v_home.name,
      'address', v_home.address,
      'phone', v_home.phone,
      'sp_id', null
    );
  end if;
  select payload->>'spId' into v_sp
  from household.records
  where home_id = v_home.id and kind = 'visit' and record_id = v_row.visit_id;
  if v_sp is null or v_sp = '' then
    select payload->>'providerId' into v_sp
    from household.records
    where home_id = v_home.id and kind = 'appointment' and record_id = v_row.visit_id;
  end if;
  if v_sp is null or v_sp !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'provider not found';
  end if;
  insert into household.memberships (home_id, user_id, role, sp_id)
  values (v_home.id, v_uid, 'provider', v_sp)
  on conflict (home_id, user_id) do update
    set sp_id = coalesce(household.memberships.sp_id, excluded.sp_id)
    where household.memberships.role = 'provider';
  return pg_catalog.jsonb_build_object(
    'role', 'provider',
    'id', v_home.id,
    'name', v_home.name,
    'address', v_home.address,
    'phone', v_home.phone,
    'sp_id', v_sp
  );
end;
$$;

revoke all on function public.join_confirmed_home(text) from public;
grant execute on function public.join_confirmed_home(text) to authenticated;

drop function if exists public.post_home_message(text, text, text, text, text, text);

create or replace function public.post_home_message(
  p_key text,
  p_id text,
  p_thread_id text,
  p_sp_id text,
  p_role text,
  p_body text,
  p_home_id uuid default null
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
  v_sp text;
  v_body text;
  v_added integer;
  v_home_bytes bigint;
  v_global bigint;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('message:' || v_uid::text, 120, interval '1 hour');
  perform household.hit_limit('message:global', 2000, interval '1 hour');
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid record id';
  end if;
  if p_thread_id is null or p_thread_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid record id';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  v_body := btrim(coalesce(p_body, ''));
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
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
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = v_home and user_id = v_uid;
  if v_role is null then
    raise exception 'not a member';
  end if;
  if v_role = 'provider' and (v_sp is null or v_sp <> p_sp_id) then
    raise exception 'not allowed';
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
  insert into household.home_messages (home_id, id, thread_id, sp_id, author_role, author_user_id, body)
  values (v_home, p_id, p_thread_id, p_sp_id, v_role, v_uid, v_body)
  on conflict (home_id, id) do nothing;
  get diagnostics v_added = row_count;
  if v_added > 0 then
    update household.stats
    set payload_bytes = payload_bytes + pg_catalog.octet_length(v_body)
    where id;
  end if;
end;
$$;

comment on function public.post_home_message(text, text, text, text, text, text, uuid) is
  'Posts as the caller membership role. p_role is ignored so a provider cannot write as the customer.';

revoke all on function public.post_home_message(text, text, text, text, text, text, uuid) from public;
grant execute on function public.post_home_message(text, text, text, text, text, text, uuid) to authenticated;

drop function if exists public.list_home_messages(text);

create or replace function public.list_home_messages(p_key text default null, p_home_id uuid default null)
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
  if v_role is null then
    raise exception 'not a member';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', m.id,
      'threadId', m.thread_id,
      'spId', m.sp_id,
      'from', m.author_role,
      'body', m.body,
      'createdAt', m.created_at
    ) order by m.created_at)
    from household.home_messages m
    where m.home_id = v_home
      and (v_role = 'customer' or m.sp_id = v_sp)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_home_messages(text, uuid) from public;
grant execute on function public.list_home_messages(text, uuid) to authenticated;

revoke all on function public.home_create(text, text, text) from public;
revoke all on function public.home_pull(text) from public;
revoke all on function public.home_push(text, jsonb, jsonb) from public;
revoke all on function public.home_delete(text) from public;
revoke all on function public.my_homes() from public;
revoke all on function public.confirmation_create(text, text, text, text, jsonb) from public;
revoke all on function public.confirmation_status(text, text) from public;

grant execute on function public.home_create(text, text, text) to anon, authenticated;
grant execute on function public.home_pull(text) to anon, authenticated;
grant execute on function public.home_push(text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.home_delete(text) to anon, authenticated;
grant execute on function public.my_homes() to authenticated;
grant execute on function public.confirmation_create(text, text, text, text, jsonb) to anon, authenticated;
grant execute on function public.confirmation_status(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
