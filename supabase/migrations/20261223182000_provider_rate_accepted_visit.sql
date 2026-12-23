-- Providers need their own rate, payout handles, and bio, and Accept must be able to
-- create the visit row. Other helpers still do not see this provider's pay.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261223160000_e2e_sync_confirm_invoice_proposal.sql.
-- Apply after 20261223181000_helper_invite_accept_reuse.sql.
-- provider_pull matches 20261223183000_provider_own_payout_pull.sql so rate,
-- Venmo, Zelle, and bio all survive a later payout migration.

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
  v_lock boolean := true;
  v_open boolean := false;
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
  select visit_window_lock into v_lock
  from household.vault_settings
  where home_id = p_home_id;
  v_open := (not coalesce(v_lock, true)) or household.helper_in_visit_window(p_home_id, v_sp);
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'kind', r.kind,
    'id', r.record_id,
    'payload', case
      when r.kind = 'provider' then r.payload - 'notes'
      when r.kind = 'visit' then (r.payload - 'confirmProfile')
      when r.kind = 'appointment' then (r.payload - 'confirmProfile')
      when r.kind = 'note'
        and coalesce(r.payload->>'category', '') in ('apartment_access', 'wifi')
        and not v_open
      then jsonb_set(r.payload, '{body}', '""'::jsonb, true)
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

comment on function public.provider_pull(uuid) is
  'Helpers read their own provider row, including rate, payout handles, and bio, plus their visits and visible notes. Owner-private notes stay hidden. Door and Wi-Fi bodies stay blank until the visit window.';

create or replace function household.provider_can_write_visit(p_home_id uuid, p_visit_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select household.caller_is_home_admin(p_home_id)
    or household.caller_sp_id(p_home_id) is not null;
$$;

create or replace function public.provider_visit_save(p_home_id uuid, p_visit jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text := p_visit->>'id';
  v_sp text;
  v_existing jsonb;
  v_payload jsonb;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'visit not found';
  end if;
  v_sp := household.caller_sp_id(p_home_id);
  if v_sp is null and not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if v_sp is not null and coalesce(p_visit->>'spId', v_sp) is distinct from v_sp then
    raise exception 'not allowed';
  end if;
  select payload into v_existing
  from household.records
  where home_id = p_home_id and kind = 'visit' and record_id = v_id and deleted_at is null;
  if v_existing is null then
    if v_sp is null then
      raise exception 'visit not found';
    end if;
    if coalesce(p_visit->>'start', '') = '' or coalesce(p_visit->>'end', '') = '' then
      raise exception 'visit not found';
    end if;
    v_payload := jsonb_build_object(
      'id', v_id,
      'spId', v_sp,
      'clientId', coalesce(nullif(p_visit->>'clientId', ''), 'self'),
      'start', p_visit->>'start',
      'end', p_visit->>'end',
      'status', coalesce(nullif(p_visit->>'status', ''), 'scheduled'),
      'paymentStatus', coalesce(nullif(p_visit->>'paymentStatus', ''), 'unpaid'),
      'amount', coalesce((p_visit->>'amount')::numeric, 0),
      'updatedAt', now()
    );
    insert into household.records (home_id, kind, record_id, payload, updated_at, deleted_at)
    values (p_home_id, 'visit', v_id, v_payload, now(), null);
    v_existing := v_payload;
  elsif v_sp is not null and v_existing->>'spId' is distinct from v_sp then
    raise exception 'not allowed';
  end if;
  update household.records
  set payload = v_existing
        || jsonb_build_object(
          'status', coalesce(p_visit->>'status', v_existing->>'status'),
          'paymentStatus', coalesce(p_visit->>'paymentStatus', v_existing->>'paymentStatus'),
          'start', coalesce(p_visit->>'start', v_existing->>'start'),
          'end', coalesce(p_visit->>'end', v_existing->>'end'),
          'checkedInAt', coalesce(p_visit->>'checkedInAt', v_existing->>'checkedInAt'),
          'checkedOutAt', coalesce(p_visit->>'checkedOutAt', v_existing->>'checkedOutAt'),
          'checklist', coalesce(p_visit->'checklist', v_existing->'checklist'),
          'leaveChecklist', coalesce(p_visit->'leaveChecklist', v_existing->'leaveChecklist'),
          'proof', coalesce(p_visit->'proof', v_existing->'proof'),
          'feedback', coalesce(p_visit->'feedback', v_existing->'feedback'),
          'updatedAt', now()
        ),
      updated_at = now()
  where home_id = p_home_id and kind = 'visit' and record_id = v_id;
  insert into household.visit_live (home_id, visit_id, sp_id, checked_in_at, checked_out_at, checklist, leave_checklist, proof, updated_at)
  values (
    p_home_id,
    v_id,
    coalesce(v_sp, v_existing->>'spId', ''),
    nullif(p_visit->>'checkedInAt', '')::timestamptz,
    nullif(p_visit->>'checkedOutAt', '')::timestamptz,
    coalesce(p_visit->'checklist', '[]'::jsonb),
    coalesce(p_visit->'leaveChecklist', '[]'::jsonb),
    coalesce(p_visit->'proof', '[]'::jsonb),
    now()
  )
  on conflict (home_id, visit_id) do update
    set checked_in_at = coalesce(excluded.checked_in_at, household.visit_live.checked_in_at),
        checked_out_at = coalesce(excluded.checked_out_at, household.visit_live.checked_out_at),
        checklist = excluded.checklist,
        leave_checklist = excluded.leave_checklist,
        proof = excluded.proof,
        updated_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.provider_visit_save(uuid, jsonb) from public, anon;
grant execute on function public.provider_visit_save(uuid, jsonb) to authenticated;
