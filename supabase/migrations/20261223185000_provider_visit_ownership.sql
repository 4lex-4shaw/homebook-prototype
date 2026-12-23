-- Restore visit ownership on household.provider_can_write_visit.
-- A provider may write an existing visit only when it belongs to them.
-- Home admins may write any visit on that home. A missing visit stays unwritable
-- through this helper. provider_visit_save still lets a provider create their own
-- accepted visit, and it checks ownership itself before any write.
-- Apply after 20261223184000_helper_invite_accept_once.sql.
-- Do not run this from the coding agent against the live project.

create or replace function household.provider_can_write_visit(p_home_id uuid, p_visit_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select household.caller_is_home_admin(p_home_id)
    or exists (
      select 1
      from household.records r
      where r.home_id = p_home_id
        and r.kind = 'visit'
        and r.record_id = p_visit_id
        and r.deleted_at is null
        and r.payload->>'spId' = household.caller_sp_id(p_home_id)
    );
$$;

revoke all on function household.provider_can_write_visit(uuid, text) from public, anon, authenticated;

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
  v_deleted timestamptz;
  v_payload jsonb;
  v_admin boolean;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'visit not found';
  end if;
  v_sp := household.caller_sp_id(p_home_id);
  v_admin := household.caller_is_home_admin(p_home_id);
  if v_sp is null and not v_admin then
    raise exception 'not allowed';
  end if;
  if v_sp is not null and coalesce(p_visit->>'spId', v_sp) is distinct from v_sp then
    raise exception 'not allowed';
  end if;
  select payload, deleted_at into v_existing, v_deleted
  from household.records
  where home_id = p_home_id and kind = 'visit' and record_id = v_id;
  if found and v_deleted is not null then
    raise exception 'visit not found';
  end if;
  if v_existing is null then
    -- Round 1 Accept creates the visit row. Only the assigned provider may do that.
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
  else
    if not household.provider_can_write_visit(p_home_id, v_id) then
      raise exception 'not allowed';
    end if;
    if v_sp is not null and v_existing->>'spId' is distinct from v_sp then
      raise exception 'not allowed';
    end if;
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
  where home_id = p_home_id and kind = 'visit' and record_id = v_id and deleted_at is null;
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

comment on function public.provider_visit_save(uuid, jsonb) is
  'Providers save their own visits and may create an accepted visit that is not stored yet. Existing visits must belong to the caller unless the caller is a home admin.';
