-- One new owned home per normalized address. A typed address never opens a home.
-- Apply after 20261216011604_message_read.sql.
-- Homes that already share an address_key stay valid. Sync and re-claim of a
-- home you already own do not raise. A new customer membership is refused
-- only when it would own one more home at a key that is already owned.
-- Message history and provider threads stay on the home id across a transfer.
-- The recovery key is rotated on transfer so the previous owner cannot open it.

create or replace function household.normalize_address(p_address text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(regexp_replace(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              regexp_replace(
                regexp_replace(
                  regexp_replace(
                    btrim(regexp_replace(
                      regexp_replace(
                        regexp_replace(lower(coalesce(p_address, '')), '#', ' apt ', 'g'),
                        '[^a-z0-9]+', ' ', 'g'
                      ),
                      '\s+', ' ', 'g'
                    )),
                    '\m(street|st)\M', 'st', 'g'
                  ),
                  '\m(avenue|ave)\M', 'ave', 'g'
                ),
                '\m(road|rd)\M', 'rd', 'g'
              ),
              '\m(drive|dr)\M', 'dr', 'g'
            ),
            '\m(lane|ln)\M', 'ln', 'g'
          ),
          '\m(boulevard|blvd)\M', 'blvd', 'g'
        ),
        '\m(court|ct)\M', 'ct', 'g'
      ),
      '\m(apartment|apt)\M', 'apt', 'g'
    ),
    '\m(suite|ste)\M', 'ste', 'g'
  ));
$$;

comment on function household.normalize_address(text) is
  'Lowercase, trim, collapse spaces, and fold USPS street and unit words. Empty stays empty. unit is already canonical.';

revoke all on function household.normalize_address(text) from public, anon, authenticated;

alter table household.homes
  add column if not exists address_key text
  generated always as (household.normalize_address(address)) stored;

create index if not exists homes_address_key_idx
  on household.homes (address_key)
  where address_key <> '';

comment on column household.homes.address_key is
  'Normalized postal address. A new customer ownership is refused when another home already has a customer at this key. Rows that already share a key stay valid. Enforced in functions, not a cross-table unique index.';

create table if not exists household.home_join_requests (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes (id) on delete cascade,
  requester_id uuid not null references auth.users (id) on delete cascade,
  note text not null default '',
  status text not null default 'pending',
  created_at timestamptz not null default pg_catalog.now(),
  decided_at timestamptz,
  decided_by uuid,
  constraint home_join_requests_status_check check (
    status = any (array['pending', 'approved', 'denied', 'cancelled']::text[])
  ),
  constraint home_join_requests_note_check check (char_length(note) <= 500)
);

create unique index if not exists home_join_requests_one_pending
  on household.home_join_requests (home_id, requester_id)
  where status = 'pending';

create index if not exists home_join_requests_home_idx
  on household.home_join_requests (home_id, created_at desc);

alter table household.home_join_requests enable row level security;
revoke all on household.home_join_requests from public, anon, authenticated;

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
    join household.memberships m on m.home_id = h.id and m.role = 'customer'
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
  join household.memberships m on m.home_id = h.id and m.role = 'customer'
  where h.address_key = p_key
    and coalesce(p_key, '') <> ''
  order by m.created_at
  limit 1;
$$;

revoke all on function household.owned_home_for_address(text) from public, anon, authenticated;

create or replace function household.require_owner(p_home uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from household.memberships
    where home_id = p_home and role = 'customer'
  ) then
    return;
  end if;
  if auth.uid() is null or not exists (
    select 1 from household.memberships
    where home_id = p_home and user_id = auth.uid() and role = 'customer'
  ) then
    raise exception 'home_claimed';
  end if;
end;
$$;

revoke all on function household.require_owner(uuid) from public, anon, authenticated;

create or replace function household.address_key_from_parts(
  p_line1 text,
  p_line2 text,
  p_city text,
  p_state text,
  p_zip text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select household.normalize_address(
    concat_ws(
      ', ',
      nullif(btrim(regexp_replace(concat_ws(', ', nullif(btrim(coalesce(p_line1, '')), ''), nullif(btrim(coalesce(p_line2, '')), '')), '\s+', ' ', 'g')), ''),
      nullif(btrim(regexp_replace(
        concat_ws(
          ', ',
          nullif(btrim(coalesce(p_city, '')), ''),
          nullif(btrim(concat_ws(' ', nullif(upper(btrim(coalesce(p_state, ''))), ''), nullif(btrim(coalesce(p_zip, '')), ''))), '')
        ),
        '\s+', ' ', 'g'
      )), '')
    )
  );
$$;

revoke all on function household.address_key_from_parts(text, text, text, text, text) from public, anon, authenticated;

create or replace function public.home_create(p_key text, p_name text, p_address text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_home household.homes;
  v_name text;
  v_address text;
  v_count integer;
begin
  v_hash := household.key_hash(p_key);
  select * into v_home from household.homes where key_hash = v_hash;
  if found then
    perform household.require_owner(v_home.id);
    return pg_catalog.jsonb_build_object(
      'id', v_home.id,
      'name', v_home.name,
      'address', v_home.address,
      'phone', v_home.phone,
      'updated_at', v_home.updated_at
    );
  end if;

  perform household.hit_limit('create:global', 240, interval '1 hour');
  perform household.hit_limit('create:' || household.client_ip(), 40, interval '1 hour');

  v_name := left(btrim(coalesce(p_name, '')), 120);
  v_address := left(btrim(coalesce(p_address, '')), 240);
  if v_name = '' and v_address = '' then
    raise exception 'name or address required';
  end if;
  if v_name = '' then
    v_name := left(v_address, 120);
  end if;
  if household.address_is_owned(household.normalize_address(v_address), null::uuid) then
    raise exception 'address_owned';
  end if;

  select home_count into v_count from household.stats where id for update;
  if coalesce(v_count, 0) >= 4000 then
    raise exception 'storage is full';
  end if;

  insert into household.homes (key_hash, name, address)
  values (v_hash, v_name, v_address)
  returning * into v_home;

  update household.stats
  set home_count = home_count + 1
  where id;

  return pg_catalog.jsonb_build_object(
    'id', v_home.id,
    'name', v_home.name,
    'address', v_home.address,
    'phone', v_home.phone,
    'updated_at', v_home.updated_at
  );
end;
$$;

revoke all on function public.home_create(text, text, text) from public;
grant execute on function public.home_create(text, text, text) to anon, authenticated;

create or replace function public.claim_home(p_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_home_id uuid;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('claim:' || v_uid::text, 30, interval '1 hour');
  select id into v_home_id
  from household.homes
  where key_hash = household.key_hash(p_key);
  if v_home_id is null then
    raise exception 'home not found';
  end if;
  if not exists (
    select 1 from household.memberships
    where home_id = v_home_id and user_id = v_uid and role = 'customer'
  ) then
    if exists (
      select 1 from household.memberships
      where home_id = v_home_id and role = 'customer'
    ) then
      raise exception 'this home already belongs to an account';
    end if;
    if exists (
      select 1 from household.memberships
      where home_id = v_home_id and user_id = v_uid and role = 'provider'
    ) then
      raise exception 'not allowed';
    end if;
    if household.address_is_owned((select address_key from household.homes where id = v_home_id), v_home_id) then
      raise exception 'address_owned';
    end if;
  end if;
  insert into household.memberships (home_id, user_id, role)
  values (v_home_id, v_uid, 'customer')
  on conflict (home_id, user_id) do nothing;
  insert into household.home_keys (home_id, recovery_key, sealed)
  values (
    v_home_id,
    '',
    extensions.pgp_sym_encrypt(p_key, household.recovery_secret())
  )
  on conflict (home_id) do update
    set
      sealed = coalesce(household.home_keys.sealed, excluded.sealed),
      recovery_key = ''
    where household.home_keys.sealed is null;
  return v_home_id;
end;
$$;

revoke all on function public.claim_home(text) from public, anon;
grant execute on function public.claim_home(text) to authenticated;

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
  v_key text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('find-address:' || v_uid::text, 30, interval '1 hour');
  v_key := household.address_key_from_parts(p_line1, p_line2, p_city, p_state, p_zip);
  return pg_catalog.jsonb_build_object(
    'exists_owned', household.address_is_owned(v_key, null::uuid)
  );
end;
$$;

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
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('join-request:' || v_uid::text, 20, interval '1 hour');
  v_key := household.address_key_from_parts(p_line1, p_line2, p_city, p_state, p_zip);
  v_home := household.owned_home_for_address(v_key);
  if v_home is null then
    raise exception 'address_not_owned';
  end if;
  if exists (
    select 1 from household.memberships
    where home_id = v_home and user_id = v_uid and role = 'customer'
  ) then
    return pg_catalog.jsonb_build_object('status', 'already_member');
  end if;
  if exists (
    select 1 from household.home_join_requests
    where home_id = v_home and requester_id = v_uid and status = 'pending'
  ) then
    return pg_catalog.jsonb_build_object('status', 'already_pending');
  end if;
  insert into household.home_join_requests (home_id, requester_id, note, status)
  values (v_home, v_uid, v_note, 'pending');
  return pg_catalog.jsonb_build_object('status', 'pending');
end;
$$;

comment on function public.request_join_home(text, text, text, text, text, text) is
  'Stores a pending request. A provider of the home is not promoted. Approval is a separate customer action.';

revoke all on function public.request_join_home(text, text, text, text, text, text) from public, anon;
grant execute on function public.request_join_home(text, text, text, text, text, text) to authenticated;

create or replace function public.my_join_requests()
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
  perform household.hit_limit('my-joins:' || v_uid::text, 120, interval '1 hour');
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', r.id,
      'status', r.status,
      'note', r.note,
      'created_at', r.created_at,
      'decided_at', r.decided_at
    ) order by r.created_at desc)
    from household.home_join_requests r
    where r.requester_id = v_uid
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.my_join_requests() from public, anon;
grant execute on function public.my_join_requests() to authenticated;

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
  if p_home_id is null or not exists (
    select 1 from household.memberships
    where home_id = p_home_id and user_id = v_uid and role = 'customer'
  ) then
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
  if not exists (
    select 1 from household.memberships
    where home_id = v_row.home_id and user_id = v_uid and role = 'customer'
  ) then
    raise exception 'not allowed';
  end if;
  insert into household.memberships (home_id, user_id, role)
  values (v_row.home_id, v_row.requester_id, 'customer')
  on conflict (home_id, user_id) do update
    set role = 'customer', sp_id = null
    where household.memberships.role = 'provider';
  update household.home_join_requests
  set status = 'approved', decided_at = pg_catalog.now(), decided_by = v_uid
  where id = p_id;
end;
$$;

comment on function public.approve_join_request(uuid) is
  'Adds a customer membership. The sealed recovery key already on the home is revealed by my_homes. A provider who is approved becomes a customer and loses the provider-only limit on this home.';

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
  if not exists (
    select 1 from household.memberships
    where home_id = v_home and user_id = v_uid and role = 'customer'
  ) then
    raise exception 'not allowed';
  end if;
  update household.home_join_requests
  set status = 'denied', decided_at = pg_catalog.now(), decided_by = v_uid
  where id = p_id;
end;
$$;

revoke all on function public.deny_join_request(uuid) from public, anon;
grant execute on function public.deny_join_request(uuid) to authenticated;

create or replace function public.transfer_home(p_home_id uuid, p_new_owner_email text, p_requester uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_new_owner_email, '')));
  v_new uuid;
  v_key text;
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
  if p_requester is not null then
    v_new := p_requester;
  elsif v_email <> '' then
    select id into v_new from auth.users where lower(email) = v_email;
  end if;
  if v_new is null then
    raise exception 'account not found';
  end if;
  if v_new = v_uid then
    raise exception 'not allowed';
  end if;
  v_key := rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/', '-_'), '=');
  update household.homes
  set key_hash = household.key_hash(v_key)
  where id = p_home_id;
  insert into household.home_keys (home_id, recovery_key, sealed)
  values (p_home_id, '', extensions.pgp_sym_encrypt(v_key, household.recovery_secret()))
  on conflict (home_id) do update
    set recovery_key = '', sealed = excluded.sealed;
  insert into household.memberships (home_id, user_id, role)
  values (p_home_id, v_new, 'customer')
  on conflict (home_id, user_id) do update
    set role = 'customer', sp_id = null
    where household.memberships.role = 'provider';
  delete from household.memberships
  where home_id = p_home_id and user_id = v_uid and role = 'customer';
  update household.home_join_requests
  set status = 'approved', decided_at = pg_catalog.now(), decided_by = v_uid
  where home_id = p_home_id and requester_id = v_new and status = 'pending';
end;
$$;

comment on function public.transfer_home(uuid, text, uuid) is
  'The caller stops being a customer. The new customer membership can read the rotated key from my_homes. Other customer memberships stay. Provider memberships, visits, notes, and home_messages stay on the same home id. The previous recovery code no longer matches key_hash.';

revoke all on function public.transfer_home(uuid, text, uuid) from public, anon;
grant execute on function public.transfer_home(uuid, text, uuid) to authenticated;

create or replace function household.reject_second_owned_address()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  if tg_table_name = 'memberships' then
    if new.role is distinct from 'customer' then
      return new;
    end if;
    -- Re-claim of a home this person already owns, including a grandfathered duplicate.
    if exists (
      select 1 from household.memberships
      where home_id = new.home_id
        and user_id = new.user_id
        and role = 'customer'
    ) then
      return new;
    end if;
    -- Another customer on this same home is approval, not a second address.
    if exists (
      select 1 from household.memberships
      where home_id = new.home_id and role = 'customer'
    ) then
      return new;
    end if;
    select address_key into v_key from household.homes where id = new.home_id;
    if household.address_is_owned(v_key, new.home_id) then
      raise exception 'address_owned';
    end if;
    return new;
  end if;
  -- home_push writes the profile address on every newer sync. An unchanged
  -- normalized key returns here, so grandfathered duplicates keep syncing.
  if household.normalize_address(new.address) is not distinct from household.normalize_address(old.address) then
    return new;
  end if;
  if not exists (
    select 1 from household.memberships
    where home_id = new.id and role = 'customer'
  ) then
    return new;
  end if;
  if household.address_is_owned(household.normalize_address(new.address), new.id) then
    raise exception 'address_owned';
  end if;
  return new;
end;
$$;

revoke all on function household.reject_second_owned_address() from public, anon, authenticated;

drop trigger if exists memberships_one_owned_address on household.memberships;
create trigger memberships_one_owned_address
  before insert or update of role on household.memberships
  for each row
  execute function household.reject_second_owned_address();

drop trigger if exists homes_one_owned_address on household.homes;
create trigger homes_one_owned_address
  before update of address on household.homes
  for each row
  execute function household.reject_second_owned_address();

notify pgrst, 'reload schema';
