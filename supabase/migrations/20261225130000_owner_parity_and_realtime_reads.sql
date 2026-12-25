-- Full Owner parity (Owner == invited Owner) and complete Realtime + dual-role support
-- for household.message_reads and mark_thread_read.
-- Apply after 20261225120000_realtime_message_reads.sql.

-- 1. Tighten and complete Realtime grants on household.message_reads so authenticated
--    clients actually receive postgres_changes INSERT/UPDATE events scoped to threads
--    they are allowed to read.
alter table household.message_reads enable row level security;
alter table household.message_reads replica identity full;

drop policy if exists message_reads_member_select on household.message_reads;
drop policy if exists message_reads_select_own_home on household.message_reads;

create policy message_reads_select_own_home
on household.message_reads
for select
to authenticated
using (
  exists (
    select 1
    from household.home_messages m
    where m.home_id = household.message_reads.home_id
      and m.id = household.message_reads.message_id
      and (select household.can_read_home_message(m.home_id, m.sp_id))
  )
);

grant usage on schema household to authenticated;
grant select on table household.message_reads to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'household'
      and tablename = 'message_reads'
  ) then
    alter publication supabase_realtime add table household.message_reads;
  end if;
end $$;

-- 2. Dual-role-safe mark_thread_read (supports accounts that are both Owner and Provider
--    on the same home via household.provider_memberships, matching list_home_messages).
drop function if exists public.mark_thread_read(uuid, text);

create or replace function public.mark_thread_read(
  p_home_id uuid,
  p_thread_id text,
  p_as_provider boolean default false
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_sp text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or p_thread_id is null or p_thread_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid record id';
  end if;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;

  if p_as_provider or v_role = 'provider' or v_role is null then
    v_sp := household.provider_sp_id(p_home_id, v_uid);
    if v_sp is null then
      raise exception 'not a member';
    end if;
    v_role := 'provider';
  end if;

  if v_role = 'provider' and (v_sp is null or p_thread_id <> ('thread-' || v_sp)) then
    raise exception 'not allowed';
  end if;

  insert into household.message_reads (home_id, message_id, reader_role, reader_sp_id, seen_at)
  select
    m.home_id,
    m.id,
    v_role,
    coalesce(v_sp, ''),
    now()
  from household.home_messages m
  where m.home_id = p_home_id
    and m.thread_id = p_thread_id
    and (
      (v_role = 'provider' and m.author_role <> 'provider')
      or (v_role <> 'provider' and m.author_role = 'provider')
    )
  on conflict (home_id, message_id, reader_role, reader_sp_id)
  do update set seen_at = excluded.seen_at;
end;
$$;

revoke all on function public.mark_thread_read(uuid, text, boolean) from public, anon;
grant execute on function public.mark_thread_read(uuid, text, boolean) to authenticated;

comment on function public.mark_thread_read(uuid, text, boolean) is
  'Record that the signed-in member opened this thread and saw the other side of the conversation, including dual-role owner/provider accounts.';

-- 3. Equal owner removal & leave semantics: any owner can remove another owner or leave
--    a home as long as at least one other owner remains. If the account-opening owner
--    (is_owner = true) leaves or is removed, the oldest remaining owner is atomically
--    promoted so the home is never orphaned and constraints stay satisfied.
create or replace function public.remove_co_owner(p_home_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_target household.memberships;
  v_next_owner uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or p_user_id is null or p_user_id = v_uid or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;

  select * into v_target
  from household.memberships
  where home_id = p_home_id
    and user_id = p_user_id
    and ((role = 'customer' and is_owner) or role = 'co_owner')
  for update;

  if not found then
    raise exception 'not allowed';
  end if;

  select user_id into v_next_owner
  from household.memberships
  where home_id = p_home_id
    and user_id <> p_user_id
    and ((role = 'customer' and is_owner) or role = 'co_owner')
  order by is_owner desc, created_at asc, user_id asc
  limit 1;

  if v_next_owner is null then
    raise exception 'last_owner';
  end if;

  delete from household.memberships
  where home_id = p_home_id
    and user_id = p_user_id;

  if v_target.is_owner then
    update household.memberships
    set role = 'customer', is_owner = true
    where home_id = p_home_id
      and user_id = v_next_owner;
  end if;

  update household.home_transfers
  set status = 'cancelled', decided_at = pg_catalog.now()
  where home_id = p_home_id
    and from_user = p_user_id
    and status = 'pending';

  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.remove_co_owner(uuid, uuid) from public, anon;
grant execute on function public.remove_co_owner(uuid, uuid) to authenticated;

comment on function public.remove_co_owner(uuid, uuid) is
  'Any owner removes another owner from the home while ensuring at least one owner remains.';

create or replace function public.leave_co_owner(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_self household.memberships;
  v_next_owner uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null then
    raise exception 'home not found';
  end if;

  select * into v_self
  from household.memberships
  where home_id = p_home_id
    and user_id = v_uid
    and ((role = 'customer' and is_owner) or role = 'co_owner')
  for update;

  if not found then
    raise exception 'not allowed';
  end if;

  select user_id into v_next_owner
  from household.memberships
  where home_id = p_home_id
    and user_id <> v_uid
    and ((role = 'customer' and is_owner) or role = 'co_owner')
  order by is_owner desc, created_at asc, user_id asc
  limit 1;

  if v_next_owner is null then
    raise exception 'last_owner';
  end if;

  delete from household.memberships
  where home_id = p_home_id
    and user_id = v_uid;

  if v_self.is_owner then
    update household.memberships
    set role = 'customer', is_owner = true
    where home_id = p_home_id
      and user_id = v_next_owner;
  end if;

  update household.home_transfers
  set status = 'cancelled', decided_at = pg_catalog.now()
  where home_id = p_home_id
    and from_user = v_uid
    and status = 'pending';

  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.leave_co_owner(uuid) from public, anon;
grant execute on function public.leave_co_owner(uuid) to authenticated;

comment on function public.leave_co_owner(uuid) is
  'Any owner leaves a home when at least one other owner remains. Promotes the next remaining owner internally if needed.';

-- 4. Fix accept_home_transfer so transfers initiated by ANY owner (including role = 'co_owner')
--    succeed on acceptance, matching request_home_transfer.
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
    where home_id = v_row.home_id
      and user_id = v_row.from_user
      and ((role = 'customer' and is_owner) or role = 'co_owner')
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
  where home_id = v_row.home_id
    and user_id = v_row.from_user
    and user_id <> v_uid
    and role in ('customer', 'co_owner');
  update household.home_transfers
  set status = 'accepted', to_user = v_uid, decided_at = pg_catalog.now()
  where id = v_row.id;
end;
$$;

revoke all on function public.accept_home_transfer(uuid) from public, anon;
grant execute on function public.accept_home_transfer(uuid) to authenticated;

comment on function public.accept_home_transfer(uuid) is
  'Completes a home transfer initiated by any owner, rotating the recovery key and updating ownership.';

-- 5. Allow caller_is_home_admin in member_pull and member_push so a newly promoted owner
--    keeps syncing seamlessly before their local session refreshes my_homes().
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
    where home_id = p_home_id
      and user_id = v_uid
      and role in ('customer', 'co_owner')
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

revoke all on function public.member_pull(uuid) from public, anon;
grant execute on function public.member_pull(uuid) to authenticated;

create or replace function public.member_push(p_home_id uuid, p_records jsonb, p_profile jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_phone_raw text;
  v_phone text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if p_profile is not null then
    v_phone := null;
    if pg_catalog.jsonb_typeof(p_profile) = 'object' and pg_catalog.jsonb_exists(p_profile, 'phone') then
      v_phone_raw := btrim(coalesce(p_profile->>'phone', ''));
      if v_phone_raw <> '' then
        if pg_catalog.char_length(v_phone_raw) > 40
          or pg_catalog.char_length(pg_catalog.regexp_replace(v_phone_raw, '[^0-9]', '', 'g')) < 7
          or pg_catalog.char_length(pg_catalog.regexp_replace(v_phone_raw, '[^0-9]', '', 'g')) > 15
        then
          raise exception 'invalid phone';
        end if;
        v_phone := v_phone_raw;
      end if;
    end if;
    update household.homes
    set
      name = coalesce(nullif(p_profile->>'name', ''), name),
      address = coalesce(p_profile->>'address', address),
      phone = coalesce(v_phone, phone),
      updated_at = now()
    where id = p_home_id;
  end if;
  if p_records is not null then
    for v_item in select value from jsonb_array_elements(p_records)
    loop
      insert into household.records (home_id, kind, record_id, payload, updated_at, deleted_at)
      values (
        p_home_id,
        v_item->>'kind',
        v_item->>'id',
        coalesce(v_item->'payload', '{}'::jsonb),
        coalesce((v_item->>'updated_at')::timestamptz, now()),
        case when v_item->>'deleted_at' is null or v_item->>'deleted_at' = '' then null else (v_item->>'deleted_at')::timestamptz end
      )
      on conflict (home_id, kind, record_id) do update
        set payload = excluded.payload,
            updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at;
    end loop;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.member_push(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.member_push(uuid, jsonb, jsonb) to authenticated;

-- 6. Unify fallback owner labels in invite_co_owner and list_home_messages to 'Owner'.
create or replace function public.invite_co_owner(
  p_home_id uuid,
  p_email text,
  p_name text default 'Owner'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_contact text := trim(p_email);
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if v_contact = '' then
    raise exception 'contact required';
  end if;
  if position('@' in v_contact) > 0 then
    v_contact := lower(v_contact);
  end if;
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into household.magic_invites (
    home_id, token_hash, helper_name, role_label, language, contact, created_by, expires_at
  ) values (
    p_home_id,
    household.token_hash(v_token),
    left(coalesce(nullif(trim(p_name), ''), 'Owner'), 120),
    'co_owner',
    'en',
    left(v_contact, 160),
    v_uid,
    now() + interval '14 days'
  );
  return jsonb_build_object('ok', true, 'token', v_token);
end;
$$;

revoke all on function public.invite_co_owner(uuid, text, text) from public, anon;
grant execute on function public.invite_co_owner(uuid, text, text) to authenticated;

create or replace function public.list_home_messages(
  p_key text default null,
  p_home_id uuid default null,
  p_as_provider boolean default false
)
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
  if p_as_provider or v_role = 'provider' or v_role is null then
    v_sp := household.provider_sp_id(v_home, v_uid);
    if v_sp is null then
      raise exception 'not a member';
    end if;
    v_role := 'provider';
  elsif v_role is null then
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
          'Owner'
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

revoke all on function public.list_home_messages(text, uuid, boolean) from public, anon;
grant execute on function public.list_home_messages(text, uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
