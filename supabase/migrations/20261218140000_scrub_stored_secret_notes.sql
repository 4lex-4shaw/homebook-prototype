-- Pre-fix secret notes stayed in household.records because home_push skipped a
-- scrub that reused the note's original updated_at. Scrub those rows in place
-- without moving updated_at, so a phone that already has the words does not
-- treat the backup as a newer edit. Later pushes may replace a same-timestamp
-- plain-text note with the device-only copy, and a deviceOnly body is cleared
-- even when storage is already full.


create or replace function household.spelled_digit_run(p_slice text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_word text;
  v_run integer := 0;
begin
  for v_word in
    select m[1]
    from pg_catalog.regexp_matches(pg_catalog.lower(coalesce(p_slice, '')), '[a-z]+', 'g') as m
  loop
    if v_word in ('zero', 'oh', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine') then
      v_run := v_run + 1;
      if v_run >= 4 then
        return true;
      end if;
    elsif v_word <> 'and' then
      v_run := 0;
    end if;
  end loop;
  return false;
end;
$$;

create or replace function household.secret_digit_run(p_slice text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_slice text := coalesce(p_slice, '');
  v_digits text;
  v_n integer := 1;
  v_year integer;
begin
  if v_slice ~ '\d{2,}(?:[-–]\d{2}){1,3}' then
    return true;
  end if;
  if v_slice ~ '(?:^|[^\d])\d(?:[ \t]+\d){3,7}(?!\d)' then
    return true;
  end if;
  loop
    v_digits := pg_catalog.regexp_substr(v_slice, '(?:^|[^\d])(\d{3,8})(?!\d)', 1, v_n, '', 1);
    exit when v_digits is null;
    if pg_catalog.char_length(v_digits) = 4 then
      v_year := v_digits::integer;
      if v_year >= 1900 and v_year <= 2099 then
        v_n := v_n + 1;
        continue;
      end if;
    end if;
    return true;
  end loop;
  return false;
end;
$$;

create or replace function household.mentions_door_secret(p_text text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text := coalesce(p_text, '');
  v_pattern text := '\y(?:codes?|pins?|alarms?|doors?|gates?|garages?|openers?|passwords?|locks?)\y';
  v_from integer := 1;
  v_pos integer;
  v_end integer;
  v_len integer;
  v_start integer;
  v_stop integer;
  v_slice text;
begin
  if v_text ~ '(?:^|[^\d])\d{3,8}\s*#' then
    return true;
  end if;
  if v_text ~* '\y(?:lockboxes?|lock\s*boxes?|buzzers?|keypads?|passcodes?|pass\s*codes?|combinations?|doorcodes?|door\s*codes?|gate\s*codes?|passwords?|pass\s*phrases?|wi-?fi|spare\s*keys?|hide-?a-?keys?|hidden\s*keys?)\y' then
    return true;
  end if;
  loop
    v_pos := pg_catalog.regexp_instr(v_text, v_pattern, v_from, 1, 0, 'i');
    exit when v_pos = 0;
    v_end := pg_catalog.regexp_instr(v_text, v_pattern, v_from, 1, 1, 'i');
    if v_end <= v_pos then
      v_from := v_pos + 1;
      continue;
    end if;
    v_len := v_end - v_pos;
    v_start := (v_pos - 1) - 48;
    if v_start < 0 then
      v_start := 0;
    end if;
    v_stop := (v_pos - 1) + v_len + 48;
    if v_stop > pg_catalog.char_length(v_text) then
      v_stop := pg_catalog.char_length(v_text);
    end if;
    v_slice := pg_catalog.substr(v_text, v_start + 1, v_stop - v_start);
    if household.secret_digit_run(v_slice) or household.spelled_digit_run(v_slice) then
      return true;
    end if;
    v_from := v_end;
  end loop;
  return false;
end;
$$;

create or replace function household.redacted_door_title(p_title text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_title text := coalesce(p_title, '');
begin
  v_title := pg_catalog.regexp_replace(v_title, '\d{3,8}\s*#', '', 'g');
  v_title := pg_catalog.regexp_replace(v_title, '\y\d{2,}(?:[-–]\d{2}){1,3}\y', '', 'g');
  v_title := pg_catalog.regexp_replace(v_title, '\y\d{3,8}\y', '', 'g');
  v_title := pg_catalog.btrim(pg_catalog.regexp_replace(v_title, '\s+', ' ', 'g'));
  if v_title in ('Door code', 'Private note') then
    return v_title;
  end if;
  if v_title = '' then
    return 'Door code';
  end if;
  if household.mentions_door_secret(v_title) then
    return 'Private note';
  end if;
  return v_title;
end;
$$;

create or replace function household.note_holds_device_secret(p_payload jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_captions text := '';
  v_text text;
begin
  if p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object' then
    return false;
  end if;
  if p_payload->>'category' = 'apartment_access' then
    return true;
  end if;
  if pg_catalog.jsonb_typeof(p_payload -> 'images') = 'array' then
    select coalesce(pg_catalog.string_agg(coalesce(img.value->>'caption', ''), E'\n' order by img.ordinality), '')
    into v_captions
    from pg_catalog.jsonb_array_elements(p_payload -> 'images') with ordinality as img(value, ordinality);
  end if;
  v_text := coalesce(p_payload->>'title', '') || E'\n' || coalesce(p_payload->>'body', '') || E'\n' || v_captions;
  v_text := pg_catalog.regexp_replace(v_text, '\y(?:zip|area|bar|postal|country)\s+codes?\y', ' ', 'gi');
  return household.mentions_door_secret(v_text);
end;
$$;

create or replace function household.scrub_device_note(p_payload jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_title text := household.redacted_door_title(coalesce(p_payload->>'title', ''));
  v_images jsonb := '[]'::jsonb;
  v_image jsonb;
begin
  if pg_catalog.jsonb_typeof(p_payload -> 'images') = 'array' then
    for v_image in
      select value from pg_catalog.jsonb_array_elements(p_payload -> 'images')
    loop
      v_image := pg_catalog.jsonb_set(v_image, '{caption}', '""'::jsonb, true);
      v_image := pg_catalog.jsonb_set(v_image, '{src}', '""'::jsonb, true);
      v_images := v_images || pg_catalog.jsonb_build_array(v_image);
    end loop;
  elsif p_payload ? 'images' then
    v_images := p_payload -> 'images';
  end if;
  return pg_catalog.jsonb_set(
    pg_catalog.jsonb_set(
      pg_catalog.jsonb_set(
        pg_catalog.jsonb_set(coalesce(p_payload, '{}'::jsonb), '{title}', pg_catalog.to_jsonb(v_title), true),
        '{body}', '""'::jsonb, true
      ),
      '{deviceOnly}', 'true'::jsonb, true
    ),
    '{images}', v_images, true
  );
end;
$$;

revoke all on function household.spelled_digit_run(text) from public, anon, authenticated;
revoke all on function household.secret_digit_run(text) from public, anon, authenticated;
revoke all on function household.mentions_door_secret(text) from public, anon, authenticated;
revoke all on function household.redacted_door_title(text) from public, anon, authenticated;
revoke all on function household.note_holds_device_secret(jsonb) from public, anon, authenticated;
revoke all on function household.scrub_device_note(jsonb) from public, anon, authenticated;

comment on function household.note_holds_device_secret(jsonb) is
  'True when a note is apartment access or its title, body, or caption matches the device-only door-secret wording.';

comment on function household.scrub_device_note(jsonb) is
  'Stores a door secret as an empty device-only note. The title keeps no digit run. Image captions are cleared.';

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
      -- A device-only flag or a door secret never keeps its words on the server.
      if v_kind = 'note' and (
        v_payload->>'deviceOnly' = 'true'
        or household.note_holds_device_secret(v_payload)
      ) then
        v_payload := household.scrub_device_note(v_payload);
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
    -- A same-timestamp scrub replaces a pre-fix plain-text note. A newer row still wins.
    if v_existing_at is not null and v_existing_at >= v_updated then
      if not (
        v_existing_at = v_updated
        and v_kind = 'note'
        and v_deleted is null
        and v_payload->>'deviceOnly' = 'true'
        and coalesce(v_payload->>'body', '') = ''
        and exists (
          select 1
          from household.records existing
          where existing.home_id = v_home.id
            and existing.kind = v_kind
            and existing.record_id = v_id
            and existing.payload is distinct from v_payload
        )
      ) then
        v_skipped := v_skipped + 1;
        continue;
      end if;
    end if;
    -- Replacing a stored secret with a shorter device-only note frees space.
    -- A home that is already full must not block that scrub.
    if not (
      v_kind = 'note'
      and v_deleted is null
      and v_payload->>'deviceOnly' = 'true'
      and coalesce(v_payload->>'body', '') = ''
      and coalesce(v_old, 0) > 0
      and v_new <= coalesce(v_old, 0) + 256
    ) then
      if v_home_bytes - coalesce(v_old, 0) + v_new > 1500 * 1024 then
        raise exception 'household storage limit reached';
      end if;
      if v_global - coalesce(v_old, 0) + v_new > 350 * 1024 * 1024 then
        raise exception 'storage is full';
      end if;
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
      when r.kind = 'note' and (
        r.payload->>'deviceOnly' = 'true'
        or household.note_holds_device_secret(r.payload)
      ) then household.scrub_device_note(r.payload)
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

comment on function public.provider_pull(uuid) is
  'Returns this provider''s own rows. Owner notes, pay handles, owner-only instructions, and door-code bodies are omitted. A note marked for every provider still has to match the trade tags.';

revoke all on function public.provider_pull(uuid) from public, anon;
grant execute on function public.provider_pull(uuid) to authenticated;


comment on function public.home_push(text, jsonb, jsonb) is
  'Upsert records for one household. A same-timestamp device-only scrub replaces a pre-fix plain-text note. A newer row still wins. Profile phone is optional.';

revoke all on function public.home_push(text, jsonb, jsonb) from public;
grant execute on function public.home_push(text, jsonb, jsonb) to anon, authenticated;

-- Blank secret notes already stored in plain text. Leave updated_at alone so the
-- phone that holds the words does not replace them with this backup.
update household.records
set payload = household.scrub_device_note(payload)
where kind = 'note'
  and deleted_at is null
  and (
    household.note_holds_device_secret(payload)
    or (
      payload->>'deviceOnly' = 'true'
      and coalesce(payload->>'body', '') <> ''
    )
  )
  and payload is distinct from household.scrub_device_note(payload);

update household.stats
set payload_bytes = (
  select coalesce(sum(pg_catalog.octet_length(payload::text)), 0) from household.records
) + (
  select coalesce(sum(pg_catalog.octet_length(body)), 0) from household.home_messages
)
where id;

notify pgrst, 'reload schema';
