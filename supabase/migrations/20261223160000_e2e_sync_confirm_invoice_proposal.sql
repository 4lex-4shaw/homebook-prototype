-- E2E fixes: revoke stale visit confirmations, sync booking proposals,
-- let providers save invoices and their own payout profile.
-- Additive only. Apply after 20261222211000_chat_author_display_names.sql.

alter table household.home_messages add column if not exists proposal jsonb;

create or replace function household.confirmation_visit_live(p_home_id uuid, p_visit_id text, p_token text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payload jsonb;
  v_deleted timestamptz;
begin
  select payload, deleted_at into v_payload, v_deleted
  from household.records
  where home_id = p_home_id and kind = 'visit' and record_id = p_visit_id;
  if not found or v_deleted is not null then
    return false;
  end if;
  if coalesce(v_payload->>'status', '') = 'cancelled' then
    return false;
  end if;
  if coalesce(v_payload->>'confirmToken', '') <> '' and v_payload->>'confirmToken' is distinct from p_token then
    return false;
  end if;
  if coalesce(v_payload->>'status', '') not in ('awaiting', 'scheduled') then
    return false;
  end if;
  return true;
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
    update household.confirmations
    set status = 'no', answered_at = pg_catalog.now()
    where token_hash = v_row.token_hash and status = 'pending';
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
begin
  if p_visit_id is null or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid confirmation';
  end if;
  if p_home_id is not null then
    v_home := p_home_id;
    if auth.uid() is null then
      raise exception 'sign in first';
    end if;
    if not household.caller_is_home_admin(v_home) and household.caller_sp_id(v_home) is null then
      raise exception 'not allowed';
    end if;
  elsif p_key is not null and p_key <> '' then
    select id into v_home from household.homes where key_hash = household.key_hash(p_key);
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

revoke all on function public.confirmation_revoke(text, text, uuid) from public;
grant execute on function public.confirmation_revoke(text, text, uuid) to anon, authenticated;

drop function if exists public.post_home_message(text, text, text, text, text, text, uuid, text, jsonb);

create or replace function public.post_home_message(
  p_key text,
  p_id text,
  p_thread_id text,
  p_sp_id text,
  p_role text,
  p_body text,
  p_home_id uuid default null,
  p_kind text default null,
  p_media jsonb default null,
  p_proposal jsonb default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
  v_role text;
  v_author_role text;
  v_sp text;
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
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = v_home and user_id = v_uid;
  if v_role is null then
    raise exception 'not a member';
  end if;
  if v_role = 'provider' and (v_sp is null or v_sp <> p_sp_id) then
    raise exception 'not allowed';
  end if;
  v_author_role := case when v_role = 'co_owner' then 'customer' else v_role end;
  if v_role in ('customer', 'co_owner') and not exists (
    select 1
    from household.memberships m
    where m.home_id = v_home and m.role = 'provider' and m.sp_id = p_sp_id
  ) then
    select lower(btrim(coalesce(r.payload->>'email', ''))) into v_email
    from household.records r
    where r.home_id = v_home
      and r.kind = 'provider'
      and r.record_id = p_sp_id
      and r.deleted_at is null;
    if v_email is null then
      raise exception 'provider not found';
    end if;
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
$$;

revoke all on function public.post_home_message(text, text, text, text, text, text, uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.post_home_message(text, text, text, text, text, text, uuid, text, jsonb, jsonb) to authenticated;

create or replace function public.list_home_messages(p_key text default null, p_home_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
  v_role text;
  v_sp text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('list-messages:' || v_uid::text, 600, interval '1 hour');
  if p_home_id is not null then
    v_home := p_home_id;
  elsif p_key is not null and p_key <> '' then
    select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  end if;
  if v_home is null then
    raise exception 'home not found';
  end if;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = v_home and user_id = v_uid;
  if v_role is null then
    raise exception 'not a member';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', m.id,
      'threadId', m.thread_id,
      'spId', m.sp_id,
      'from', m.author_role,
      'authorUserId', m.author_user_id,
      'authorName', case
        when m.author_role = 'provider' then coalesce(
          household.public_display_name((
            select r.payload->>'name'
            from household.records r
            where r.home_id = m.home_id
              and r.kind = 'provider'
              and r.record_id = m.sp_id
              and r.deleted_at is null
          )),
          'Provider'
        )
        else coalesce(
          household.public_display_name((
            select inv.helper_name
            from household.magic_invites inv
            where inv.home_id = m.home_id
              and inv.accepted_by = m.author_user_id
              and inv.role_label = 'co_owner'
            order by inv.accepted_at desc nulls last
            limit 1
          )),
          household.public_display_name((
            select coalesce(
              u.raw_user_meta_data->>'full_name',
              u.raw_user_meta_data->>'name',
              u.raw_user_meta_data->>'display_name'
            )
            from auth.users u
            where u.id = m.author_user_id
          )),
          case
            when exists (
              select 1
              from household.memberships owner_row
              where owner_row.home_id = m.home_id
                and owner_row.user_id = m.author_user_id
                and owner_row.role = 'co_owner'
            ) then 'Co-owner'
            else 'Homeowner'
          end
        )
      end,
      'body', m.body,
      'createdAt', m.created_at,
      'kind', m.kind,
      'media', m.media,
      'proposal', m.proposal
    ) order by m.created_at)
    from household.home_messages m
    where m.home_id = v_home
      and (v_role in ('customer', 'co_owner') or m.sp_id = v_sp)
  ), '[]'::jsonb);
end;
$$;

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
  if v_role = 'provider' and (v_sp is null or v_sp <> v_row.sp_id) then
    raise exception 'not allowed';
  end if;
  update household.home_messages
  set proposal = p_proposal
  where home_id = p_home_id and id = p_id;
end;
$$;

revoke all on function public.update_home_message_proposal(uuid, text, jsonb) from public, anon;
grant execute on function public.update_home_message_proposal(uuid, text, jsonb) to authenticated;

create or replace function public.provider_invoice_save(p_home_id uuid, p_invoice jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text := p_invoice->>'id';
  v_sp text;
  v_caller text;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid record id';
  end if;
  v_caller := household.caller_sp_id(p_home_id);
  v_sp := coalesce(p_invoice->>'spId', '');
  if v_caller is null and not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if v_caller is not null and v_sp is distinct from v_caller then
    raise exception 'not allowed';
  end if;
  insert into household.records (home_id, kind, record_id, payload, updated_at, deleted_at)
  values (
    p_home_id,
    'note',
    v_id,
    p_invoice || jsonb_build_object(
      'recordType', 'invoice',
      'title', 'Invoice ' || v_id,
      'body', coalesce(p_invoice->>'status', 'draft'),
      'category', 'general',
      'audience', '["all"]'::jsonb,
      'images', '[]'::jsonb,
      'updatedAt', now()
    ),
    now(),
    null
  )
  on conflict (home_id, kind, record_id) do update
    set payload = excluded.payload,
        updated_at = now(),
        deleted_at = null;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.provider_invoice_save(uuid, jsonb) from public, anon;
grant execute on function public.provider_invoice_save(uuid, jsonb) to authenticated;

create or replace function public.provider_profile_save(p_home_id uuid, p_profile jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sp text;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  v_sp := household.caller_sp_id(p_home_id);
  if v_sp is null then
    raise exception 'not allowed';
  end if;
  select payload into v_existing
  from household.records
  where home_id = p_home_id and kind = 'provider' and record_id = v_sp and deleted_at is null;
  if v_existing is null then
    raise exception 'provider not found';
  end if;
  update household.records
  set payload = v_existing || jsonb_build_object(
        'phone', coalesce(p_profile->>'phone', v_existing->>'phone'),
        'venmo', coalesce(p_profile->>'venmo', v_existing->>'venmo'),
        'zelle', coalesce(p_profile->>'zelle', v_existing->>'zelle'),
        'email', coalesce(p_profile->>'email', v_existing->>'email'),
        'updatedAt', now()
      ),
      updated_at = now()
  where home_id = p_home_id and kind = 'provider' and record_id = v_sp;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.provider_profile_save(uuid, jsonb) from public, anon;
grant execute on function public.provider_profile_save(uuid, jsonb) to authenticated;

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
