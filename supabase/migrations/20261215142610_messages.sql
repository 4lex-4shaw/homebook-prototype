-- In-app messages for people who are members of a home. No SMS.

create table if not exists household.home_messages (
  home_id uuid not null references household.homes (id) on delete cascade,
  id text not null,
  thread_id text not null,
  sp_id text not null,
  author_role text not null,
  body text not null,
  created_at timestamptz not null default now(),
  primary key (home_id, id),
  constraint home_messages_role_check check (author_role = any (array['customer', 'provider']::text[])),
  constraint home_messages_body_check check (char_length(body) between 1 and 4000)
);

create index if not exists home_messages_home_idx on household.home_messages (home_id, created_at);

alter table household.home_messages enable row level security;
revoke all on household.home_messages from public, anon, authenticated;

create table if not exists household.invites (
  home_id uuid not null references household.homes (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  primary key (home_id, email)
);

alter table household.invites enable row level security;
revoke all on household.invites from public, anon, authenticated;

create or replace function public.post_home_message(
  p_key text,
  p_id text,
  p_thread_id text,
  p_sp_id text,
  p_role text,
  p_body text
)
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
  if p_role <> 'customer' and p_role <> 'provider' then
    raise exception 'bad role';
  end if;
  select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  if v_home is null then
    raise exception 'home not found';
  end if;
  if not exists (
    select 1 from household.memberships where home_id = v_home and user_id = v_uid
  ) then
    raise exception 'not a member';
  end if;
  insert into household.home_messages (home_id, id, thread_id, sp_id, author_role, body)
  values (v_home, p_id, p_thread_id, p_sp_id, p_role, left(btrim(p_body), 4000))
  on conflict (home_id, id) do nothing;
end;
$$;

revoke all on function public.post_home_message(text, text, text, text, text, text) from public;
grant execute on function public.post_home_message(text, text, text, text, text, text) to authenticated;

create or replace function public.list_home_messages(p_key text)
returns jsonb
language plpgsql
stable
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
  select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  if v_home is null or not exists (
    select 1 from household.memberships where home_id = v_home and user_id = v_uid
  ) then
    raise exception 'not a member';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id,
      'threadId', m.thread_id,
      'spId', m.sp_id,
      'from', m.author_role,
      'body', m.body,
      'createdAt', m.created_at
    ) order by m.created_at)
    from household.home_messages m
    where m.home_id = v_home
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_home_messages(text) from public;
grant execute on function public.list_home_messages(text) to authenticated;

create or replace function public.invite_provider(p_key text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
  v_email text := lower(btrim(p_email));
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  if v_home is null or not exists (
    select 1 from household.memberships
    where home_id = v_home and user_id = v_uid and role = 'customer'
  ) then
    raise exception 'not a member';
  end if;
  insert into household.invites (home_id, email)
  values (v_home, v_email)
  on conflict (home_id, email) do nothing;
end;
$$;

revoke all on function public.invite_provider(text, text) from public;
grant execute on function public.invite_provider(text, text) to authenticated;

create or replace function public.accept_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  insert into household.memberships (home_id, user_id, role)
  select i.home_id, v_uid, 'provider'
  from household.invites i
  where i.email = v_email
  on conflict (home_id, user_id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.accept_invites() from public;
grant execute on function public.accept_invites() to authenticated;
