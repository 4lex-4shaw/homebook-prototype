-- Option A access-note sync, helper magic-invite provider membership, and full co-owner parity.
-- 1. home_push and provider_pull keep apartment_access / wifi / door-code note bodies intact
--    so owners, co-owners, authorized helpers, and vendor passes read the same synced notes.
-- 2. open_magic_invite exposes home_id / sp_id and accept_magic_invite creates a provider
--    membership for signed-in helpers so they open the real home instead of demo mode.
-- 3. Co-owners have full parity with owners across messaging, Realtime, provider invites/removal,
--    co-owner management, join requests, transfers, and home deletion.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261222160000_member_push_blank_phone.sql.

-- 1. Option A: keep apartment_access / wifi / door-code notes intact on home_push and provider_pull.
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
    v_new := pg_catalog.octet_length(v_payload::text);
    if v_existing_at is not null and v_existing_at >= v_updated then
      v_skipped := v_skipped + 1;
      continue;
    end if;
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

revoke all on function public.home_push(text, jsonb, jsonb) from public;
grant execute on function public.home_push(text, jsonb, jsonb) to anon, authenticated;

comment on function public.home_push(text, jsonb, jsonb) is
  'Option A: upserts household records including apartment_access and wifi notes without scrubbing note bodies.';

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
    'payload', case
      when r.kind = 'provider' then r.payload - 'notes' - 'rate' - 'venmo' - 'zelle' - 'bio'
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
      or (r.kind = 'visit' and r.payload->>'spId' = v_sp)
      or (r.kind = 'appointment' and r.payload->>'providerId' = v_sp)
      or (
        r.kind = 'note'
        and household.note_visible_to_provider(r.payload, v_sp, v_kind)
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

-- 2. Helper magic invite returns sp_id / home_id and creates provider membership when signed in.
create or replace function public.open_magic_invite(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row household.magic_invites;
  v_home household.homes;
  v_status text;
begin
  if p_token is null or length(trim(p_token)) < 8 then
    return jsonb_build_object('status', 'expired');
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token);
  if not found or v_row.revoked_at is not null or v_row.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  v_status := case when v_row.accepted_at is not null then 'accepted' else 'open' end;
  select * into v_home from household.homes where id = v_row.home_id;
  return jsonb_build_object(
    'status', v_status,
    'home_id', v_row.home_id,
    'sp_id', v_row.sp_id,
    'helper_name', v_row.helper_name,
    'role_label', v_row.role_label,
    'language', v_row.language,
    'home_name', coalesce(v_home.name, 'Home'),
    'address', coalesce(v_home.address, ''),
    'contact', v_row.contact,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at,
    'accepted_at', v_row.accepted_at
  );
end;
$$;

revoke all on function public.open_magic_invite(text) from public;
grant execute on function public.open_magic_invite(text) to anon, authenticated;

create or replace function public.accept_magic_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
begin
  if p_token is null or length(trim(p_token)) < 8 then
    raise exception 'invite ended';
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
    and revoked_at is null
    and expires_at > now();
  if not found then
    raise exception 'invite ended';
  end if;
  if v_row.role_label = 'co_owner' then
    raise exception 'sign in first';
  end if;
  update household.magic_invites
  set accepted_at = coalesce(accepted_at, now()),
      accepted_by = coalesce(accepted_by, v_uid)
  where id = v_row.id;
  if v_uid is not null then
    insert into household.memberships (home_id, user_id, role, is_owner, sp_id)
    values (v_row.home_id, v_uid, 'provider', false, v_row.sp_id)
    on conflict (home_id, user_id) do update
      set sp_id = coalesce(excluded.sp_id, household.memberships.sp_id)
      where household.memberships.role = 'provider';
  end if;
  return jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'home_id', v_row.home_id,
    'sp_id', v_row.sp_id
  );
end;
$$;

revoke all on function public.accept_magic_invite(text) from public;
grant execute on function public.accept_magic_invite(text) to anon, authenticated;

-- 3. Full co-owner parity across messaging, Realtime, provider management, co-owners, join requests, transfer, and delete.
create or replace function household.can_read_home_message(p_home uuid, p_sp text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.memberships m
    where m.home_id = p_home
      and m.user_id = (select auth.uid())
      and (
        m.role in ('customer', 'co_owner')
        or (
          m.role = 'provider'
          and m.sp_id is not null
          and m.sp_id = p_sp
        )
      )
  );
$$;

revoke all on function household.can_read_home_message(uuid, text) from public, anon;
grant execute on function household.can_read_home_message(uuid, text) to authenticated;

create or replace function public.list_home_messages(p_key text default null, p_home_id uuid default null)
returns jsonb
language plpgsql
stable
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
      and (v_role in ('customer', 'co_owner') or m.sp_id = v_sp)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_home_messages(text, uuid) from public, anon;
grant execute on function public.list_home_messages(text, uuid) to authenticated;

create or replace function public.thread_gate(p_home_id uuid, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_sp text;
  v_email text;
  v_sent timestamptz;
  v_error text;
  v_member boolean := false;
begin
  if v_uid is null then
    return pg_catalog.jsonb_build_object(
      'code', 'sign_in',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
    );
  end if;
  perform household.hit_limit('gate:' || v_uid::text, 600, interval '1 hour');
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;
  if v_role = 'provider' then
    if v_sp is not null and v_sp = p_sp_id then
      return pg_catalog.jsonb_build_object(
        'code', 'ok',
        'email', '',
        'email_error', '',
        'email_sent', true,
        'member', true
      );
    end if;
    return pg_catalog.jsonb_build_object(
      'code', 'not_allowed',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
    );
  end if;
  if v_role is null or v_role not in ('customer', 'co_owner') then
    return pg_catalog.jsonb_build_object(
      'code', 'not_allowed',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
    );
  end if;
  select lower(btrim(coalesce(r.payload->>'email', ''))) into v_email
  from household.records r
  where r.home_id = p_home_id
    and r.kind = 'provider'
    and r.record_id = p_sp_id
    and r.deleted_at is null;
  if v_email is null then
    return pg_catalog.jsonb_build_object(
      'code', 'failed',
      'email', '',
      'email_error', 'That provider is not on the server yet.',
      'email_sent', false,
      'member', false
    );
  end if;
  v_member := exists (
    select 1
    from household.memberships m
    where m.home_id = p_home_id and m.role = 'provider' and m.sp_id = p_sp_id
  );
  select i.email_sent_at, coalesce(i.email_error, '')
  into v_sent, v_error
  from household.invites i
  where i.home_id = p_home_id
    and (i.sp_id = p_sp_id or (v_email <> '' and i.email = v_email))
  order by i.email_sent_at desc nulls last
  limit 1;
  if v_email = '' and not v_member then
    return pg_catalog.jsonb_build_object(
      'code', 'no_email',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
    );
  end if;
  if v_member or v_sent is not null then
    return pg_catalog.jsonb_build_object(
      'code', 'ok',
      'email', v_email,
      'email_error', '',
      'email_sent', v_sent is not null,
      'member', v_member
    );
  end if;
  return pg_catalog.jsonb_build_object(
    'code', 'invite',
    'email', v_email,
    'email_error', coalesce(v_error, ''),
    'email_sent', false,
    'member', false
  );
end;
$$;

revoke all on function public.thread_gate(uuid, text) from public, anon;
grant execute on function public.thread_gate(uuid, text) to authenticated;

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
  v_author_role text;
  v_sp text;
  v_body text;
  v_email text;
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
  v_author_role := case when v_role = 'co_owner' then 'customer' else v_role end;
  if v_role in ('customer', 'co_owner') and not exists (
    select 1
    from household.memberships m
    where m.home_id = v_home and m.role = 'provider' and m.sp_id = p_sp_id
  ) then
    select lower(btrim(coalesce(r.payload->>'email', ''))) into v_email
    from household.records r
    where r.home_id = v_home
      and r.kind = 'provider'
      and r.record_id = p_sp_id
      and r.deleted_at is null;
    if v_email is null then
      raise exception 'provider not found';
    end if;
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
  values (v_home, p_id, p_thread_id, p_sp_id, v_author_role, v_uid, v_body)
  on conflict (home_id, id) do nothing;
  get diagnostics v_added = row_count;
  if v_added > 0 then
    update household.stats
    set payload_bytes = payload_bytes + pg_catalog.octet_length(v_body)
    where id;
  end if;
end;
$$;

revoke all on function public.post_home_message(text, text, text, text, text, text, uuid) from public, anon;
grant execute on function public.post_home_message(text, text, text, text, text, text, uuid) to authenticated;

create or replace function public.prepare_provider_invite(p_home_id uuid, p_email text, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_record text;
  v_sent timestamptz;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('invite:' || v_uid::text, 30, interval '1 hour');
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 200 then
    raise exception 'invalid email';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    if exists (
      select 1 from household.memberships
      where home_id = p_home_id and role in ('customer', 'co_owner')
    ) then
      raise exception 'not allowed';
    end if;
    raise exception 'claim this home';
  end if;
  select lower(btrim(coalesce(r.payload->>'email', ''))) into v_record
  from household.records r
  where r.home_id = p_home_id
    and r.kind = 'provider'
    and r.record_id = p_sp_id
    and r.deleted_at is null;
  if v_record is null then
    raise exception 'provider not found';
  end if;
  if v_record = '' then
    raise exception 'provider has no email';
  end if;
  if v_record <> v_email then
    raise exception 'email does not match this provider';
  end if;
  if exists (
    select 1
    from household.memberships m
    where m.home_id = p_home_id and m.role = 'provider' and m.sp_id = p_sp_id
  ) or exists (
    select 1
    from household.memberships m
    join auth.users u on u.id = m.user_id
    where m.home_id = p_home_id and lower(u.email) = v_email
  ) then
    return pg_catalog.jsonb_build_object('status', 'already_member', 'email_sent', false);
  end if;
  insert into household.invites (home_id, email, sp_id)
  values (p_home_id, v_email, p_sp_id)
  on conflict (home_id, email) do update
    set sp_id = excluded.sp_id;
  select email_sent_at into v_sent
  from household.invites
  where home_id = p_home_id and email = v_email;
  if v_sent is not null then
    return pg_catalog.jsonb_build_object('status', 'already_invited', 'email_sent', true);
  end if;
  return pg_catalog.jsonb_build_object('status', 'invited', 'email_sent', false);
end;
$$;

revoke all on function public.prepare_provider_invite(uuid, text, text) from public, anon;
grant execute on function public.prepare_provider_invite(uuid, text, text) to authenticated;

create or replace function public.remove_provider_by_home(p_home_id uuid, p_sp_id text)
returns void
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
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  perform household.hit_limit('remove:' || v_uid::text, 30, interval '1 hour');
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  delete from household.memberships
  where home_id = p_home_id and role = 'provider' and sp_id = p_sp_id;
  delete from household.invites i
  using household.records r
  where i.home_id = p_home_id
    and r.home_id = p_home_id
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
  where home_id = p_home_id and sp_id = p_sp_id;
  update household.magic_invites
  set revoked_at = now()
  where home_id = p_home_id and sp_id = p_sp_id and revoked_at is null;
end;
$$;

revoke all on function public.remove_provider_by_home(uuid, text) from public, anon;
grant execute on function public.remove_provider_by_home(uuid, text) to authenticated;

create or replace function public.home_delete_by_id(p_home_id uuid)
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
  perform household.hit_limit('delete:' || v_uid::text, 30, interval '1 hour');
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  delete from household.homes where id = p_home_id;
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

revoke all on function public.home_delete_by_id(uuid) from public, anon;
grant execute on function public.home_delete_by_id(uuid) to authenticated;

create or replace function public.invite_co_owner(
  p_home_id uuid,
  p_email text,
  p_name text default 'Co-owner'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_contact text := trim(p_email);
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if v_contact = '' then
    raise exception 'contact required';
  end if;
  if position('@' in v_contact) > 0 then
    v_contact := lower(v_contact);
  end if;
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into household.magic_invites (
    home_id, token_hash, helper_name, role_label, language, contact, created_by, expires_at
  ) values (
    p_home_id,
    household.token_hash(v_token),
    left(coalesce(nullif(trim(p_name), ''), 'Co-owner'), 120),
    'co_owner',
    'en',
    left(v_contact, 160),
    v_uid,
    now() + interval '14 days'
  );
  return jsonb_build_object('ok', true, 'token', v_token);
end;
$$;

revoke all on function public.invite_co_owner(uuid, text, text) from public, anon;
grant execute on function public.invite_co_owner(uuid, text, text) to authenticated;

create or replace function public.list_co_owner_invites(p_home_id uuid)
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
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', i.id,
      'name', i.helper_name,
      'contact', i.contact,
      'created_at', i.created_at,
      'expires_at', i.expires_at
    ) order by i.created_at desc)
    from household.magic_invites i
    where i.home_id = p_home_id
      and i.role_label = 'co_owner'
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now()
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_co_owner_invites(uuid) from public, anon;
grant execute on function public.list_co_owner_invites(uuid) to authenticated;

create or replace function public.revoke_co_owner_invite(p_invite_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_invite_id is null then
    raise exception 'not allowed';
  end if;
  select * into v_row
  from household.magic_invites
  where id = p_invite_id;
  if not found or v_row.role_label is distinct from 'co_owner' then
    raise exception 'not allowed';
  end if;
  if not household.caller_is_home_admin(v_row.home_id) then
    raise exception 'not allowed';
  end if;
  update household.magic_invites
  set revoked_at = now()
  where id = p_invite_id
    and revoked_at is null
    and accepted_at is null;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.revoke_co_owner_invite(uuid) from public, anon;
grant execute on function public.revoke_co_owner_invite(uuid) to authenticated;

create or replace function public.remove_co_owner(p_home_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_removed int;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or p_user_id is null or p_user_id = v_uid or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  delete from household.memberships
  where home_id = p_home_id
    and user_id = p_user_id
    and role = 'co_owner'
    and is_owner = false;
  get diagnostics v_removed = row_count;
  if v_removed = 0 then
    raise exception 'not allowed';
  end if;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.remove_co_owner(uuid, uuid) from public, anon;
grant execute on function public.remove_co_owner(uuid, uuid) to authenticated;

create or replace function public.list_join_requests(p_home_id uuid)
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
  perform household.hit_limit('list-joins:' || v_uid::text, 120, interval '1 hour');
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', r.id,
      'status', r.status,
      'note', r.note,
      'created_at', r.created_at,
      'email', u.email
    ) order by r.created_at desc)
    from household.home_join_requests r
    join auth.users u on u.id = r.requester_id
    where r.home_id = p_home_id
      and r.status = 'pending'
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_join_requests(uuid) from public, anon;
grant execute on function public.list_join_requests(uuid) to authenticated;

create or replace function public.approve_join_request(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.home_join_requests;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('decide-join:' || v_uid::text, 30, interval '1 hour');
  select * into v_row from household.home_join_requests where id = p_id and status = 'pending';
  if not found then
    raise exception 'request not found';
  end if;
  if not household.caller_is_home_admin(v_row.home_id) then
    raise exception 'not allowed';
  end if;
  insert into household.memberships (home_id, user_id, role, is_owner)
  values (v_row.home_id, v_row.requester_id, 'customer', false)
  on conflict (home_id, user_id) do update
    set role = 'customer', sp_id = null, is_owner = false
    where household.memberships.role = 'provider';
  update household.home_join_requests
  set status = 'approved', decided_at = pg_catalog.now(), decided_by = v_uid
  where id = p_id;
end;
$$;

revoke all on function public.approve_join_request(uuid) from public, anon;
grant execute on function public.approve_join_request(uuid) to authenticated;

create or replace function public.deny_join_request(p_id uuid)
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
  perform household.hit_limit('decide-join:' || v_uid::text, 30, interval '1 hour');
  select home_id into v_home
  from household.home_join_requests
  where id = p_id and status = 'pending';
  if v_home is null then
    raise exception 'request not found';
  end if;
  if not household.caller_is_home_admin(v_home) then
    raise exception 'not allowed';
  end if;
  update household.home_join_requests
  set status = 'denied', decided_at = pg_catalog.now(), decided_by = v_uid
  where id = p_id;
end;
$$;

revoke all on function public.deny_join_request(uuid) from public, anon;
grant execute on function public.deny_join_request(uuid) to authenticated;

create or replace function public.list_home_members(p_home_id uuid)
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
  perform household.hit_limit('members:' || v_uid::text, 120, interval '1 hour');
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'user_id', m.user_id,
      'email', u.email,
      'is_owner', m.is_owner,
      'created_at', m.created_at
    ) order by m.is_owner desc, m.created_at)
    from household.memberships m
    join auth.users u on u.id = m.user_id
    where m.home_id = p_home_id and m.role in ('customer', 'co_owner')
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_home_members(uuid) from public, anon;
grant execute on function public.list_home_members(uuid) to authenticated;

create or replace function public.remove_home_member(p_home_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_removed int;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('remove-member:' || v_uid::text, 30, interval '1 hour');
  if p_home_id is null or p_user_id is null or p_user_id = v_uid or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  delete from household.memberships
  where home_id = p_home_id
    and user_id = p_user_id
    and role in ('customer', 'co_owner')
    and is_owner = false;
  get diagnostics v_removed = row_count;
  if v_removed = 0 then
    raise exception 'not allowed';
  end if;
  update household.home_transfers
  set status = 'cancelled', decided_at = pg_catalog.now()
  where home_id = p_home_id and from_user = p_user_id and status = 'pending';
end;
$$;

revoke all on function public.remove_home_member(uuid, uuid) from public, anon;
grant execute on function public.remove_home_member(uuid, uuid) to authenticated;

create or replace function public.request_home_transfer(p_home_id uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_self text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_new uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('transfer:' || v_uid::text, 10, interval '1 hour');
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if not household.transfer_email_ok(v_email) then
    raise exception 'invalid email' using errcode = '22023';
  end if;
  if v_email = v_self then
    raise exception 'already_owner' using errcode = '22023';
  end if;
  select id into v_new from auth.users where lower(email) = v_email;
  if v_new is not null and exists (
    select 1 from household.memberships
    where home_id = p_home_id and user_id = v_new and role = 'provider'
  ) then
    raise exception 'recipient_is_provider';
  end if;
  if v_new is not null and exists (
    select 1 from household.memberships
    where home_id = p_home_id and user_id = v_new and role = 'customer' and is_owner = true
  ) then
    raise exception 'not allowed';
  end if;
  update household.home_transfers
  set status = 'cancelled', decided_at = pg_catalog.now()
  where home_id = p_home_id and status = 'pending';
  insert into household.home_transfers (home_id, from_user, to_email, to_user, status)
  values (p_home_id, v_uid, v_email, v_new, 'pending');
  return pg_catalog.jsonb_build_object('status', 'pending');
end;
$$;

revoke all on function public.request_home_transfer(uuid, text) from public, anon;
grant execute on function public.request_home_transfer(uuid, text) to authenticated;

create or replace function public.my_outgoing_transfers(p_home_id uuid)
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
  perform household.hit_limit('transfer-out:' || v_uid::text, 120, interval '1 hour');
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', t.id,
      'home_id', t.home_id,
      'email', t.to_email,
      'created_at', t.created_at
    ) order by t.created_at desc)
    from household.home_transfers t
    where t.home_id = p_home_id and t.status = 'pending'
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.my_outgoing_transfers(uuid) from public, anon;
grant execute on function public.my_outgoing_transfers(uuid) to authenticated;

create or replace function public.cancel_home_transfer(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_updated int;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('transfer-cancel:' || v_uid::text, 20, interval '1 hour');
  update household.home_transfers t
  set status = 'cancelled', decided_at = pg_catalog.now()
  where t.id = p_id
    and t.status = 'pending'
    and household.caller_is_home_admin(t.home_id);
  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'request not found';
  end if;
end;
$$;

revoke all on function public.cancel_home_transfer(uuid) from public, anon;
grant execute on function public.cancel_home_transfer(uuid) to authenticated;

notify pgrst, 'reload schema';
