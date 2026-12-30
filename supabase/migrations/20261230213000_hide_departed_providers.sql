-- Hide providers who left or were removed from a home.
-- Records stay so visit, task, note, and message history can still show the name.
-- Live project ffhmsxgqzmljpyyidfrz is the source of every redefined function body.
-- Rebuilt from live pg_get_functiondef after 20261230211855 owner_coowner_provider_invites.
-- This file is not applied to live from this change.

create or replace function household.provider_on_live_directory(p_home_id uuid, p_sp_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select household.provider_access_status(p_home_id, p_sp_id) in ('active', 'invited');
$$;

revoke all on function household.provider_on_live_directory(uuid, text) from public, anon, authenticated;

comment on function household.provider_on_live_directory(uuid, text) is
  'True when a provider is Active or Invited on this home and belongs on owner directory lists.';

create or replace function household.provider_directory_payload(p_home_id uuid, p_sp_id text, p_payload jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
begin
  if household.provider_on_live_directory(p_home_id, p_sp_id) then
    return v_payload - 'directoryHidden';
  end if;
  return (v_payload - 'directoryHidden') || jsonb_build_object(
    'directoryHidden', true,
    'active', false
  );
end;
$$;

revoke all on function household.provider_directory_payload(uuid, text, jsonb) from public, anon, authenticated;

comment on function household.provider_directory_payload(uuid, text, jsonb) is
  'Owner pull overlay: departed providers stay in the snapshot for history names and are marked hidden from live lists.';

create or replace function household.preserve_departed_provider_payload(p_home_id uuid, p_sp_id text, p_payload jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb) - 'directoryHidden';
  v_existing jsonb;
begin
  if p_home_id is null or p_sp_id is null then
    return v_payload;
  end if;
  select payload into v_existing
  from household.records
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;
  if v_existing is null then
    return v_payload - 'readdedAt';
  end if;
  -- readdedAt is server-owned. A client value is never stored.
  v_payload := v_payload - 'readdedAt';
  if coalesce(v_existing->>'readdedAt', '') <> '' then
    v_payload := v_payload || jsonb_build_object('readdedAt', v_existing->>'readdedAt');
  end if;
  if household.provider_on_live_directory(p_home_id, p_sp_id) then
    return v_payload;
  end if;
  if coalesce(v_existing->>'removedAt', '') <> '' then
    v_payload := v_payload || jsonb_build_object('removedAt', v_existing->>'removedAt');
  end if;
  if coalesce(v_existing->>'leftAt', '') <> '' then
    v_payload := v_payload || jsonb_build_object('leftAt', v_existing->>'leftAt');
  end if;
  v_payload := v_payload || jsonb_build_object('active', false);
  return v_payload;
end;
$$;

revoke all on function household.preserve_departed_provider_payload(uuid, text, jsonb) from public, anon, authenticated;

create or replace function household.provider_removal_predates_readd(p_home_id uuid, p_sp_id text, p_payload jsonb)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_existing jsonb;
  v_readded timestamptz;
  v_removal timestamptz;
  v_raw text;
begin
  select payload into v_existing
  from household.records
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;
  if v_existing is null or coalesce(v_existing->>'readdedAt', '') = '' then
    return false;
  end if;
  if coalesce(p_payload->>'removedAt', '') = ''
     and coalesce(p_payload->>'leftAt', '') = ''
     and lower(coalesce(p_payload->>'active', 'true')) <> 'false' then
    return false;
  end if;
  begin
    v_readded := (v_existing->>'readdedAt')::timestamptz;
  exception when others then
    return false;
  end;
  v_raw := coalesce(nullif(p_payload->>'removedAt', ''), nullif(p_payload->>'leftAt', ''), '');
  if v_raw = '' then
    return true;
  end if;
  begin
    v_removal := v_raw::timestamptz;
  exception when others then
    return true;
  end;
  return v_removal <= v_readded;
end;
$$;

revoke all on function household.provider_removal_predates_readd(uuid, text, jsonb) from public, anon, authenticated;

comment on function household.provider_removal_predates_readd(uuid, text, jsonb) is
  'True when a pushed removal is older than the latest re-add, so a stale device cannot undo that re-add.';

comment on function household.preserve_departed_provider_payload(uuid, text, jsonb) is
  'A stale owner save cannot revive a provider who left or was removed. Re-add goes through readd_home_provider.';

-- Live home_pull from pg_get_functiondef, with the directory overlay on provider payloads.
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
    'payload', case
      when r.kind = 'provider' then household.provider_directory_payload(v_home.id, r.record_id, r.payload)
      else r.payload
    end,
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
$function$;


-- Live member_pull from pg_get_functiondef, with the same directory overlay.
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
    'payload', case
      when r.kind = 'provider' then household.provider_directory_payload(v_home.id, r.record_id, r.payload)
      else r.payload
    end,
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
$function$;


-- Live home_push from pg_get_functiondef. Departure markers stay until readd_home_provider.
CREATE OR REPLACE FUNCTION public.home_push(p_key text, p_records jsonb, p_profile jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_refused jsonb := '[]'::jsonb;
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
    begin
      perform household.assert_new_booking_allowed(v_home.id, v_kind, v_id, v_payload, v_deleted);
    exception
      when others then
        if sqlerrm is distinct from 'provider does not have access' then
          raise;
        end if;
        v_refused := v_refused || pg_catalog.to_jsonb(v_id);
        continue;
    end;
    if v_kind = 'provider' and v_deleted is null then
      if household.provider_removal_predates_readd(v_home.id, v_id, v_payload) then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      v_payload := household.preserve_departed_provider_payload(v_home.id, v_id, v_payload);
      v_new := pg_catalog.octet_length(v_payload::text);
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

  return pg_catalog.jsonb_build_object('ok', true, 'accepted', v_accepted, 'skipped', v_skipped, 'refused', v_refused);
end;
$function$;


-- Live member_push from pg_get_functiondef. Same departure preserve as home_push.
CREATE OR REPLACE FUNCTION public.member_push(p_home_id uuid, p_records jsonb, p_profile jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_refused jsonb := '[]'::jsonb;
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
      begin
        perform household.assert_new_booking_allowed(p_home_id, v_kind, v_id, v_payload, v_deleted);
      exception
        when others then
          if sqlerrm is distinct from 'provider does not have access' then
            raise;
          end if;
          v_refused := v_refused || pg_catalog.to_jsonb(v_id);
          continue;
      end;
      if v_kind = 'provider' and v_deleted is null then
        if household.provider_removal_predates_readd(p_home_id, v_id, v_payload) then
          continue;
        end if;
        v_payload := household.preserve_departed_provider_payload(p_home_id, v_id, v_payload);
      end if;
      insert into household.records (home_id, kind, record_id, payload, updated_at, deleted_at)
      values (p_home_id, v_kind, v_id, v_payload, v_updated, v_deleted)
      on conflict (home_id, kind, record_id) do update
        set payload = excluded.payload,
            updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at;
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'refused', v_refused);
end;
$function$;


-- Live link_provider_account from pg_get_functiondef.
-- Attach the existing account, but do not restore membership while the provider is only Invited.
CREATE OR REPLACE FUNCTION public.link_provider_account(p_home_id uuid, p_sp_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_payload jsonb;
  v_account household.provider_accounts;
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
  perform household.hit_limit('provider-link:' || v_uid::text, 60, interval '1 hour');
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  select payload into v_payload
  from household.records
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;
  if v_payload is null then
    raise exception 'provider not found';
  end if;
  if household.provider_lacks_home_access(p_home_id, p_sp_id)
     or household.provider_access_status(p_home_id, p_sp_id) = 'left' then
    return jsonb_build_object('ok', true, 'linked', false);
  end if;
  v_account := household.provider_account_by_keys(v_payload->>'phone', v_payload->>'email');
  if v_account.user_id is null then
    return jsonb_build_object('ok', true, 'linked', false);
  end if;
  if household.provider_access_status(p_home_id, p_sp_id) is distinct from 'invited' then
    perform household.remember_provider_role(p_home_id, v_account.user_id, p_sp_id);
  end if;
  update household.records
  set payload = v_payload
        || household.provider_share_profile(v_account.profile)
        || jsonb_build_object(
          'accountUserId', v_account.user_id::text,
          'notes', coalesce(v_payload->>'notes', ''),
          'rate', v_payload->'rate',
          'updatedAt', now()
        ),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id;
  return jsonb_build_object(
    'ok', true,
    'linked', true,
    'share_code', v_account.share_code,
    'profile', household.provider_share_profile(v_account.profile)
  );
end;
$function$;


-- Live post_home_message from pg_get_functiondef. Departed providers cannot receive a new message.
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
  perform 1 from household.stats where id for update;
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
  if household.provider_access_status(v_home, p_sp_id) in ('left', 'no_access') then
    raise exception 'provider does not have access';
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


create or replace function public.readd_home_provider(p_home_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_email text := lower(btrim(coalesce(v_payload->>'email', '')));
  v_phone text := household.normalize_phone_digits(v_payload->>'phone');
  v_sp text;
  v_existing jsonb;
  v_account household.provider_accounts;
  v_token text;
  v_invite_id uuid;
  v_name text;
  v_contact text;
  v_delivery text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if jsonb_typeof(v_payload) <> 'object' then
    raise exception 'record payload must be an object';
  end if;
  perform household.hit_limit('readd-provider:' || v_uid::text, 30, interval '1 hour');
  perform household.lock_home_for_event_decision(p_home_id);

  if v_email <> '' then
    select r.record_id, r.payload into v_sp, v_existing
    from household.records r
    where r.home_id = p_home_id
      and r.kind = 'provider'
      and r.deleted_at is null
      and lower(btrim(coalesce(r.payload->>'email', ''))) = v_email
    order by case when household.provider_on_live_directory(p_home_id, r.record_id) then 1 else 0 end, r.updated_at desc
    limit 1;
  end if;
  if v_sp is null and v_phone <> '' then
    select r.record_id, r.payload into v_sp, v_existing
    from household.records r
    where r.home_id = p_home_id
      and r.kind = 'provider'
      and r.deleted_at is null
      and household.normalize_phone_digits(r.payload->>'phone') = v_phone
    order by case when household.provider_on_live_directory(p_home_id, r.record_id) then 1 else 0 end, r.updated_at desc
    limit 1;
  end if;
  if v_sp is null then
    v_sp := nullif(btrim(coalesce(v_payload->>'id', '')), '');
  end if;
  if v_sp is null or v_sp !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;

  if v_existing is null then
    select payload into v_existing
    from household.records
    where home_id = p_home_id
      and kind = 'provider'
      and record_id = v_sp
      and deleted_at is null;
  end if;

  if household.provider_access_status(p_home_id, v_sp) = 'active' then
    return jsonb_build_object('ok', true, 'sp_id', v_sp, 'status', 'active', 'reused', v_existing is not null);
  end if;

  perform household.clear_provider_departure(p_home_id, v_sp);

  select payload into v_existing
  from household.records
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = v_sp
    and deleted_at is null;

  v_account := household.provider_account_by_keys(coalesce(v_payload->>'phone', v_existing->>'phone'), coalesce(v_payload->>'email', v_existing->>'email'));
  v_payload := (coalesce(v_existing, '{}'::jsonb) - 'directoryHidden' - 'removedAt' - 'leftAt')
    || (v_payload - 'directoryHidden' - 'removedAt' - 'leftAt')
    || jsonb_build_object(
      'id', v_sp,
      'active', true,
      'readdedAt', now(),
      'updatedAt', now()
    );
  if v_account.user_id is not null then
    v_payload := v_payload
      || household.provider_share_profile(v_account.profile)
      || jsonb_build_object(
        'accountUserId', v_account.user_id::text,
        'notes', coalesce(v_payload->>'notes', v_existing->>'notes', ''),
        'rate', coalesce(v_payload->'rate', v_existing->'rate')
      );
  end if;

  insert into household.records (home_id, kind, record_id, payload, updated_at, deleted_at)
  values (p_home_id, 'provider', v_sp, v_payload, now(), null)
  on conflict (home_id, kind, record_id) do update
    set payload = excluded.payload,
        updated_at = excluded.updated_at,
        deleted_at = null;

  v_email := lower(btrim(coalesce(v_payload->>'email', '')));
  v_phone := household.normalize_phone_digits(v_payload->>'phone');
  v_name := left(btrim(coalesce(v_payload->>'name', 'Provider')), 120);

  if v_email <> '' then
    insert into household.invites (home_id, email, sp_id)
    values (p_home_id, v_email, v_sp)
    on conflict (home_id, email) do update
      set sp_id = excluded.sp_id,
          created_at = now(),
          email_sent_at = null,
          email_error = null;
  elsif v_phone <> '' then
    v_contact := nullif(left(btrim(coalesce(v_payload->>'phone', '')), 160), '');
    if v_contact is null then
      raise exception 'provider has no email';
    end if;
    v_delivery := case
      when lower(btrim(coalesce(v_payload->>'delivery', ''))) = 'sms' then 'sms'
      else 'whatsapp'
    end;
    update household.magic_invites
    set revoked_at = now()
    where home_id = p_home_id
      and accepted_at is null
      and revoked_at is null
      and role_label is distinct from 'co_owner'
      and invite_kind = 'provider'
      and (
        (contact is not null and household.normalize_phone_digits(contact) = v_phone)
        or sp_id = v_sp
      );
    v_token := encode(extensions.gen_random_bytes(18), 'hex');
    insert into household.magic_invites (
      home_id, token_hash, helper_name, role_label, language, contact, sp_id, created_by, expires_at,
      invite_kind, invitee_phone, delivery
    ) values (
      p_home_id,
      household.token_hash(v_token),
      v_name,
      left(btrim(coalesce(v_payload->>'trade', v_payload->>'kind', 'provider')), 40),
      left(coalesce(nullif(btrim(coalesce(v_payload->>'language', '')), ''), 'en'), 8),
      v_contact,
      v_sp,
      v_uid,
      now() + interval '14 days',
      'provider',
      v_phone,
      v_delivery
    )
    returning id into v_invite_id;
  else
    raise exception 'provider has no email';
  end if;

  if household.provider_access_status(p_home_id, v_sp) is distinct from 'invited' then
    raise exception 'provider invite failed';
  end if;

  return jsonb_build_object(
    'ok', true,
    'sp_id', v_sp,
    'status', 'invited',
    'reused', v_existing is not null,
    'token', v_token,
    'invite_id', v_invite_id
  );
end;
$$;

revoke all on function public.readd_home_provider(uuid, jsonb) from public, anon;
grant execute on function public.readd_home_provider(uuid, jsonb) to authenticated;

comment on function public.readd_home_provider(uuid, jsonb) is
  'Owner or co-owner re-add: reuse the departed provider row for this email or phone, clear the departure, link the existing account, and leave them Invited until they accept.';

-- Live clear_provider_departure. Every restore path, including magic-invite accept, stamps readdedAt here.
CREATE OR REPLACE FUNCTION household.clear_provider_departure(p_home_id uuid, p_sp_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_home_id is null or p_sp_id is null or p_sp_id = '' then
    return;
  end if;

  delete from household.provider_access_revocations
  where home_id = p_home_id
    and sp_id = p_sp_id;

  update household.records
  set payload = (payload - 'leftAt' - 'removedAt') || jsonb_build_object(
        'active', true,
        'readdedAt', now(),
        'updatedAt', now()
      ),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;
end;
$function$;


-- Live relink_provider_account from pg_get_functiondef. clear_provider_departure stamps readdedAt.
CREATE OR REPLACE FUNCTION public.relink_provider_account(p_home_id uuid, p_sp_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_payload jsonb;
  v_account household.provider_accounts;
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
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  perform household.clear_provider_departure(p_home_id, p_sp_id);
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
  if v_account.user_id is null then
    raise exception 'provider account not found';
  end if;
  -- After the clear, the unmarked-leaver rule would still read Left until
  -- membership exists. Insert that membership here so a failed restore
  -- rolls the clear back with the rest of this transaction.
  if exists (
    select 1 from household.memberships m
    where m.home_id = p_home_id and m.user_id = v_account.user_id and m.role in ('customer', 'co_owner')
  ) then
    insert into household.provider_memberships (home_id, user_id, sp_id)
    values (p_home_id, v_account.user_id, p_sp_id)
    on conflict (home_id, user_id) do update
      set sp_id = excluded.sp_id;
  else
    insert into household.memberships (home_id, user_id, role, is_owner, sp_id)
    values (p_home_id, v_account.user_id, 'provider', false, p_sp_id)
    on conflict (home_id, user_id) do update
      set role = 'provider',
          is_owner = false,
          sp_id = excluded.sp_id;
  end if;
  if not household.provider_has_membership(p_home_id, p_sp_id) then
    raise exception 'provider join failed';
  end if;
  update household.records
  set payload = v_payload
        || household.provider_share_profile(v_account.profile)
        || jsonb_build_object(
          'accountUserId', v_account.user_id::text,
          'notes', coalesce(v_payload->>'notes', ''),
          'rate', v_payload->'rate',
          'updatedAt', now()
        ),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id;
  return jsonb_build_object(
    'ok', true,
    'linked', true,
    'share_code', v_account.share_code,
    'profile', household.provider_share_profile(v_account.profile)
  );
end;
$function$;


-- Live toggle_message_reaction from pg_get_functiondef. A departed provider's thread is read-only.
CREATE OR REPLACE FUNCTION public.toggle_message_reaction(p_home_id uuid, p_message_id text, p_thread_id text, p_emoji text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_sp text;
  v_actor text;
  v_thread_sp text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_emoji not in ('👍', '❤️', '✅') then
    raise exception 'invalid reaction';
  end if;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;
  if v_role is null then
    raise exception 'not a member';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  select sp_id into v_thread_sp
  from household.home_messages
  where home_id = p_home_id and id = p_message_id;
  if v_thread_sp is null then
    v_thread_sp := nullif(regexp_replace(coalesce(p_thread_id, ''), '^thread-', ''), '');
  end if;
  if v_thread_sp is not null and household.provider_access_status(p_home_id, v_thread_sp) in ('left', 'no_access') then
    raise exception 'provider does not have access';
  end if;
  v_actor := case when v_role = 'provider' then 'provider' when v_role = 'co_owner' then 'co_owner' else 'customer' end;
  if exists (
    select 1 from household.message_reactions
    where home_id = p_home_id
      and message_id = p_message_id
      and emoji = p_emoji
      and actor_role = v_actor
      and actor_sp_id = coalesce(v_sp, '')
  ) then
    delete from household.message_reactions
    where home_id = p_home_id
      and message_id = p_message_id
      and emoji = p_emoji
      and actor_role = v_actor
      and actor_sp_id = coalesce(v_sp, '');
  else
    insert into household.message_reactions (home_id, message_id, thread_id, emoji, actor_role, actor_sp_id)
    values (p_home_id, p_message_id, p_thread_id, p_emoji, v_actor, coalesce(v_sp, ''));
  end if;
  return jsonb_build_object('ok', true);
end;
$function$;


-- Live update_home_message_proposal from pg_get_functiondef. Same read-only rule as a new message.
CREATE OR REPLACE FUNCTION public.update_home_message_proposal(p_home_id uuid, p_id text, p_proposal jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_sp text;
  v_row household.home_messages;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid record id';
  end if;
  if p_proposal is null or jsonb_typeof(p_proposal) <> 'object' or octet_length(p_proposal::text) > 4000 then
    raise exception 'invalid message';
  end if;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;
  if v_role is null then
    raise exception 'not a member';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  select * into v_row from household.home_messages where home_id = p_home_id and id = p_id;
  if not found then
    raise exception 'invalid record id';
  end if;
  if v_role = 'provider' and (v_sp is null or v_sp <> v_row.sp_id) then
    raise exception 'not allowed';
  end if;
  if household.provider_access_status(p_home_id, v_row.sp_id) in ('left', 'no_access') then
    raise exception 'provider does not have access';
  end if;
  update household.home_messages
  set proposal = p_proposal
  where home_id = p_home_id and id = p_id;
end;
$function$;


-- Live update_home_message_media from pg_get_functiondef. Departed threads stay read-only.
CREATE OR REPLACE FUNCTION public.update_home_message_media(p_home_id uuid, p_message_id text, p_media jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_author uuid;
  v_sp text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or p_message_id is null or p_message_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid record id';
  end if;
  if p_media is null or jsonb_typeof(p_media) <> 'object' then
    raise exception 'invalid message';
  end if;
  select role into v_role
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;
  if v_role is null then
    raise exception 'not a member';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  select author_user_id, sp_id into v_author, v_sp
  from household.home_messages
  where home_id = p_home_id and id = p_message_id;
  if v_author is null then
    raise exception 'not allowed';
  end if;
  if v_author <> v_uid and v_role not in ('customer', 'co_owner') then
    raise exception 'not allowed';
  end if;
  if v_sp is not null and household.provider_access_status(p_home_id, v_sp) in ('left', 'no_access') then
    raise exception 'provider does not have access';
  end if;
  update household.home_messages
  set media = p_media
  where home_id = p_home_id and id = p_message_id;
  update household.message_media
  set media_path = coalesce(p_media->>'mediaPath', p_media->>'photoSrc', media_path),
      mime_type = coalesce(p_media->>'mimeType', mime_type),
      transcript = coalesce(p_media->>'transcript', transcript)
  where home_id = p_home_id and message_id = p_message_id;
  if not found then
    insert into household.message_media (home_id, message_id, kind, media_path, mime_type, transcript)
    values (
      p_home_id,
      p_message_id,
      case when coalesce(p_media->>'mimeType', '') like 'audio/%' then 'voice' else 'photo' end,
      coalesce(p_media->>'mediaPath', p_media->>'photoSrc', ''),
      coalesce(p_media->>'mimeType', 'audio/webm'),
      p_media->>'transcript'
    );
  end if;
end;
$function$;


-- Realtime so owner and co-owner devices hide a removal as soon as membership or the directory row changes.
alter table household.provider_access_revocations replica identity full;
grant select on table household.provider_access_revocations to authenticated;
alter table household.provider_access_revocations enable row level security;
drop policy if exists provider_access_revocations_admin_select on household.provider_access_revocations;
create policy provider_access_revocations_admin_select
  on household.provider_access_revocations
  for select
  to authenticated
  using (household.caller_is_home_admin(home_id));

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'household'
      and tablename = 'provider_access_revocations'
  ) then
    alter publication supabase_realtime add table household.provider_access_revocations;
  end if;
end;
$$;
