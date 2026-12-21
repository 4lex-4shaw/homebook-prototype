-- Phase 2: passwordless magic invites, time-boxed vendor passes, and co-owner parity.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261221010000_unified_visits_storage_vault.sql.

alter table household.memberships
  drop constraint if exists memberships_role_check;

alter table household.memberships
  add constraint memberships_role_check check (role = any (array['customer', 'provider', 'co_owner']::text[]));

alter table household.memberships
  drop constraint if exists memberships_owner_customer;

alter table household.memberships
  add constraint memberships_owner_customer check (is_owner = false or role = 'customer');

create or replace function household.caller_is_home_admin(p_home uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.memberships
    where home_id = p_home
      and user_id = (select auth.uid())
      and (
        (role = 'customer' and is_owner)
        or role = 'co_owner'
      )
  );
$$;

revoke all on function household.caller_is_home_admin(uuid) from public, anon, authenticated;

create table if not exists household.magic_invites (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  token_hash text not null unique,
  helper_name text not null,
  role_label text not null,
  language text not null default 'en',
  contact text not null,
  sp_id text,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz
);

create table if not exists household.vendor_passes (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  token_hash text not null unique,
  vendor_name text not null,
  purpose text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  entry_notes jsonb not null default '[]'::jsonb,
  task_note jsonb,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

alter table household.magic_invites enable row level security;
alter table household.vendor_passes enable row level security;
revoke all on household.magic_invites from public, anon, authenticated;
revoke all on household.vendor_passes from public, anon, authenticated;

create or replace function household.token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(convert_to(p_token, 'utf8'), 'sha256'), 'hex');
$$;

revoke all on function household.token_hash(text) from public, anon, authenticated;

create or replace function public.create_magic_invite(
  p_home_id uuid,
  p_helper_name text,
  p_role_label text,
  p_language text,
  p_contact text,
  p_sp_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into household.magic_invites (
    home_id, token_hash, helper_name, role_label, language, contact, sp_id, created_by, expires_at
  ) values (
    p_home_id,
    household.token_hash(v_token),
    left(trim(p_helper_name), 120),
    left(trim(p_role_label), 40),
    left(coalesce(nullif(trim(p_language), ''), 'en'), 8),
    left(trim(p_contact), 160),
    nullif(trim(p_sp_id), ''),
    v_uid,
    now() + interval '14 days'
  )
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', (now() + interval '14 days'));
end;
$$;

revoke all on function public.create_magic_invite(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.create_magic_invite(uuid, text, text, text, text, text) to authenticated;

create or replace function public.peek_magic_invite(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row household.magic_invites;
  v_home household.homes;
begin
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token);
  if not found or v_row.revoked_at is not null or v_row.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  select * into v_home from household.homes where id = v_row.home_id;
  return jsonb_build_object(
    'status', 'open',
    'helper_name', v_row.helper_name,
    'role_label', v_row.role_label,
    'language', v_row.language,
    'home_name', v_home.name,
    'contact_hint', case when position('@' in v_row.contact) > 0 then 'email' else 'phone' end
  );
end;
$$;

revoke all on function public.peek_magic_invite(text) from public;
grant execute on function public.peek_magic_invite(text) to anon, authenticated;

create or replace function public.create_vendor_pass(
  p_home_id uuid,
  p_vendor_name text,
  p_purpose text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_entry_notes jsonb,
  p_task_note jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if p_ends_at <= p_starts_at then
    raise exception 'invalid window';
  end if;
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into household.vendor_passes (
    home_id, token_hash, vendor_name, purpose, starts_at, ends_at, entry_notes, task_note, created_by
  ) values (
    p_home_id,
    household.token_hash(v_token),
    left(trim(p_vendor_name), 120),
    left(coalesce(p_purpose, ''), 160),
    p_starts_at,
    p_ends_at,
    coalesce(p_entry_notes, '[]'::jsonb),
    p_task_note,
    v_uid
  )
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token);
end;
$$;

revoke all on function public.create_vendor_pass(uuid, text, text, timestamptz, timestamptz, jsonb, jsonb) from public, anon;
grant execute on function public.create_vendor_pass(uuid, text, text, timestamptz, timestamptz, jsonb, jsonb) to authenticated;

create or replace function public.revoke_vendor_pass(p_home_id uuid, p_pass_id uuid)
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
  update household.vendor_passes
  set revoked_at = now()
  where id = p_pass_id and home_id = p_home_id and revoked_at is null;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.revoke_vendor_pass(uuid, uuid) from public, anon;
grant execute on function public.revoke_vendor_pass(uuid, uuid) to authenticated;

create or replace function public.open_vendor_pass(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row household.vendor_passes;
  v_home household.homes;
begin
  select * into v_row
  from household.vendor_passes
  where token_hash = household.token_hash(p_token);
  if not found or v_row.revoked_at is not null or now() < v_row.starts_at or now() > v_row.ends_at then
    return jsonb_build_object('status', 'expired');
  end if;
  select * into v_home from household.homes where id = v_row.home_id;
  return jsonb_build_object(
    'status', 'active',
    'home_name', v_home.name,
    'vendor_name', v_row.vendor_name,
    'purpose', v_row.purpose,
    'starts_at', v_row.starts_at,
    'ends_at', v_row.ends_at,
    'entry_notes', v_row.entry_notes,
    'task_note', v_row.task_note
  );
end;
$$;

revoke all on function public.open_vendor_pass(text) from public;
grant execute on function public.open_vendor_pass(text) to anon, authenticated;

comment on function public.open_vendor_pass(text) is
  'Returns only the selected entry notes and task note for a live vendor pass. Expired or revoked tokens return status expired and no home rows.';

create or replace function public.invite_co_owner(p_home_id uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_owner(p_home_id) then
    raise exception 'not allowed';
  end if;
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into household.magic_invites (
    home_id, token_hash, helper_name, role_label, language, contact, created_by, expires_at
  ) values (
    p_home_id,
    household.token_hash(v_token),
    'Co-owner',
    'co_owner',
    'en',
    lower(trim(p_email)),
    v_uid,
    now() + interval '14 days'
  );
  return jsonb_build_object('ok', true, 'token', v_token);
end;
$$;

revoke all on function public.invite_co_owner(uuid, text) from public, anon;
grant execute on function public.invite_co_owner(uuid, text) to authenticated;

create or replace function public.accept_co_owner(p_token text)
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
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
    and role_label = 'co_owner'
    and revoked_at is null
    and expires_at > now();
  if not found then
    raise exception 'invite ended';
  end if;
  insert into household.memberships (home_id, user_id, role, is_owner)
  values (v_row.home_id, v_uid, 'co_owner', false)
  on conflict (home_id, user_id) do update
    set role = 'co_owner', is_owner = false, sp_id = null
    where household.memberships.role is distinct from 'customer' or household.memberships.is_owner = false;
  update household.magic_invites set accepted_at = now() where id = v_row.id;
  return jsonb_build_object('home_id', v_row.home_id, 'role', 'co_owner');
end;
$$;

revoke all on function public.accept_co_owner(text) from public, anon;
grant execute on function public.accept_co_owner(text) to authenticated;

create or replace function public.member_pull(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
      and (
        (role = 'customer' and is_owner = false)
        or role = 'co_owner'
      )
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
      'updated_at', v_home.updated_at
    ),
    'records', v_records
  );
end;
$$;

create or replace function public.member_push(p_home_id uuid, p_records jsonb, p_profile jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_item jsonb;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not exists (
    select 1 from household.memberships
    where home_id = p_home_id and user_id = v_uid and role = 'co_owner'
  ) then
    raise exception 'not allowed';
  end if;
  if p_profile is not null then
    update household.homes
    set
      name = coalesce(nullif(p_profile->>'name', ''), name),
      address = coalesce(p_profile->>'address', address),
      phone = coalesce(p_profile->>'phone', phone),
      updated_at = now()
    where id = p_home_id;
  end if;
  if p_records is not null then
    for v_item in select value from jsonb_array_elements(p_records)
    loop
      insert into household.records (home_id, kind, record_id, payload, updated_at, deleted_at)
      values (
        p_home_id,
        v_item->>'kind',
        v_item->>'id',
        coalesce(v_item->'payload', '{}'::jsonb),
        coalesce((v_item->>'updated_at')::timestamptz, now()),
        case when v_item->>'deleted_at' is null or v_item->>'deleted_at' = '' then null else (v_item->>'deleted_at')::timestamptz end
      )
      on conflict (home_id, kind, record_id) do update
        set payload = excluded.payload,
            updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at;
    end loop;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.member_push(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.member_push(uuid, jsonb, jsonb) to authenticated;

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
  if v_role = 'provider' and not household.helper_in_visit_window(p_home_id, v_sp) then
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
  perform household.hit_limit('homes:' || v_uid::text, 120, interval '1 hour');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', h.id,
      'name', h.name,
      'address', h.address,
      'phone', h.phone,
      'role', m.role,
      'sp_id', m.sp_id,
      'is_owner', m.role = 'customer' and m.is_owner,
      'recovery_key', case
        when m.role = 'customer' and m.is_owner then household.reveal_recovery_key(h.id)
        else null
      end
    ) order by h.name)
    from household.memberships m
    join household.homes h on h.id = m.home_id
    where m.user_id = v_uid
  ), '[]'::jsonb);
end;
$$;

comment on function public.member_push(uuid, jsonb, jsonb) is
  'Co-owners write household rows without the recovery key. Helpers cannot call this. Transfer and delete stay owner-only.';

comment on function household.caller_is_home_admin(uuid) is
  'True for the owner and for co-owners. Helpers stay scoped to their own visits.';
