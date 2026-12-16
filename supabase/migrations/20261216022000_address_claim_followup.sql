-- Follow-up to 20261216015350_address_claim.sql. Do not edit that applied file.
-- household.memberships has primary key (home_id, user_id) and one role.
-- A provider row also stores sp_id. Turning that row into a customer would
-- clear sp_id and drop the provider link, so transfer_home refuses instead.
-- Unknown emails raise not allowed, the same refusal as the other blocked
-- transfers, so the error does not say whether an account exists.
-- The requester's own address text is stored on the request. my_join_requests
-- returns that text and still does not return the home id or the owner.

alter table household.home_join_requests
  add column if not exists submitted_address text not null default '';

alter table household.home_join_requests
  drop constraint if exists home_join_requests_address_check;

alter table household.home_join_requests
  add constraint home_join_requests_address_check check (char_length(submitted_address) <= 300);

comment on column household.home_join_requests.submitted_address is
  'The address text the requester typed. It is not the owner home row.';

create or replace function household.submitted_address_text(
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
  select left(btrim(concat_ws(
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
  )), 300);
$$;

revoke all on function household.submitted_address_text(text, text, text, text, text) from public, anon, authenticated;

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
    raise exception 'address_not_owned';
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
    return pg_catalog.jsonb_build_object('status', 'already_pending');
  end if;
  insert into household.home_join_requests (home_id, requester_id, note, status, submitted_address)
  values (v_home, v_uid, v_note, 'pending', v_address);
  return pg_catalog.jsonb_build_object('status', 'pending');
end;
$$;

comment on function public.request_join_home(text, text, text, text, text, text) is
  'Stores a pending request and the address text the requester typed. A provider of the home is not promoted.';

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
      'address', r.submitted_address,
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
  if v_new is null or v_new = v_uid then
    raise exception 'not allowed';
  end if;
  if exists (
    select 1 from household.memberships
    where home_id = p_home_id and user_id = v_new and role = 'provider'
  ) then
    raise exception 'recipient_is_provider';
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
  on conflict (home_id, user_id) do nothing;
  delete from household.memberships
  where home_id = p_home_id and user_id = v_uid and role = 'customer';
  update household.home_join_requests
  set status = 'approved', decided_at = pg_catalog.now(), decided_by = v_uid
  where home_id = p_home_id and requester_id = v_new and status = 'pending';
end;
$$;

comment on function public.transfer_home(uuid, text, uuid) is
  'Refuses recipient_is_provider before any write. One membership row cannot be both provider and customer, and replacing the role would clear sp_id. Unknown emails and other blocked transfers raise not allowed. The caller stops being a customer. The new customer reads the rotated key from my_homes. Other customer memberships stay. Provider memberships, visits, notes, and home_messages stay on the same home id.';

revoke all on function public.transfer_home(uuid, text, uuid) from public, anon;
grant execute on function public.transfer_home(uuid, text, uuid) to authenticated;

notify pgrst, 'reload schema';
