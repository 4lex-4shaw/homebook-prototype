-- One account can be an owner or co-owner of a home and also a provider on
-- that same home. household.memberships stays unique on (home_id, user_id)
-- for the owner-side role. An extra provider role is stored in
-- household.provider_memberships so accepting either invite cannot erase the other.
-- Phone and QR helper invites can store thread messages even when the provider
-- has no email.
-- Apply after merge. Do not run this from the coding agent against production.

create table if not exists household.provider_memberships (
  home_id uuid not null references household.homes (id) on delete cascade,
  user_id uuid not null,
  sp_id text not null,
  created_at timestamptz not null default now(),
  primary key (home_id, user_id)
);

create unique index if not exists provider_memberships_home_sp_idx
  on household.provider_memberships (home_id, sp_id);

alter table household.provider_memberships enable row level security;

revoke all on table household.provider_memberships from public, anon, authenticated;

-- A helper invite already accepted by an owner or co-owner of that home never
-- created a provider role. Keep their owner-side membership and add the
-- provider role for the invited sp_id.
insert into household.provider_memberships (home_id, user_id, sp_id)
select i.home_id, i.accepted_by, i.sp_id
from household.magic_invites i
join household.memberships m
  on m.home_id = i.home_id
 and m.user_id = i.accepted_by
where i.role_label is distinct from 'co_owner'
  and i.accepted_at is not null
  and i.revoked_at is null
  and i.sp_id is not null
  and i.accepted_by is not null
  and m.role in ('customer', 'co_owner')
  and not exists (
    select 1
    from household.memberships p
    where p.home_id = i.home_id
      and p.role = 'provider'
      and p.sp_id = i.sp_id
  )
  and not exists (
    select 1
    from household.provider_memberships p
    where p.home_id = i.home_id
      and p.sp_id = i.sp_id
  )
on conflict (home_id, user_id) do nothing;

create or replace function household.provider_sp_id(p_home uuid, p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select sp_id
  from (
    select m.sp_id, 0 as ord
    from household.memberships m
    where m.home_id = p_home
      and m.user_id = p_user
      and m.role = 'provider'
      and m.sp_id is not null
    union all
    select p.sp_id, 1 as ord
    from household.provider_memberships p
    where p.home_id = p_home
      and p.user_id = p_user
  ) roles
  order by ord
  limit 1;
$$;

revoke all on function household.provider_sp_id(uuid, uuid) from public, anon, authenticated;

create or replace function household.caller_sp_id(p_home uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select household.provider_sp_id(p_home, (select auth.uid()));
$$;

create or replace function household.can_read_home_message(p_home uuid, p_sp text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.memberships m
    where m.home_id = p_home
      and m.user_id = (select auth.uid())
      and m.role in ('customer', 'co_owner')
  ) or household.provider_sp_id(p_home, (select auth.uid())) is not distinct from p_sp;
$$;

create or replace function household.provider_has_helper_invite(p_home_id uuid, p_sp_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.magic_invites i
    where i.home_id = p_home_id
      and i.sp_id = p_sp_id
      and i.role_label is distinct from 'co_owner'
      and i.revoked_at is null
      and i.expires_at > now()
  );
$$;

revoke all on function household.provider_has_helper_invite(uuid, text) from public, anon, authenticated;

create or replace function household.remember_provider_role(p_home uuid, p_user uuid, p_sp text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  if p_home is null or p_user is null then
    raise exception 'provider join failed';
  end if;
  if p_sp is not null and exists (
    select 1
    from household.memberships m
    where m.home_id = p_home
      and m.role = 'provider'
      and m.sp_id = p_sp
      and m.user_id is distinct from p_user
  ) then
    raise exception 'invite ended';
  end if;
  if p_sp is not null and exists (
    select 1
    from household.provider_memberships m
    where m.home_id = p_home
      and m.sp_id = p_sp
      and m.user_id is distinct from p_user
  ) then
    raise exception 'invite ended';
  end if;

  select role into v_role
  from household.memberships
  where home_id = p_home and user_id = p_user;

  if v_role is null then
    insert into household.memberships (home_id, user_id, role, is_owner, sp_id)
    values (p_home, p_user, 'provider', false, p_sp);
    return;
  end if;
  if v_role = 'provider' then
    update household.memberships
    set sp_id = coalesce(p_sp, sp_id)
    where home_id = p_home and user_id = p_user and role = 'provider';
    return;
  end if;
  insert into household.provider_memberships (home_id, user_id, sp_id)
  values (p_home, p_user, p_sp)
  on conflict (home_id, user_id) do update
    set sp_id = excluded.sp_id;
end;
$$;

revoke all on function household.remember_provider_role(uuid, uuid, text) from public, anon, authenticated;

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
    select jsonb_agg(row_data order by row_data->>'name', row_data->>'role')
    from (
      select jsonb_build_object(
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
      ) as row_data
      from household.memberships m
      join household.homes h on h.id = m.home_id
      where m.user_id = v_uid
      union all
      select jsonb_build_object(
        'id', h.id,
        'name', h.name,
        'address', h.address,
        'phone', h.phone,
        'role', 'provider',
        'sp_id', p.sp_id,
        'is_owner', false,
        'recovery_key', null
      )
      from household.provider_memberships p
      join household.homes h on h.id = p.home_id
      where p.user_id = v_uid
    ) homes
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.my_homes() from public, anon;
grant execute on function public.my_homes() to authenticated;

create or replace function public.accept_magic_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
  v_member household.memberships;
  v_provider_sp text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_token is null or length(trim(p_token)) < 8 then
    raise exception 'invite ended';
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
    and revoked_at is null
    and expires_at > now()
  for update;
  if not found then
    raise exception 'invite ended';
  end if;
  if v_row.role_label = 'co_owner' then
    raise exception 'sign in first';
  end if;
  if v_row.sp_id is not null and household.provider_is_removed(v_row.home_id, v_row.sp_id) then
    raise exception 'invite ended';
  end if;

  select * into v_member
  from household.memberships
  where home_id = v_row.home_id
    and user_id = v_uid;
  v_provider_sp := household.provider_sp_id(v_row.home_id, v_uid);

  if v_row.accepted_at is not null
     and v_row.accepted_by is distinct from v_uid
     and not (
       v_provider_sp is not null
       and (v_row.sp_id is null or v_provider_sp is not distinct from v_row.sp_id)
     ) then
    raise exception 'invite ended';
  end if;

  perform household.remember_provider_role(v_row.home_id, v_uid, v_row.sp_id);

  update household.magic_invites
  set accepted_at = coalesce(accepted_at, now()),
      accepted_by = coalesce(accepted_by, v_uid)
  where home_id = v_row.home_id
    and revoked_at is null
    and role_label is distinct from 'co_owner'
    and (
      id = v_row.id
      or lower(contact) = lower(v_row.contact)
      or (v_row.sp_id is not null and sp_id = v_row.sp_id)
    );

  if household.provider_sp_id(v_row.home_id, v_uid) is null
     or (v_row.sp_id is not null and household.provider_sp_id(v_row.home_id, v_uid) is distinct from v_row.sp_id) then
    raise exception 'provider join failed';
  end if;

  return jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'home_id', v_row.home_id,
    'sp_id', v_row.sp_id
  );
end;
$$;

revoke all on function public.accept_magic_invite(text) from public, anon;
grant execute on function public.accept_magic_invite(text) to authenticated;

comment on function public.accept_magic_invite(text) is
  'Signed-in helper joins from a magic invite. An owner or co-owner of the same home keeps that membership and also receives the provider role.';

create or replace function public.service_accept_co_owner_invite(p_invite_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row household.magic_invites;
  v_member household.memberships;
begin
  if p_invite_id is null or p_user_id is null then
    raise exception 'invite ended';
  end if;
  select * into v_row
  from household.magic_invites
  where id = p_invite_id
  for update;
  if not found
    or v_row.role_label is distinct from 'co_owner'
    or v_row.revoked_at is not null
    or v_row.expires_at <= now() then
    raise exception 'invite ended';
  end if;

  select * into v_member
  from household.memberships
  where home_id = v_row.home_id
    and user_id = p_user_id;

  if v_member.user_id is not null and v_member.role = 'customer' and v_member.is_owner then
    raise exception 'invite is for the invited co-owner';
  end if;

  if v_row.accepted_at is not null then
    if v_row.accepted_by is distinct from p_user_id
      and (v_member.user_id is null or v_member.role is distinct from 'co_owner') then
      raise exception 'invite used';
    end if;
  end if;

  if v_member.user_id is not null and v_member.role = 'provider' and v_member.sp_id is not null then
    insert into household.provider_memberships (home_id, user_id, sp_id)
    values (v_row.home_id, p_user_id, v_member.sp_id)
    on conflict (home_id, user_id) do update
      set sp_id = excluded.sp_id;
  end if;

  insert into household.memberships (home_id, user_id, role, is_owner)
  values (v_row.home_id, p_user_id, 'co_owner', false)
  on conflict (home_id, user_id) do update
    set role = 'co_owner', is_owner = false, sp_id = null
    where household.memberships.role is distinct from 'customer'
       or household.memberships.is_owner = false;

  update household.magic_invites
  set accepted_at = coalesce(accepted_at, now()),
      accepted_by = coalesce(accepted_by, p_user_id)
  where id = v_row.id
    and accepted_at is null;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'home_id', v_row.home_id,
    'role', 'co_owner',
    'already_accepted', v_row.accepted_at is not null
  );
end;
$$;

comment on function public.service_accept_co_owner_invite(uuid, uuid) is
  'Service-only one-tap accept. Restores co-owner membership when the same person reopens an invite after being removed. A provider role on that home is kept.';

revoke all on function public.service_accept_co_owner_invite(uuid, uuid) from public, anon, authenticated;
grant execute on function public.service_accept_co_owner_invite(uuid, uuid) to service_role;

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
  v_provider jsonb;
  v_kinds text[];
  v_home household.homes;
  v_records jsonb;
  v_lock boolean := true;
  v_open boolean := false;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('provider-pull:' || v_uid::text, 600, interval '1 hour');
  v_sp := household.provider_sp_id(p_home_id, v_uid);
  if v_sp is null then
    raise exception 'not a member';
  end if;
  select * into v_home from household.homes where id = p_home_id;
  if not found then
    raise exception 'home not found';
  end if;
  select payload into v_provider
  from household.records
  where home_id = p_home_id and kind = 'provider' and record_id = v_sp and deleted_at is null;
  v_kind := v_provider->>'kind';
  v_kinds := household.provider_kind_list(coalesce(v_provider, '{}'::jsonb));
  if coalesce(array_length(v_kinds, 1), 0) = 0 and v_kind is not null then
    v_kinds := array[v_kind];
  end if;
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
        and exists (
          select 1
          from unnest(v_kinds) as allowed(kind)
          where household.note_visible_to_provider(r.payload, v_sp, allowed.kind)
        )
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
  v_invited boolean := false;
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
  if v_role = 'provider' or (v_role is null and household.provider_sp_id(p_home_id, v_uid) is not null) then
    v_sp := household.provider_sp_id(p_home_id, v_uid);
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
  if v_role is null or v_role not in ('customer', 'co_owner') then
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
  ) or exists (
    select 1
    from household.provider_memberships m
    where m.home_id = p_home_id and m.sp_id = p_sp_id
  );
  v_invited := household.provider_has_helper_invite(p_home_id, p_sp_id);
  select i.email_sent_at, coalesce(i.email_error, '')
  into v_sent, v_error
  from household.invites i
  where i.home_id = p_home_id
    and (i.sp_id = p_sp_id or (v_email <> '' and i.email = v_email))
  order by i.email_sent_at desc nulls last
  limit 1;
  if v_member or v_invited or v_sent is not null then
    return pg_catalog.jsonb_build_object(
      'code', 'ok',
      'email', v_email,
      'email_error', '',
      'email_sent', v_sent is not null or v_invited,
      'member', v_member
    );
  end if;
  if v_email = '' then
    return pg_catalog.jsonb_build_object(
      'code', 'no_email',
      'email', '',
      'email_error', '',
      'email_sent', false,
      'member', false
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

revoke all on function public.thread_gate(uuid, text) from public, anon;
grant execute on function public.thread_gate(uuid, text) to authenticated;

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
  v_provider_sp text;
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
  v_provider_sp := household.provider_sp_id(v_home, v_uid);
  if v_role is null and v_provider_sp is null then
    raise exception 'not a member';
  end if;
  if p_role = 'provider' and v_provider_sp is not null then
    v_role := 'provider';
    v_sp := v_provider_sp;
  elsif v_role is null then
    v_role := 'provider';
    v_sp := v_provider_sp;
  end if;
  if v_role = 'provider' and (v_sp is null or v_sp <> p_sp_id) then
    raise exception 'not allowed';
  end if;
  v_author_role := case
    when v_role = 'provider' then 'provider'
    when v_role = 'co_owner' then 'customer'
    else v_role
  end;
  if v_role in ('customer', 'co_owner') and not exists (
    select 1
    from household.memberships m
    where m.home_id = v_home and m.role = 'provider' and m.sp_id = p_sp_id
  ) and not exists (
    select 1
    from household.provider_memberships m
    where m.home_id = v_home and m.sp_id = p_sp_id
  ) then
    if not exists (
      select 1
      from household.records r
      where r.home_id = v_home
        and r.kind = 'provider'
        and r.record_id = p_sp_id
        and r.deleted_at is null
    ) then
      raise exception 'provider not found';
    end if;
    if not household.provider_has_helper_invite(v_home, p_sp_id) then
      select lower(btrim(coalesce(r.payload->>'email', ''))) into v_email
      from household.records r
      where r.home_id = v_home
        and r.kind = 'provider'
        and r.record_id = p_sp_id
        and r.deleted_at is null;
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

comment on function public.post_home_message(text, text, text, text, text, text, uuid, text, jsonb, jsonb) is
  'Stores a home message. A provider reply is stored as provider when that account holds the provider role, including when the same account is also a co-owner. A phone or QR helper invite lets the owner post even when the provider has no email.';

drop function if exists public.list_home_messages(text, uuid);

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

revoke all on function public.list_home_messages(text, uuid, boolean) from public, anon;
grant execute on function public.list_home_messages(text, uuid, boolean) to authenticated;

create or replace function public.remove_provider_by_home(p_home_id uuid, p_sp_id text)
returns void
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
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  perform household.hit_limit('remove:' || v_uid::text, 30, interval '1 hour');
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.revoke_helper_invites(p_home_id, p_sp_id);
  delete from household.memberships
  where home_id = p_home_id and role = 'provider' and sp_id = p_sp_id;
  delete from household.provider_memberships
  where home_id = p_home_id and sp_id = p_sp_id;
  delete from household.invites i
  using household.records r
  where i.home_id = p_home_id
    and r.home_id = p_home_id
    and r.kind = 'provider'
    and r.record_id = p_sp_id
    and (
      i.sp_id = p_sp_id
      or (
        coalesce(r.payload->>'email', '') <> ''
        and lower(i.email) = lower(r.payload->>'email')
      )
    );
  delete from household.invites
  where home_id = p_home_id and sp_id = p_sp_id;
end;
$$;

revoke all on function public.remove_provider_by_home(uuid, text) from public, anon;
grant execute on function public.remove_provider_by_home(uuid, text) to authenticated;

create or replace function public.accept_invites()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_invite household.invites;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('accept:' || v_uid::text, 60, interval '1 hour');
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email = '' then
    return '[]'::jsonb;
  end if;
  for v_invite in
    select *
    from household.invites i
    where i.email = v_email
  loop
    perform household.remember_provider_role(v_invite.home_id, v_uid, v_invite.sp_id);
  end loop;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'home_id', roles.home_id,
      'sp_id', roles.sp_id
    ))
    from (
      select m.home_id, m.sp_id
      from household.memberships m
      where m.user_id = v_uid
        and m.role = 'provider'
        and exists (
          select 1 from household.invites i
          where i.home_id = m.home_id and i.email = v_email
        )
      union
      select p.home_id, p.sp_id
      from household.provider_memberships p
      where p.user_id = v_uid
        and exists (
          select 1 from household.invites i
          where i.home_id = p.home_id and i.email = v_email
        )
    ) roles
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.accept_invites() from public, anon;
grant execute on function public.accept_invites() to authenticated;
