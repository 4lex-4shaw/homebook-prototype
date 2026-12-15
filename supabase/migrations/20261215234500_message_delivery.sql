-- Message delivery and provider invite email.
-- Apply after 20261215231000_feedback_grants.sql.
-- A customer message is stored only when the caller is the owner and the
-- provider has a membership or an invite whose email the mailer accepted.
-- Providers still post as themselves, and only in their own thread.
-- Realtime reads use a select policy. Writes stay on the functions below.

alter table household.invites
  add column if not exists email_sent_at timestamptz;

alter table household.invites
  add column if not exists email_error text;

alter table household.invites
  drop constraint if exists invites_email_error_len;

alter table household.invites
  add constraint invites_email_error_len check (
    email_error is null or char_length(email_error) <= 500
  );

comment on column household.invites.email_sent_at is
  'When the Auth invite or magic-link email was accepted by the mailer. Null until that send succeeds.';

comment on column household.invites.email_error is
  'Last mailer error. Cleared when a later send succeeds.';

create index if not exists invites_home_sp_idx
  on household.invites (home_id, sp_id)
  where sp_id is not null;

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
  v_body := btrim(coalesce(p_body, ''));
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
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
  'Posts as the caller membership role. p_role is ignored so a provider cannot write as the customer.';

revoke all on function public.post_home_message(text, text, text, text, text, text, uuid) from public;
grant execute on function public.post_home_message(text, text, text, text, text, text, uuid) to authenticated;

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
    if exists (
      select 1 from household.memberships
      where home_id = p_home_id and role = 'customer'
    ) then
      return pg_catalog.jsonb_build_object(
        'code', 'not_allowed',
        'email', '',
        'email_error', '',
        'email_sent', false,
        'member', false
      );
    end if;
    return pg_catalog.jsonb_build_object(
      'code', 'claim',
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

revoke all on function public.thread_gate(uuid, text) from public;
grant execute on function public.thread_gate(uuid, text) to authenticated;

create or replace function public.prepare_provider_invite(p_home_id uuid, p_email text, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_record text;
  v_sent timestamptz;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('invite:' || v_uid::text, 30, interval '1 hour');
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 200 then
    raise exception 'invalid email';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  if not exists (
    select 1 from household.memberships
    where home_id = p_home_id and user_id = v_uid and role = 'customer'
  ) then
    if exists (
      select 1 from household.memberships
      where home_id = p_home_id and role = 'customer'
    ) then
      raise exception 'not allowed';
    end if;
    raise exception 'claim this home';
  end if;
  select lower(btrim(coalesce(r.payload->>'email', ''))) into v_record
  from household.records r
  where r.home_id = p_home_id
    and r.kind = 'provider'
    and r.record_id = p_sp_id
    and r.deleted_at is null;
  if v_record is null then
    raise exception 'provider not found';
  end if;
  if v_record = '' then
    raise exception 'provider has no email';
  end if;
  if v_record <> v_email then
    raise exception 'email does not match this provider';
  end if;
  if exists (
    select 1
    from household.memberships m
    where m.home_id = p_home_id and m.role = 'provider' and m.sp_id = p_sp_id
  ) or exists (
    select 1
    from household.memberships m
    join auth.users u on u.id = m.user_id
    where m.home_id = p_home_id and lower(u.email) = v_email
  ) then
    return pg_catalog.jsonb_build_object('status', 'already_member', 'email_sent', false);
  end if;
  insert into household.invites (home_id, email, sp_id)
  values (p_home_id, v_email, p_sp_id)
  on conflict (home_id, email) do update
    set sp_id = excluded.sp_id;
  select email_sent_at into v_sent
  from household.invites
  where home_id = p_home_id and email = v_email;
  if v_sent is not null then
    return pg_catalog.jsonb_build_object('status', 'already_invited', 'email_sent', true);
  end if;
  return pg_catalog.jsonb_build_object('status', 'invited', 'email_sent', false);
end;
$$;

revoke all on function public.prepare_provider_invite(uuid, text, text) from public;
grant execute on function public.prepare_provider_invite(uuid, text, text) to authenticated;

create or replace function public.note_invite_mail(
  p_home_id uuid,
  p_email text,
  p_sent boolean,
  p_error text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if coalesce(auth.jwt() ->> 'role', '') is distinct from 'service_role' then
    raise exception 'not allowed';
  end if;
  if p_home_id is null or v_email = '' then
    raise exception 'invite not found';
  end if;
  update household.invites
  set
    email_sent_at = case
      when p_sent then coalesce(email_sent_at, pg_catalog.now())
      else email_sent_at
    end,
    email_error = case
      when p_sent then null
      else left(coalesce(nullif(btrim(p_error), ''), 'Email failed.'), 500)
    end
  where home_id = p_home_id and email = v_email;
  if not found then
    raise exception 'invite not found';
  end if;
end;
$$;

comment on function public.note_invite_mail(uuid, text, boolean, text) is
  'Records the mailer result. Callable by the service role only.';

revoke all on function public.note_invite_mail(uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function public.note_invite_mail(uuid, text, boolean, text) to service_role;

drop function if exists public.accept_invites();

create or replace function public.accept_invites()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('accept:' || v_uid::text, 60, interval '1 hour');
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email = '' then
    return '[]'::jsonb;
  end if;
  insert into household.memberships (home_id, user_id, role, sp_id)
  select i.home_id, v_uid, 'provider', i.sp_id
  from household.invites i
  where i.email = v_email
    and not exists (
      select 1 from household.memberships m
      where m.home_id = i.home_id and m.user_id = v_uid
    );
  update household.memberships m
  set sp_id = i.sp_id
  from household.invites i
  where m.user_id = v_uid
    and m.role = 'provider'
    and m.sp_id is null
    and i.home_id = m.home_id
    and i.email = v_email
    and i.sp_id is not null;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'home_id', m.home_id,
      'sp_id', m.sp_id
    ))
    from household.memberships m
    where m.user_id = v_uid
      and m.role = 'provider'
      and exists (
        select 1 from household.invites i
        where i.home_id = m.home_id and i.email = v_email
      )
  ), '[]'::jsonb);
end;
$$;

comment on function public.accept_invites() is
  'Turns invite rows for the signed-in email into provider memberships. Does not return a recovery key.';

revoke all on function public.accept_invites() from public;
grant execute on function public.accept_invites() to authenticated;

drop policy if exists home_messages_select_own_threads on household.home_messages;

create policy home_messages_select_own_threads
on household.home_messages
for select
to authenticated
using (
  exists (
    select 1
    from household.memberships m
    where m.home_id = home_messages.home_id
      and m.user_id = (select auth.uid())
      and (
        m.role = 'customer'
        or (m.role = 'provider' and m.sp_id is not null and m.sp_id = home_messages.sp_id)
      )
  )
);

revoke all on table household.home_messages from anon;
grant usage on schema household to authenticated;
grant select on table household.home_messages to authenticated;

do $pub$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'household'
      and tablename = 'home_messages'
  ) then
    alter publication supabase_realtime add table household.home_messages;
  end if;
end
$pub$;

notify pgrst, 'reload schema';
