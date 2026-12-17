-- An approved address request is household access, not a second owner.
-- Only is_owner can read the recovery key, delete the home, transfer it, or
-- approve another member. post_home_message refuses a thread that does not
-- belong to that provider, and bodies that are only whitespace.
-- Apply after 20261217180000_privacy_notes_and_transfer.sql.

alter table household.memberships
  add column if not exists is_owner boolean not null default false;

update household.memberships m
set is_owner = true
from (
  select distinct on (home_id) home_id, user_id
  from household.memberships
  where role = 'customer'
  order by home_id, created_at, user_id
) first
where m.home_id = first.home_id
  and m.user_id = first.user_id
  and m.role = 'customer';

alter table household.memberships
  drop constraint if exists memberships_owner_customer;

alter table household.memberships
  add constraint memberships_owner_customer check (is_owner = false or role = 'customer');

create unique index if not exists memberships_one_owner
  on household.memberships (home_id)
  where is_owner;

comment on column household.memberships.is_owner is
  'The account that claimed or accepted the home. Other customers can use the home and cannot read the recovery key, delete it, or transfer it.';

create or replace function household.assign_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role is distinct from 'customer' then
    new.is_owner := false;
    return new;
  end if;
  if new.is_owner then
    return new;
  end if;
  if not exists (
    select 1 from household.memberships
    where home_id = new.home_id
      and role = 'customer'
      and is_owner
      and user_id is distinct from new.user_id
  ) then
    new.is_owner := true;
  end if;
  return new;
end;
$$;

revoke all on function household.assign_owner() from public, anon, authenticated;

drop trigger if exists memberships_assign_owner on household.memberships;
create trigger memberships_assign_owner
  before insert on household.memberships
  for each row
  execute function household.assign_owner();

create or replace function household.caller_is_owner(p_home uuid)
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
      and user_id = auth.uid()
      and role = 'customer'
      and is_owner
  );
$$;

revoke all on function household.caller_is_owner(uuid) from public, anon, authenticated;

create or replace function household.address_is_owned(p_key text, p_except uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_key, '') <> '' and exists (
    select 1
    from household.homes h
    join household.memberships m on m.home_id = h.id and m.role = 'customer' and m.is_owner
    where h.address_key = p_key
      and (p_except is null or h.id <> p_except)
  );
$$;

revoke all on function household.address_is_owned(text, uuid) from public, anon, authenticated;

create or replace function household.owned_home_for_address(p_key text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select h.id
  from household.homes h
  join household.memberships m on m.home_id = h.id and m.role = 'customer' and m.is_owner
  where h.address_key = p_key
    and coalesce(p_key, '') <> ''
  order by m.created_at
  limit 1;
$$;

revoke all on function household.owned_home_for_address(text) from public, anon, authenticated;

create or replace function public.my_homes()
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

revoke all on function public.my_homes() from public, anon;
grant execute on function public.my_homes() to authenticated;

comment on function public.my_homes() is
  'Household members are customers with is_owner false and a null recovery key. Only the owner receives the key.';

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
    where home_id = p_home_id and user_id = v_uid and role = 'customer' and is_owner = false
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

comment on function public.member_pull(uuid) is
  'Full household rows for an approved member. Does not return the recovery key and does not accept writes.';

revoke all on function public.member_pull(uuid) from public, anon;
grant execute on function public.member_pull(uuid) to authenticated;

create or replace function public.home_delete(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform household.hit_limit('delete:' || household.client_ip(), 30, interval '1 hour');
  select id into v_id from household.homes where key_hash = household.key_hash(p_key) for update;
  if not found then
    raise exception 'home not found';
  end if;
  perform household.require_owner(v_id);
  if exists (
    select 1 from household.memberships where home_id = v_id and role = 'customer'
  ) and not household.caller_is_owner(v_id) then
    raise exception 'not allowed';
  end if;
  delete from household.homes where id = v_id;
  update household.stats
  set
    home_count = (select count(*) from household.homes),
    payload_bytes = (
      select coalesce(sum(pg_catalog.octet_length(payload::text)), 0) from household.records
    ) + (
      select coalesce(sum(pg_catalog.octet_length(body)), 0) from household.home_messages
    )
  where id;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.home_delete(text) from public;
grant execute on function public.home_delete(text) to anon, authenticated;

comment on function public.home_delete(text) is
  'Deletes a home. A claimed home can be deleted only by the owner, even if another member has the recovery key.';

create or replace function public.list_join_requests(p_home_id uuid)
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
  perform household.hit_limit('list-joins:' || v_uid::text, 120, interval '1 hour');
  if p_home_id is null or not household.caller_is_owner(p_home_id) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', r.id,
      'status', r.status,
      'note', r.note,
      'created_at', r.created_at,
      'email', u.email
    ) order by r.created_at desc)
    from household.home_join_requests r
    join auth.users u on u.id = r.requester_id
    where r.home_id = p_home_id
      and r.status = 'pending'
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_join_requests(uuid) from public, anon;
grant execute on function public.list_join_requests(uuid) to authenticated;

create or replace function public.approve_join_request(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.home_join_requests;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('decide-join:' || v_uid::text, 30, interval '1 hour');
  select * into v_row from household.home_join_requests where id = p_id and status = 'pending';
  if not found then
    raise exception 'request not found';
  end if;
  if not household.caller_is_owner(v_row.home_id) then
    raise exception 'not allowed';
  end if;
  insert into household.memberships (home_id, user_id, role, is_owner)
  values (v_row.home_id, v_row.requester_id, 'customer', false)
  on conflict (home_id, user_id) do update
    set role = 'customer', sp_id = null, is_owner = false
    where household.memberships.role = 'provider';
  update household.home_join_requests
  set status = 'approved', decided_at = pg_catalog.now(), decided_by = v_uid
  where id = p_id;
end;
$$;

comment on function public.approve_join_request(uuid) is
  'Adds a customer who is not an owner. my_homes leaves recovery_key null. The owner can remove them later.';

revoke all on function public.approve_join_request(uuid) from public, anon;
grant execute on function public.approve_join_request(uuid) to authenticated;

create or replace function public.deny_join_request(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('decide-join:' || v_uid::text, 30, interval '1 hour');
  select home_id into v_home
  from household.home_join_requests
  where id = p_id and status = 'pending';
  if v_home is null then
    raise exception 'request not found';
  end if;
  if not household.caller_is_owner(v_home) then
    raise exception 'not allowed';
  end if;
  update household.home_join_requests
  set status = 'denied', decided_at = pg_catalog.now(), decided_by = v_uid
  where id = p_id;
end;
$$;

revoke all on function public.deny_join_request(uuid) from public, anon;
grant execute on function public.deny_join_request(uuid) to authenticated;

create or replace function public.list_home_members(p_home_id uuid)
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
  perform household.hit_limit('members:' || v_uid::text, 120, interval '1 hour');
  if p_home_id is null or not household.caller_is_owner(p_home_id) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'user_id', m.user_id,
      'email', u.email,
      'is_owner', m.is_owner,
      'created_at', m.created_at
    ) order by m.is_owner desc, m.created_at)
    from household.memberships m
    join auth.users u on u.id = m.user_id
    where m.home_id = p_home_id and m.role = 'customer'
  ), '[]'::jsonb);
end;
$$;

comment on function public.list_home_members(uuid) is
  'Customer members for the owner. Emails are not returned to other members.';

revoke all on function public.list_home_members(uuid) from public, anon;
grant execute on function public.list_home_members(uuid) to authenticated;

create or replace function public.remove_home_member(p_home_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_removed int;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('remove-member:' || v_uid::text, 30, interval '1 hour');
  if p_home_id is null or p_user_id is null or p_user_id = v_uid or not household.caller_is_owner(p_home_id) then
    raise exception 'not allowed';
  end if;
  delete from household.memberships
  where home_id = p_home_id
    and user_id = p_user_id
    and role = 'customer'
    and is_owner = false;
  get diagnostics v_removed = row_count;
  if v_removed = 0 then
    raise exception 'not allowed';
  end if;
  update household.home_transfers
  set status = 'cancelled', decided_at = pg_catalog.now()
  where home_id = p_home_id and from_user = p_user_id and status = 'pending';
end;
$$;

comment on function public.remove_home_member(uuid, uuid) is
  'The owner removes another customer. The owner membership and provider rows stay.';

revoke all on function public.remove_home_member(uuid, uuid) from public, anon;
grant execute on function public.remove_home_member(uuid, uuid) to authenticated;

create or replace function household.transfer_email_ok(p_email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select char_length(p_email) between 3 and 320
    and position('..' in p_email) = 0
    and p_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$';
$$;

revoke all on function household.transfer_email_ok(text) from public, anon, authenticated;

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
  if p_home_id is null or not household.caller_is_owner(p_home_id) then
    raise exception 'not allowed';
  end if;
  if not household.transfer_email_ok(v_email) then
    raise exception 'invalid email' using errcode = '22023';
  end if;
  if v_email = v_self then
    raise exception 'already_owner' using errcode = '22023';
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
  'Owner only. A bad email raises invalid email before insert, so the check constraint cannot leak the row. Transferring to yourself raises already_owner.';

revoke all on function public.request_home_transfer(uuid, text) from public, anon;
grant execute on function public.request_home_transfer(uuid, text) to authenticated;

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
  if p_home_id is null or not household.caller_is_owner(p_home_id) then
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
    where t.home_id = p_home_id and t.status = 'pending'
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.my_outgoing_transfers(uuid) from public, anon;
grant execute on function public.my_outgoing_transfers(uuid) to authenticated;

comment on function public.my_outgoing_transfers(uuid) is
  'Every pending transfer for a home the caller owns, including one started by someone else.';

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
  update household.home_transfers t
  set status = 'cancelled', decided_at = pg_catalog.now()
  where t.id = p_id
    and t.status = 'pending'
    and household.caller_is_owner(t.home_id);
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
    where home_id = v_row.home_id and user_id = v_row.from_user and role = 'customer' and is_owner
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
  update household.memberships
  set is_owner = false
  where home_id = v_row.home_id and is_owner and user_id <> v_uid;
  insert into household.memberships (home_id, user_id, role, is_owner)
  values (v_row.home_id, v_uid, 'customer', true)
  on conflict (home_id, user_id) do update
    set role = 'customer', sp_id = null, is_owner = true
    where household.memberships.user_id = v_uid;
  delete from household.memberships
  where home_id = v_row.home_id and user_id = v_row.from_user and user_id <> v_uid and role = 'customer';
  update household.home_transfers
  set status = 'accepted', to_user = v_uid, decided_at = pg_catalog.now()
  where id = v_row.id;
end;
$$;

comment on function public.accept_home_transfer(uuid) is
  'The recipient becomes the only owner. The previous owner membership is removed and the recovery key rotates.';

create or replace function public.post_home_message(
  p_key text,
  p_id text,
  p_thread_id text,
  p_sp_id text,
  p_role text,
  p_body text,
  p_home_id uuid default null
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
  v_sp text;
  v_body text;
  v_email text;
  v_added integer;
  v_home_bytes bigint;
  v_global bigint;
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
  if v_role = 'customer' and not exists (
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
  insert into household.home_messages (home_id, id, thread_id, sp_id, author_role, author_user_id, body)
  values (v_home, p_id, p_thread_id, p_sp_id, v_role, v_uid, v_body)
  on conflict (home_id, id) do nothing;
  get diagnostics v_added = row_count;
  if v_added > 0 then
    update household.stats
    set payload_bytes = payload_bytes + pg_catalog.octet_length(v_body)
    where id;
  end if;
end;
$$;

comment on function public.post_home_message(text, text, text, text, text, text, uuid) is
  'Posts as the caller membership role. p_role is ignored. The thread id must be thread- plus the provider id. Whitespace-only bodies are refused. p_role is ignored so a provider cannot write as the customer.';

revoke all on function public.post_home_message(text, text, text, text, text, text, uuid) from public;
grant execute on function public.post_home_message(text, text, text, text, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';
