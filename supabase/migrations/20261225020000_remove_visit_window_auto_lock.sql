-- Remove visit-window auto-lock. Helpers who belong to a home can read vault
-- rows and assigned access notes whenever they are signed in.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261224220000_leave_home_provider_role.sql.

update household.vault_settings
set visit_window_lock = false,
    updated_at = now()
where visit_window_lock is distinct from false;

alter table household.vault_settings
  alter column visit_window_lock set default false;

create or replace function public.vault_pull(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  select role into v_role
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;
  if v_role is null then
    raise exception 'not a member';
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

comment on function public.vault_pull(uuid) is
  'Owners, co-owners, and helpers who belong to the home can read vault rows while signed in.';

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
  values (p_home_id, false, now())
  on conflict (home_id) do update
    set visit_window_lock = false,
        updated_at = now();
  return jsonb_build_object('visit_window_lock', false);
end;
$$;

revoke all on function public.vault_settings_set(uuid, boolean) from public, anon;
grant execute on function public.vault_settings_set(uuid, boolean) to authenticated;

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
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'kind', r.kind,
    'id', r.record_id,
    'payload', case
      when r.kind = 'provider' then r.payload - 'notes'
      when r.kind = 'visit' then (r.payload - 'confirmProfile')
      when r.kind = 'appointment' then (r.payload - 'confirmProfile')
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
