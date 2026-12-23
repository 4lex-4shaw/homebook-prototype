-- Follow-up to 20261223160000_e2e_sync_confirm_invoice_proposal.sql.
-- Keep deleted or cancelled visits unconfirmable, but do not treat a token as
-- dead while the visit or appointment row is still waiting to be saved.
-- Appointment rows (kind = 'appointment') count as confirmation targets.
-- Tighten confirmation_revoke and booking-proposal updates.
-- Additive. Apply after 20261223160000. Do not rewrite that earlier file:
-- live history already recorded it under version 20261223155346.

create or replace function household.confirmation_record_live(p_payload jsonb, p_deleted timestamptz, p_token text, p_kind text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_status text;
  v_confirm text;
begin
  if p_deleted is not null then
    return false;
  end if;
  if coalesce(p_payload->>'confirmToken', '') <> '' and p_payload->>'confirmToken' is distinct from p_token then
    return false;
  end if;
  if p_kind = 'visit' then
    v_status := coalesce(p_payload->>'status', '');
    if v_status = 'cancelled' then
      return false;
    end if;
    return v_status in ('awaiting', 'scheduled');
  end if;
  if p_kind = 'appointment' then
    v_status := coalesce(p_payload->>'status', '');
    v_confirm := coalesce(p_payload->>'confirmStatus', '');
    if v_status = 'cancelled' or v_confirm in ('no', 'cancelled') then
      return false;
    end if;
    if v_status <> '' and v_status not in ('awaiting', 'scheduled') then
      return false;
    end if;
    if v_confirm <> '' and v_confirm not in ('awaiting', 'yes') then
      return false;
    end if;
    -- Saved appointments from the current main frontend often have neither
    -- status nor confirmStatus. A present, non-deleted row is still confirmable.
    return true;
  end if;
  return false;
end;
$$;

revoke all on function household.confirmation_record_live(jsonb, timestamptz, text, text) from public, anon, authenticated;

create or replace function household.confirmation_visit_live(p_home_id uuid, p_visit_id text, p_token text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_found boolean := false;
  v_kind text;
  v_payload jsonb;
  v_deleted timestamptz;
begin
  for v_kind, v_payload, v_deleted in
    select kind, payload, deleted_at
    from household.records
    where home_id = p_home_id
      and record_id = p_visit_id
      and kind in ('visit', 'appointment')
  loop
    v_found := true;
    if household.confirmation_record_live(v_payload, v_deleted, p_token, v_kind) then
      return true;
    end if;
  end loop;
  -- No visit or appointment row yet: the token is waiting for homePush, not dead.
  -- Main and the PR both call settleConfirmations before the visit is saved.
  if not v_found then
    return true;
  end if;
  return false;
end;
$$;

revoke all on function household.confirmation_visit_live(uuid, text, text) from public, anon, authenticated;

create or replace function public.confirmation_preview(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row household.confirmations;
begin
  perform household.hit_limit('confirm-read:' || household.client_ip(), 120, interval '1 hour');
  select * into v_row from household.confirmations where token_hash = household.token_hash(p_token);
  if not found then
    return null;
  end if;
  if v_row.status = 'pending' and not household.confirmation_visit_live(v_row.home_id, v_row.visit_id, p_token) then
    return pg_catalog.jsonb_build_object('status', 'no', 'summary', v_row.summary, 'profile', null);
  end if;
  return pg_catalog.jsonb_build_object(
    'status', v_row.status,
    'summary', v_row.summary,
    'profile', case when v_row.status = 'yes' then v_row.profile else null end
  );
end;
$$;

create or replace function public.confirmation_yes(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row household.confirmations;
begin
  perform household.hit_limit('confirm-yes:' || household.client_ip(), 30, interval '1 hour');
  select * into v_row from household.confirmations where token_hash = household.token_hash(p_token);
  if not found then
    return null;
  end if;
  if v_row.status = 'pending' and not household.confirmation_visit_live(v_row.home_id, v_row.visit_id, p_token) then
    -- Persist no only when a saved visit or appointment is gone or cancelled.
    -- A missing row means the home has not pushed yet; leave the token pending.
    if exists (
      select 1
      from household.records
      where home_id = v_row.home_id
        and record_id = v_row.visit_id
        and kind in ('visit', 'appointment')
    ) then
      update household.confirmations
      set status = 'no', answered_at = pg_catalog.now()
      where token_hash = v_row.token_hash and status = 'pending';
    end if;
    return pg_catalog.jsonb_build_object('status', 'no', 'summary', v_row.summary, 'profile', null);
  end if;
  update household.confirmations
  set status = 'yes', answered_at = pg_catalog.now()
  where token_hash = household.token_hash(p_token)
    and status = 'pending'
  returning * into v_row;
  if not found then
    select * into v_row from household.confirmations where token_hash = household.token_hash(p_token);
  end if;
  if not found then
    return null;
  end if;
  return pg_catalog.jsonb_build_object('status', v_row.status, 'summary', v_row.summary, 'profile', v_row.profile);
end;
$$;

create or replace function public.confirmation_revoke(p_key text, p_visit_id text, p_home_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_home uuid;
  v_key_home uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if p_visit_id is null or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid confirmation';
  end if;
  if p_home_id is not null then
    v_home := p_home_id;
    if p_key is not null and p_key <> '' then
      select id into v_key_home from household.homes where key_hash = household.key_hash(p_key);
      if v_key_home is not null and v_key_home is distinct from v_home then
        raise exception 'not allowed';
      end if;
    end if;
    if not household.caller_is_home_admin(v_home) and household.caller_sp_id(v_home) is null then
      raise exception 'not allowed';
    end if;
  elsif p_key is not null and p_key <> '' then
    select id into v_home from household.homes where key_hash = household.key_hash(p_key);
    if v_home is not null then
      perform household.require_owner(v_home);
      if exists (
        select 1 from household.memberships
        where home_id = v_home and role = 'customer'
      ) and not household.caller_is_home_admin(v_home) then
        raise exception 'not allowed';
      end if;
    end if;
  end if;
  if v_home is null then
    raise exception 'home not found';
  end if;
  update household.confirmations
  set status = 'no', answered_at = pg_catalog.now()
  where home_id = v_home
    and visit_id = p_visit_id
    and status = 'pending';
end;
$$;

revoke all on function public.confirmation_revoke(text, text, uuid) from public, anon;
grant execute on function public.confirmation_revoke(text, text, uuid) to authenticated;

create or replace function public.update_home_message_proposal(p_home_id uuid, p_id text, p_proposal jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_sp text;
  v_row household.home_messages;
  v_from text;
  v_to text;
  v_kind text;
  v_customer boolean;
  v_provider boolean;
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
  select * into v_row from household.home_messages where home_id = p_home_id and id = p_id;
  if not found then
    raise exception 'invalid record id';
  end if;
  if v_row.proposal is null or jsonb_typeof(v_row.proposal) <> 'object' then
    raise exception 'not allowed';
  end if;
  if v_role = 'provider' and (v_sp is null or v_sp <> v_row.sp_id) then
    raise exception 'not allowed';
  end if;
  v_from := coalesce(v_row.proposal->>'status', '');
  v_to := coalesce(p_proposal->>'status', '');
  v_kind := coalesce(v_row.proposal->>'kind', '');
  if v_from in ('accepted', 'declined') then
    raise exception 'not allowed';
  end if;
  if v_kind = '' or coalesce(p_proposal->>'kind', '') is distinct from v_kind then
    raise exception 'not allowed';
  end if;
  if p_proposal ? 'slots' and jsonb_typeof(p_proposal->'slots') <> 'array' then
    raise exception 'invalid message';
  end if;
  if v_to = 'accepted' and (
    p_proposal->>'chosen' is null
    or jsonb_typeof(coalesce(p_proposal->'slots', v_row.proposal->'slots')) <> 'array'
  ) then
    raise exception 'not allowed';
  end if;
  -- visitId may be filled in on accept; it cannot be rewritten to a different visit.
  if coalesce(v_row.proposal->>'visitId', '') <> ''
     and coalesce(p_proposal->>'visitId', '') is distinct from coalesce(v_row.proposal->>'visitId', '') then
    raise exception 'not allowed';
  end if;
  v_customer := v_role in ('customer', 'co_owner');
  v_provider := v_role = 'provider';
  if v_provider then
    if not (
      (v_from = 'pending' and v_to in ('proposed', 'accepted', 'declined'))
      or (v_from = 'proposed' and v_to in ('proposed', 'declined'))
    ) then
      raise exception 'not allowed';
    end if;
  elsif v_customer then
    if not (
      (v_from = 'pending' and v_to = 'declined')
      or (v_from = 'proposed' and v_to in ('accepted', 'declined'))
    ) then
      raise exception 'not allowed';
    end if;
  else
    raise exception 'not allowed';
  end if;
  update household.home_messages
  set proposal = p_proposal
  where home_id = p_home_id and id = p_id;
end;
$$;

revoke all on function public.update_home_message_proposal(uuid, text, jsonb) from public, anon;
grant execute on function public.update_home_message_proposal(uuid, text, jsonb) to authenticated;
