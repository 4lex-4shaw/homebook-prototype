-- Provider notes stay with the owner. Trade tags are enforced when a note is not
-- pinned to named people. An empty provider list is owner-only.
-- Transfer waits for the recipient. The old transfer_home call no longer moves
-- a home. Address and membership probes do not say whether another person exists.

create or replace function household.note_visible_to_provider(p_payload jsonb, p_sp text, p_kind text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when pg_catalog.jsonb_typeof(p_payload -> 'providerIds') = 'array'
      and exists (
        select 1
        from pg_catalog.jsonb_array_elements_text(p_payload -> 'providerIds') as assigned(id)
        where assigned.id <> '' and assigned.id <> 'all'
      )
    then (p_payload -> 'providerIds') ? p_sp
    when pg_catalog.jsonb_typeof(p_payload -> 'providerIds') = 'array'
      and pg_catalog.jsonb_array_length(p_payload -> 'providerIds') = 0
    then false
    else pg_catalog.jsonb_typeof(p_payload -> 'audience') = 'array'
      and (
        (p_payload -> 'audience') ? 'all'
        or (p_payload -> 'audience') ? coalesce(p_kind, '')
      )
  end;
$$;

revoke all on function household.note_visible_to_provider(jsonb, text, text) from public, anon, authenticated;

comment on function household.note_visible_to_provider(jsonb, text, text) is
  'Named people win. ["all"] or a missing list uses the trade tags. An empty list stays with the owner.';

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
      when r.kind = 'note' and r.payload->>'deviceOnly' = 'true' then pg_catalog.jsonb_set(r.payload, '{body}', '""'::jsonb, true)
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
  'Returns this provider''s own rows. Owner notes, pay handles, and owner-only instructions are omitted. A note marked for every provider still has to match the trade tags.';

revoke all on function public.provider_pull(uuid) from public, anon;
grant execute on function public.provider_pull(uuid) to authenticated;

create or replace function public.thread_gate(p_home_id uuid, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_sp text;
  v_email text;
  v_sent timestamptz;
  v_error text;
  v_member boolean := false;
begin
  if v_uid is null then
    return pg_catalog.jsonb_build_object(
      'code', 'sign_in',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
    );
  end if;
  perform household.hit_limit('gate:' || v_uid::text, 600, interval '1 hour');
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;
  if v_role = 'provider' then
    if v_sp is not null and v_sp = p_sp_id then
      return pg_catalog.jsonb_build_object(
        'code', 'ok',
        'email', '',
        'email_error', '',
        'email_sent', true,
        'member', true
      );
    end if;
    return pg_catalog.jsonb_build_object(
      'code', 'not_allowed',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
    );
  end if;
  if v_role is distinct from 'customer' then
    return pg_catalog.jsonb_build_object(
      'code', 'not_allowed',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
    );
  end if;
  select lower(btrim(coalesce(r.payload->>'email', ''))) into v_email
  from household.records r
  where r.home_id = p_home_id
    and r.kind = 'provider'
    and r.record_id = p_sp_id
    and r.deleted_at is null;
  if v_email is null then
    return pg_catalog.jsonb_build_object(
      'code', 'failed',
      'email', '',
      'email_error', 'That provider is not on the server yet.',
      'email_sent', false,
      'member', false
    );
  end if;
  v_member := exists (
    select 1
    from household.memberships m
    where m.home_id = p_home_id and m.role = 'provider' and m.sp_id = p_sp_id
  );
  select i.email_sent_at, coalesce(i.email_error, '')
  into v_sent, v_error
  from household.invites i
  where i.home_id = p_home_id
    and (i.sp_id = p_sp_id or (v_email <> '' and i.email = v_email))
  order by i.email_sent_at desc nulls last
  limit 1;
  if v_email = '' and not v_member then
    return pg_catalog.jsonb_build_object(
      'code', 'no_email',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
    );
  end if;
  if v_member or v_sent is not null then
    return pg_catalog.jsonb_build_object(
      'code', 'ok',
      'email', v_email,
      'email_error', '',
      'email_sent', v_sent is not null,
      'member', v_member
    );
  end if;
  return pg_catalog.jsonb_build_object(
    'code', 'invite',
    'email', v_email,
    'email_error', coalesce(v_error, ''),
    'email_sent', false,
    'member', false
  );
end;
$$;

comment on function public.thread_gate(uuid, text) is
  'A caller who is not a member gets not_allowed whether or not the home has an owner.';

revoke all on function public.thread_gate(uuid, text) from public, anon;
grant execute on function public.thread_gate(uuid, text) to authenticated;

create or replace function public.find_home_by_address(
  p_line1 text,
  p_line2 text,
  p_city text,
  p_state text,
  p_zip text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('find-address:' || v_uid::text, 30, interval '1 hour');
  -- The lookup is intentionally unused. A signed-in caller cannot learn whether an address has an owner.
  perform p_line1, p_line2, p_city, p_state, p_zip;
  return pg_catalog.jsonb_build_object('exists_owned', false);
end;
$$;

comment on function public.find_home_by_address(text, text, text, text, text) is
  'Always reports exists_owned false. Starting a home is what records a request, and that reply does not say which happened.';

revoke all on function public.find_home_by_address(text, text, text, text, text) from public, anon;
grant execute on function public.find_home_by_address(text, text, text, text, text) to authenticated;

create or replace function public.request_join_home(
  p_line1 text,
  p_line2 text,
  p_city text,
  p_state text,
  p_zip text,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_key text;
  v_home uuid;
  v_note text := left(btrim(coalesce(p_note, '')), 500);
  v_address text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('join-request:' || v_uid::text, 20, interval '1 hour');
  v_key := household.address_key_from_parts(p_line1, p_line2, p_city, p_state, p_zip);
  v_home := household.owned_home_for_address(v_key);
  if v_home is null then
    return pg_catalog.jsonb_build_object('status', 'received');
  end if;
  if exists (
    select 1 from household.memberships
    where home_id = v_home and user_id = v_uid and role = 'customer'
  ) then
    return pg_catalog.jsonb_build_object('status', 'already_member');
  end if;
  v_address := household.submitted_address_text(p_line1, p_line2, p_city, p_state, p_zip);
  if exists (
    select 1 from household.home_join_requests
    where home_id = v_home and requester_id = v_uid and status = 'pending'
  ) then
    return pg_catalog.jsonb_build_object('status', 'received');
  end if;
  insert into household.home_join_requests (home_id, requester_id, note, status, submitted_address)
  values (v_home, v_uid, v_note, 'pending', v_address);
  return pg_catalog.jsonb_build_object('status', 'received');
end;
$$;

comment on function public.request_join_home(text, text, text, text, text, text) is
  'Stores a request when an owner exists. Owned and unowned addresses both return received, so the caller cannot tell which.';

revoke all on function public.request_join_home(text, text, text, text, text, text) from public, anon;
grant execute on function public.request_join_home(text, text, text, text, text, text) to authenticated;

create table if not exists household.home_transfers (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes (id) on delete cascade,
  from_user uuid not null references auth.users (id) on delete cascade,
  to_email text not null,
  to_user uuid references auth.users (id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default pg_catalog.now(),
  decided_at timestamptz,
  constraint home_transfers_status_check check (
    status = any (array['pending', 'accepted', 'cancelled']::text[])
  ),
  constraint home_transfers_email_check check (char_length(to_email) between 3 and 320)
);

create unique index if not exists home_transfers_one_pending
  on household.home_transfers (home_id)
  where status = 'pending';

create index if not exists home_transfers_recipient_idx
  on household.home_transfers (to_user, created_at desc)
  where status = 'pending';

create index if not exists home_transfers_email_idx
  on household.home_transfers (to_email, created_at desc)
  where status = 'pending';

alter table household.home_transfers enable row level security;
revoke all on household.home_transfers from public, anon, authenticated;

comment on table household.home_transfers is
  'A pending offer. Membership and the recovery key move only when the recipient accepts.';

create or replace function public.transfer_home(p_home_id uuid, p_new_owner_email text, p_requester uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform p_home_id, p_new_owner_email, p_requester;
  raise exception 'acceptance_required';
end;
$$;

comment on function public.transfer_home(uuid, text, uuid) is
  'Refuses an instant transfer. request_home_transfer stores the offer. accept_home_transfer moves the home after the recipient agrees. p_requester is ignored.';

revoke all on function public.transfer_home(uuid, text, uuid) from public, anon;
grant execute on function public.transfer_home(uuid, text, uuid) to authenticated;

create or replace function public.request_home_transfer(p_home_id uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_self text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_new uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('transfer:' || v_uid::text, 10, interval '1 hour');
  if p_home_id is null or not exists (
    select 1 from household.memberships
    where home_id = p_home_id and user_id = v_uid and role = 'customer'
  ) then
    raise exception 'not allowed';
  end if;
  if position('@' in v_email) < 2 or char_length(v_email) > 320 then
    raise exception 'invalid email';
  end if;
  if v_email = v_self then
    raise exception 'not allowed';
  end if;
  select id into v_new from auth.users where lower(email) = v_email;
  if v_new is not null and exists (
    select 1 from household.memberships
    where home_id = p_home_id and user_id = v_new and role = 'provider'
  ) then
    raise exception 'recipient_is_provider';
  end if;
  if v_new is not null and exists (
    select 1 from household.memberships
    where home_id = p_home_id and user_id = v_new and role = 'customer'
  ) then
    raise exception 'not allowed';
  end if;
  update household.home_transfers
  set status = 'cancelled', decided_at = pg_catalog.now()
  where home_id = p_home_id and status = 'pending';
  insert into household.home_transfers (home_id, from_user, to_email, to_user, status)
  values (p_home_id, v_uid, v_email, v_new, 'pending');
  return pg_catalog.jsonb_build_object('status', 'pending');
end;
$$;

comment on function public.request_home_transfer(uuid, text) is
  'Stores a pending offer and does not change membership or the recovery key. The same pending status is returned whether or not the email already has an account. A provider of this home is refused before the insert.';

revoke all on function public.request_home_transfer(uuid, text) from public, anon;
grant execute on function public.request_home_transfer(uuid, text) to authenticated;

create or replace function public.my_transfer_offers()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('transfer-offers:' || v_uid::text, 120, interval '1 hour');
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', t.id,
      'home_id', t.home_id,
      'home_name', h.name,
      'email', t.to_email,
      'created_at', t.created_at
    ) order by t.created_at desc)
    from household.home_transfers t
    join household.homes h on h.id = t.home_id
    where t.status = 'pending'
      and (
        t.to_user = v_uid
        or (t.to_user is null and v_email <> '' and t.to_email = v_email)
      )
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.my_transfer_offers() from public, anon;
grant execute on function public.my_transfer_offers() to authenticated;

create or replace function public.my_outgoing_transfers(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('transfer-out:' || v_uid::text, 120, interval '1 hour');
  if p_home_id is null or not exists (
    select 1 from household.memberships
    where home_id = p_home_id and user_id = v_uid and role = 'customer'
  ) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', t.id,
      'home_id', t.home_id,
      'email', t.to_email,
      'created_at', t.created_at
    ) order by t.created_at desc)
    from household.home_transfers t
    where t.home_id = p_home_id and t.from_user = v_uid and t.status = 'pending'
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.my_outgoing_transfers(uuid) from public, anon;
grant execute on function public.my_outgoing_transfers(uuid) to authenticated;

create or replace function public.cancel_home_transfer(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_updated int;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('transfer-cancel:' || v_uid::text, 20, interval '1 hour');
  update household.home_transfers
  set status = 'cancelled', decided_at = pg_catalog.now()
  where id = p_id and from_user = v_uid and status = 'pending';
  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'request not found';
  end if;
end;
$$;

revoke all on function public.cancel_home_transfer(uuid) from public, anon;
grant execute on function public.cancel_home_transfer(uuid) to authenticated;

create or replace function public.accept_home_transfer(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_row household.home_transfers;
  v_key text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('transfer-accept:' || v_uid::text, 10, interval '1 hour');
  select * into v_row
  from household.home_transfers
  where id = p_id
    and status = 'pending'
    and (
      to_user = v_uid
      or (to_user is null and v_email <> '' and to_email = v_email)
    );
  if not found then
    raise exception 'request not found';
  end if;
  if not exists (
    select 1 from household.memberships
    where home_id = v_row.home_id and user_id = v_row.from_user and role = 'customer'
  ) then
    raise exception 'request not found';
  end if;
  if exists (
    select 1 from household.memberships
    where home_id = v_row.home_id and user_id = v_uid and role = 'provider'
  ) then
    raise exception 'recipient_is_provider';
  end if;
  v_key := rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/', '-_'), '=');
  update household.homes
  set key_hash = household.key_hash(v_key)
  where id = v_row.home_id;
  insert into household.home_keys (home_id, recovery_key, sealed)
  values (v_row.home_id, '', extensions.pgp_sym_encrypt(v_key, household.recovery_secret()))
  on conflict (home_id) do update
    set recovery_key = '', sealed = excluded.sealed;
  insert into household.memberships (home_id, user_id, role)
  values (v_row.home_id, v_uid, 'customer')
  on conflict (home_id, user_id) do nothing;
  delete from household.memberships
  where home_id = v_row.home_id and user_id = v_row.from_user and role = 'customer';
  update household.home_transfers
  set status = 'accepted', to_user = v_uid, decided_at = pg_catalog.now()
  where id = v_row.id;
end;
$$;

comment on function public.accept_home_transfer(uuid) is
  'The recipient becomes the customer and the sender stops being one. The recovery key rotates. A provider membership on this home is refused before any write. The one-owned-address trigger still applies.';

revoke all on function public.accept_home_transfer(uuid) from public, anon;
grant execute on function public.accept_home_transfer(uuid) to authenticated;

notify pgrst, 'reload schema';
