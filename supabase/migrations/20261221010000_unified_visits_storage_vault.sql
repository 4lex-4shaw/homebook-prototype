-- Phase 1: unified visits, private media buckets, and a visit-window access vault.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261218140000_scrub_stored_secret_notes.sql.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('homebook-media', 'homebook-media', false, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'audio/mp4', 'audio/webm', 'audio/mpeg']),
  ('homebook-vault', 'homebook-vault', false, 1048576, array['application/json', 'image/png'])
on conflict (id) do nothing;

create table if not exists household.vault_secrets (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  kind text not null check (kind in ('door', 'lockbox', 'wifi', 'alarm')),
  label text not null,
  ciphertext text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table household.vault_secrets enable row level security;
revoke all on household.vault_secrets from public, anon, authenticated;

create or replace function household.helper_in_visit_window(p_home_id uuid, p_sp_id text, p_now timestamptz default now())
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from household.records r
    where r.home_id = p_home_id
      and r.kind = 'visit'
      and r.deleted_at is null
      and r.payload->>'spId' = p_sp_id
      and coalesce(r.payload->>'status', '') <> 'cancelled'
      and p_now >= ((r.payload->>'start')::timestamptz - interval '30 minutes')
      and p_now <= ((r.payload->>'end')::timestamptz + interval '30 minutes')
  );
$$;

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

revoke all on function public.vault_pull(uuid) from public, anon;
grant execute on function public.vault_pull(uuid) to authenticated;

-- Assigned helpers receive the note body, including door and Wi-Fi instructions.
-- Private owner notes stay hidden by note_visible_to_provider.
-- Other helpers' pay stays stripped from provider rows.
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

comment on function public.provider_pull(uuid) is
  'Returns this provider''s own rows. Private owner notes and other helpers'' pay stay hidden. Assigned door-code notes keep their body. Vault codes use vault_pull and a visit window.';

revoke all on function public.provider_pull(uuid) from public, anon;
grant execute on function public.provider_pull(uuid) to authenticated;

comment on function public.vault_pull(uuid) is
  'Owners always read vault rows. Helpers read them only inside a visit window of 30 minutes before start through 30 minutes after end.';
