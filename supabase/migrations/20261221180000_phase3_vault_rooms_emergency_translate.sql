-- Phase 3: visit-window vault settings, room hotspots, 15s clips, emergency shutoffs, translation cache.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261221120000_phase2_invites_passes_co_owners.sql.

update storage.buckets
set allowed_mime_types = array[
  'image/jpeg', 'image/png', 'image/webp',
  'audio/mp4', 'audio/webm', 'audio/mpeg',
  'video/mp4', 'video/webm', 'video/quicktime'
]
where id = 'homebook-media';

create table if not exists household.vault_settings (
  home_id uuid primary key references household.homes(id) on delete cascade,
  visit_window_lock boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists household.room_guides (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  room_key text not null,
  label text not null,
  photo_path text,
  blurb text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (home_id, room_key)
);

create table if not exists household.photo_hotspots (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  room_id uuid not null references household.room_guides(id) on delete cascade,
  n integer not null check (n > 0),
  x numeric not null check (x >= 0 and x <= 100),
  y numeric not null check (y >= 0 and y <= 100),
  label text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists household.room_clips (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  room_id uuid not null references household.room_guides(id) on delete cascade,
  media_path text not null,
  duration_sec numeric not null check (duration_sec > 0 and duration_sec <= 15),
  caption text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists household.emergency_shutoffs (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  kind text not null check (kind in ('water', 'electrical', 'gas', 'extinguisher', 'super', 'emergency', 'vet')),
  title text not null,
  location text not null default '',
  detail text not null default '',
  phone text,
  photo_path text,
  updated_at timestamptz not null default now()
);

create table if not exists household.translation_cache (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  source_hash text not null,
  source_lang text not null,
  target_lang text not null,
  source_text text not null,
  translated_text text not null,
  created_at timestamptz not null default now(),
  unique (home_id, source_hash, target_lang)
);

create index if not exists room_guides_home_id_idx on household.room_guides (home_id);
create index if not exists photo_hotspots_home_id_idx on household.photo_hotspots (home_id);
create index if not exists photo_hotspots_room_id_idx on household.photo_hotspots (room_id);
create index if not exists room_clips_home_id_idx on household.room_clips (home_id);
create index if not exists room_clips_room_id_idx on household.room_clips (room_id);
create index if not exists emergency_shutoffs_home_id_idx on household.emergency_shutoffs (home_id);
create index if not exists translation_cache_home_id_idx on household.translation_cache (home_id);

alter table household.vault_settings enable row level security;
alter table household.room_guides enable row level security;
alter table household.photo_hotspots enable row level security;
alter table household.room_clips enable row level security;
alter table household.emergency_shutoffs enable row level security;
alter table household.translation_cache enable row level security;

revoke all on household.vault_settings from public, anon, authenticated;
revoke all on household.room_guides from public, anon, authenticated;
revoke all on household.photo_hotspots from public, anon, authenticated;
revoke all on household.room_clips from public, anon, authenticated;
revoke all on household.emergency_shutoffs from public, anon, authenticated;
revoke all on household.translation_cache from public, anon, authenticated;

create or replace function household.caller_home_role(p_home uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from household.memberships
  where home_id = p_home
    and user_id = (select auth.uid())
  limit 1;
$$;

revoke all on function household.caller_home_role(uuid) from public, anon, authenticated;

create or replace function public.vault_pull(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_sp text;
  v_lock boolean := true;
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;
  if v_role is null then
    raise exception 'not a member';
  end if;
  select visit_window_lock into v_lock
  from household.vault_settings
  where home_id = p_home_id;
  if v_role = 'provider' and coalesce(v_lock, true) and not household.helper_in_visit_window(p_home_id, v_sp) then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'kind', s.kind,
    'label', s.label,
    'ciphertext', s.ciphertext
  ) order by s.kind), '[]'::jsonb)
  into v_rows
  from household.vault_secrets s
  where s.home_id = p_home_id;
  return v_rows;
end;
$$;

revoke all on function public.vault_pull(uuid) from public, anon;
grant execute on function public.vault_pull(uuid) to authenticated;

create or replace function public.vault_settings_set(p_home_id uuid, p_visit_window_lock boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  insert into household.vault_settings (home_id, visit_window_lock, updated_at)
  values (p_home_id, coalesce(p_visit_window_lock, true), now())
  on conflict (home_id) do update
    set visit_window_lock = excluded.visit_window_lock,
        updated_at = now();
  return jsonb_build_object('visit_window_lock', coalesce(p_visit_window_lock, true));
end;
$$;

revoke all on function public.vault_settings_set(uuid, boolean) from public, anon;
grant execute on function public.vault_settings_set(uuid, boolean) to authenticated;

create or replace function public.room_guide_pull(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  v_role := household.caller_home_role(p_home_id);
  if v_role is null then
    raise exception 'not a member';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', g.id,
      'room_key', g.room_key,
      'label', g.label,
      'photo_path', g.photo_path,
      'blurb', g.blurb,
      'hotspots', coalesce((
        select jsonb_agg(jsonb_build_object('id', h.id, 'n', h.n, 'x', h.x, 'y', h.y, 'label', h.label, 'note', h.note) order by h.n)
        from household.photo_hotspots h
        where h.room_id = g.id
      ), '[]'::jsonb),
      'clips', coalesce((
        select jsonb_agg(jsonb_build_object('id', c.id, 'media_path', c.media_path, 'duration_sec', c.duration_sec, 'caption', c.caption))
        from household.room_clips c
        where c.room_id = g.id
      ), '[]'::jsonb)
    ) order by g.label)
    from household.room_guides g
    where g.home_id = p_home_id
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.room_guide_pull(uuid) from public, anon;
grant execute on function public.room_guide_pull(uuid) to authenticated;

create or replace function public.hotspot_save(
  p_home_id uuid,
  p_room_id uuid,
  p_n integer,
  p_x numeric,
  p_y numeric,
  p_label text,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  insert into household.photo_hotspots (home_id, room_id, n, x, y, label, note)
  values (p_home_id, p_room_id, p_n, p_x, p_y, left(trim(p_label), 80), left(coalesce(p_note, ''), 400))
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.hotspot_save(uuid, uuid, integer, numeric, numeric, text, text) from public, anon;
grant execute on function public.hotspot_save(uuid, uuid, integer, numeric, numeric, text, text) to authenticated;

create or replace function public.emergency_pull(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if household.caller_home_role(p_home_id) is null then
    raise exception 'not a member';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id,
      'kind', e.kind,
      'title', e.title,
      'location', e.location,
      'detail', e.detail,
      'phone', e.phone,
      'photo_path', e.photo_path
    ) order by e.kind)
    from household.emergency_shutoffs e
    where e.home_id = p_home_id
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.emergency_pull(uuid) from public, anon;
grant execute on function public.emergency_pull(uuid) to authenticated;

create or replace function public.emergency_save(
  p_home_id uuid,
  p_kind text,
  p_title text,
  p_location text,
  p_detail text,
  p_phone text,
  p_photo_path text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  insert into household.emergency_shutoffs (home_id, kind, title, location, detail, phone, photo_path)
  values (
    p_home_id,
    p_kind,
    left(trim(p_title), 120),
    left(coalesce(p_location, ''), 200),
    left(coalesce(p_detail, ''), 400),
    nullif(trim(p_phone), ''),
    nullif(trim(p_photo_path), '')
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.emergency_save(uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.emergency_save(uuid, text, text, text, text, text, text) to authenticated;

create or replace function public.translation_lookup(p_home_id uuid, p_source_hash text, p_target_lang text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_text text;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if household.caller_home_role(p_home_id) is null then
    raise exception 'not a member';
  end if;
  select translated_text into v_text
  from household.translation_cache
  where home_id = p_home_id
    and source_hash = p_source_hash
    and target_lang = p_target_lang;
  return v_text;
end;
$$;

revoke all on function public.translation_lookup(uuid, text, text) from public, anon;
grant execute on function public.translation_lookup(uuid, text, text) to authenticated;

create or replace function public.translation_store(
  p_home_id uuid,
  p_source_hash text,
  p_source_lang text,
  p_target_lang text,
  p_source_text text,
  p_translated_text text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if household.caller_home_role(p_home_id) is null then
    raise exception 'not a member';
  end if;
  insert into household.translation_cache (
    home_id, source_hash, source_lang, target_lang, source_text, translated_text
  ) values (
    p_home_id,
    p_source_hash,
    left(p_source_lang, 8),
    left(p_target_lang, 8),
    left(p_source_text, 4000),
    left(p_translated_text, 4000)
  )
  on conflict (home_id, source_hash, target_lang) do update
    set translated_text = excluded.translated_text;
end;
$$;

revoke all on function public.translation_store(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.translation_store(uuid, text, text, text, text, text) to authenticated;

comment on function public.vault_pull(uuid) is
  'Owners and co-owners always read vault rows. Helpers read them only inside a visit window when visit-window auto-lock is on.';
