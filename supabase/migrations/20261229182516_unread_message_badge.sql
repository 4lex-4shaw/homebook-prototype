-- Per-user unread message badges for the Messages navbar icon.
-- NOT applied live. Test on a local Supabase stack only.
-- Builds on live household.message_reads and public.mark_thread_read(uuid, text, boolean).

alter table household.message_reads
  add column if not exists reader_user_id uuid;

alter table household.message_reads
  drop constraint if exists message_reads_pkey;

alter table household.message_reads
  add column if not exists id uuid default gen_random_uuid();

update household.message_reads
set id = gen_random_uuid()
where id is null;

alter table household.message_reads
  alter column id set default gen_random_uuid();

alter table household.message_reads
  alter column id set not null;

alter table household.message_reads
  add constraint message_reads_pkey primary key (id);

create unique index if not exists message_reads_user_uidx
  on household.message_reads (home_id, message_id, reader_user_id)
  where reader_user_id is not null;

create unique index if not exists message_reads_legacy_uidx
  on household.message_reads (home_id, message_id, reader_role, reader_sp_id)
  where reader_user_id is null;

create index if not exists message_reads_reader_user_idx
  on household.message_reads (reader_user_id, home_id);

alter table household.message_reads replica identity full;

grant select on table household.message_reads to authenticated;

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

  insert into household.message_reads (home_id, message_id, reader_role, reader_sp_id, reader_user_id, seen_at)
  select
    m.home_id,
    m.id,
    v_role,
    coalesce(v_sp, ''),
    v_uid,
    now()
  from household.home_messages m
  where m.home_id = p_home_id
    and m.thread_id = p_thread_id
    and m.author_user_id is distinct from v_uid
  on conflict (home_id, message_id, reader_user_id) where reader_user_id is not null
  do update set
    seen_at = excluded.seen_at,
    reader_role = excluded.reader_role,
    reader_sp_id = excluded.reader_sp_id;
end;
$$;

revoke all on function public.mark_thread_read(uuid, text, boolean) from public, anon;
grant execute on function public.mark_thread_read(uuid, text, boolean) to authenticated;

comment on function public.mark_thread_read(uuid, text, boolean) is
  'Record that the signed-in member opened this thread. Read state is stored per user so Owner, invited Owner, and Provider badges stay independent.';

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
      'proposal', m.proposal,
      'readByMe', exists (
        select 1
        from household.message_reads r
        where r.home_id = m.home_id
          and r.message_id = m.id
          and (
            r.reader_user_id = v_uid
            or (
              r.reader_user_id is null
              and r.reader_role = v_role
              and r.reader_sp_id = coalesce(v_sp, '')
            )
          )
      )
    ) order by m.created_at)
    from household.home_messages m
    where m.home_id = v_home
      and (v_role in ('customer', 'co_owner') or m.sp_id = v_sp)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_home_messages(text, uuid, boolean) from public, anon;
grant execute on function public.list_home_messages(text, uuid, boolean) to authenticated;

create or replace function public.my_unread_message_count(p_as_provider boolean default false)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;

  with my_homes as (
    select
      m.home_id,
      m.role,
      case
        when p_as_provider or m.role = 'provider' then household.provider_sp_id(m.home_id, v_uid)
        else m.sp_id
      end as sp_id
    from household.memberships m
    where m.user_id = v_uid
      and (
        (not p_as_provider and m.role in ('customer', 'co_owner'))
        or (
          p_as_provider
          and m.role = 'provider'
          and m.sp_id is not null
          and not household.provider_lacks_home_access(m.home_id, m.sp_id)
        )
      )
    union
    select
      p.home_id,
      'provider'::text,
      p.sp_id
    from household.provider_memberships p
    where p_as_provider
      and p.user_id = v_uid
      and not household.provider_lacks_home_access(p.home_id, p.sp_id)
  )
  select count(*)::integer
  into v_count
  from household.home_messages msg
  join my_homes h on h.home_id = msg.home_id
  where (h.role <> 'provider' or msg.sp_id = h.sp_id)
    and msg.author_user_id is distinct from v_uid
    and not exists (
      select 1
      from household.message_reads r
      where r.home_id = msg.home_id
        and r.message_id = msg.id
        and (
          r.reader_user_id = v_uid
          or (
            r.reader_user_id is null
            and r.reader_role = h.role
            and r.reader_sp_id = case when h.role = 'provider' then coalesce(h.sp_id, '') else '' end
          )
        )
    );

  return coalesce(v_count, 0);
end;
$$;

revoke all on function public.my_unread_message_count(boolean) from public, anon;
grant execute on function public.my_unread_message_count(boolean) to authenticated;

comment on function public.my_unread_message_count(boolean) is
  'Count messages the signed-in user has not read, across every home for the Owner or Provider side of the account.';

notify pgrst, 'reload schema';
