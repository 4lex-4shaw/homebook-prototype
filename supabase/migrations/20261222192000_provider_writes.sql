-- Provider actions must reach the server. Phase 4 tables already exist, but the
-- client never wrote them, and helpers cannot home_push visit rows.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261222191000_provider_privacy_and_leave_home.sql.

alter table household.house_issues add column if not exists client_id text;
alter table household.reimbursements add column if not exists client_id text;
alter table household.pay_records add column if not exists client_id text;

create unique index if not exists house_issues_client_id_idx
  on household.house_issues (home_id, client_id);
create unique index if not exists reimbursements_client_id_idx
  on household.reimbursements (home_id, client_id);
create unique index if not exists pay_records_client_id_idx
  on household.pay_records (home_id, client_id);

create table if not exists household.kb_proposals (
  home_id uuid not null references household.homes(id) on delete cascade,
  proposal_id text not null,
  sp_id text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (home_id, proposal_id)
);

alter table household.kb_proposals enable row level security;
revoke all on household.kb_proposals from public, anon, authenticated;

create or replace function household.provider_can_write_visit(p_home_id uuid, p_visit_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.records r
    where r.home_id = p_home_id
      and r.kind = 'visit'
      and r.record_id = p_visit_id
      and r.deleted_at is null
      and r.payload->>'spId' = household.caller_sp_id(p_home_id)
  ) or household.caller_is_home_admin(p_home_id);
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
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if v_id is null or v_id = '' then
    raise exception 'visit not found';
  end if;
  if not household.provider_can_write_visit(p_home_id, v_id) then
    raise exception 'not allowed';
  end if;
  select payload into v_existing
  from household.records
  where home_id = p_home_id and kind = 'visit' and record_id = v_id and deleted_at is null;
  if v_existing is null then
    raise exception 'visit not found';
  end if;
  v_sp := household.caller_sp_id(p_home_id);
  if v_sp is not null and v_existing->>'spId' is distinct from v_sp then
    raise exception 'not allowed';
  end if;
  update household.records
  set payload = v_existing
        || jsonb_build_object(
          'status', coalesce(p_visit->>'status', v_existing->>'status'),
          'paymentStatus', coalesce(p_visit->>'paymentStatus', v_existing->>'paymentStatus'),
          'checkedInAt', coalesce(p_visit->>'checkedInAt', v_existing->>'checkedInAt'),
          'checkedOutAt', coalesce(p_visit->>'checkedOutAt', v_existing->>'checkedOutAt'),
          'checklist', coalesce(p_visit->'checklist', v_existing->'checklist'),
          'leaveChecklist', coalesce(p_visit->'leaveChecklist', v_existing->'leaveChecklist'),
          'proof', coalesce(p_visit->'proof', v_existing->'proof'),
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

create or replace function public.house_issue_save(p_home_id uuid, p_issue jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sp text := household.caller_sp_id(p_home_id);
  v_client text := p_issue->>'id';
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if v_sp is null and not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if v_client is null or v_client = '' then
    raise exception 'issue not found';
  end if;
  insert into household.house_issues (
    home_id, client_id, kind, title, room, urgency, status, sp_id, visit_id, note, updated_at
  ) values (
    p_home_id,
    v_client,
    coalesce(p_issue->>'kind', 'issue'),
    left(coalesce(p_issue->>'title', 'Issue'), 160),
    left(coalesce(p_issue->>'room', ''), 80),
    coalesce(p_issue->>'urgency', 'soon'),
    coalesce(p_issue->>'status', 'open'),
    coalesce(v_sp, p_issue->>'spId', ''),
    nullif(p_issue->>'visitId', ''),
    left(coalesce(p_issue->>'note', ''), 1000),
    now()
  )
  on conflict (home_id, client_id) do update
    set status = excluded.status,
        title = excluded.title,
        note = excluded.note,
        updated_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.house_issue_save(uuid, jsonb) from public, anon;
grant execute on function public.house_issue_save(uuid, jsonb) to authenticated;

create or replace function public.reimbursement_save(p_home_id uuid, p_row jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sp text := household.caller_sp_id(p_home_id);
  v_client text := p_row->>'id';
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if v_client is null or v_client = '' then
    raise exception 'receipt not found';
  end if;
  if v_sp is null and not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  insert into household.reimbursements (home_id, client_id, sp_id, amount, note, status)
  values (
    p_home_id,
    v_client,
    coalesce(v_sp, p_row->>'spId', ''),
    (p_row->>'amount')::numeric,
    left(coalesce(p_row->>'note', ''), 400),
    coalesce(p_row->>'status', 'submitted')
  )
  on conflict (home_id, client_id) do update
    set status = excluded.status,
        note = excluded.note,
        reviewed_at = case when excluded.status in ('approved', 'declined', 'paid') then now() else household.reimbursements.reviewed_at end,
        paid_at = case when excluded.status = 'paid' then now() else household.reimbursements.paid_at end;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.reimbursement_save(uuid, jsonb) from public, anon;
grant execute on function public.reimbursement_save(uuid, jsonb) to authenticated;

create or replace function public.pay_record_save(p_home_id uuid, p_row jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sp text := household.caller_sp_id(p_home_id);
  v_client text := p_row->>'id';
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if v_sp is null and not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  insert into household.pay_records (home_id, client_id, sp_id, visit_id, amount, method, memo, status)
  values (
    p_home_id,
    v_client,
    coalesce(v_sp, p_row->>'spId', ''),
    nullif(p_row->>'visitId', ''),
    coalesce((p_row->>'amount')::numeric, 0),
    nullif(p_row->>'method', ''),
    left(coalesce(p_row->>'memo', ''), 240),
    coalesce(p_row->>'status', 'requested')
  )
  on conflict (home_id, client_id) do update
    set status = excluded.status,
        memo = excluded.memo;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.pay_record_save(uuid, jsonb) from public, anon;
grant execute on function public.pay_record_save(uuid, jsonb) to authenticated;

create or replace function public.kb_proposal_save(p_home_id uuid, p_proposal jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sp text := household.caller_sp_id(p_home_id);
  v_id text := p_proposal->>'id';
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if v_id is null or v_id = '' then
    raise exception 'suggestion not found';
  end if;
  if v_sp is null and not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if v_sp is not null and coalesce(p_proposal->>'spId', v_sp) is distinct from v_sp then
    raise exception 'not allowed';
  end if;
  insert into household.kb_proposals (home_id, proposal_id, sp_id, payload, updated_at)
  values (p_home_id, v_id, coalesce(v_sp, p_proposal->>'spId', ''), p_proposal, now())
  on conflict (home_id, proposal_id) do update
    set payload = excluded.payload,
        updated_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.kb_proposal_save(uuid, jsonb) from public, anon;
grant execute on function public.kb_proposal_save(uuid, jsonb) to authenticated;

create or replace function public.phase4_pull(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_sp text;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  v_role := household.caller_home_role(p_home_id);
  if v_role is null then
    raise exception 'not a member';
  end if;
  v_sp := household.caller_sp_id(p_home_id);
  return jsonb_build_object(
    'reactions', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at)
      from household.message_reactions r
      where r.home_id = p_home_id
    ), '[]'::jsonb),
    'reads', coalesce((
      select jsonb_agg(to_jsonb(d))
      from household.message_reads d
      where d.home_id = p_home_id
    ), '[]'::jsonb),
    'media', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.created_at)
      from household.message_media m
      where m.home_id = p_home_id
    ), '[]'::jsonb),
    'visits', coalesce((
      select jsonb_agg(to_jsonb(v))
      from household.visit_live v
      where v.home_id = p_home_id
        and (household.caller_is_home_admin(p_home_id) or v.sp_id = v_sp)
    ), '[]'::jsonb),
    'issues', coalesce((
      select jsonb_agg(to_jsonb(i) order by i.created_at desc)
      from household.house_issues i
      where i.home_id = p_home_id
        and (household.caller_is_home_admin(p_home_id) or i.sp_id = v_sp)
    ), '[]'::jsonb),
    'reimbursements', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.created_at desc)
      from household.reimbursements b
      where b.home_id = p_home_id
        and (household.caller_is_home_admin(p_home_id) or b.sp_id = v_sp)
    ), '[]'::jsonb),
    'pay', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.created_at desc)
      from household.pay_records p
      where p.home_id = p_home_id
        and (household.caller_is_home_admin(p_home_id) or p.sp_id = v_sp)
    ), '[]'::jsonb),
    'proposals', coalesce((
      select jsonb_agg(p.payload order by p.updated_at desc)
      from household.kb_proposals p
      where p.home_id = p_home_id
        and (household.caller_is_home_admin(p_home_id) or p.sp_id = v_sp)
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.phase4_pull(uuid) from public, anon;
grant execute on function public.phase4_pull(uuid) to authenticated;
