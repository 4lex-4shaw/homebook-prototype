-- Signed-in customers claim a household. The recovery key still opens the
-- file, and it is stored only so the same account can open that home on
-- another phone. Admin review is a row in app_admins, not a user-editable JWT claim.

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.app_admins enable row level security;
revoke all on public.app_admins from public, anon, authenticated;

create table if not exists household.memberships (
  home_id uuid not null references household.homes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null,
  created_at timestamptz not null default now(),
  primary key (home_id, user_id),
  constraint memberships_role_check check (role = any (array['customer', 'provider']::text[]))
);

create index if not exists memberships_user_id_idx on household.memberships (user_id);

create table if not exists household.home_keys (
  home_id uuid primary key references household.homes (id) on delete cascade,
  recovery_key text not null
);

alter table household.memberships enable row level security;
alter table household.home_keys enable row level security;
revoke all on household.memberships from public, anon, authenticated;
revoke all on household.home_keys from public, anon, authenticated;

create or replace function public.is_reviewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_admins
    where user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_reviewer() from public;
grant execute on function public.is_reviewer() to anon, authenticated;

insert into public.app_admins (user_id)
select u.id
from auth.users u
join public.app_reviewers r on lower(r.email) = lower(u.email)
on conflict (user_id) do nothing;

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
  select id into v_home_id
  from household.homes
  where key_hash = household.key_hash(p_key);
  if v_home_id is null then
    raise exception 'home not found';
  end if;
  if exists (
    select 1 from household.memberships
    where home_id = v_home_id and user_id <> v_uid and role = 'customer'
  ) then
    raise exception 'this home already belongs to an account';
  end if;
  insert into household.memberships (home_id, user_id, role)
  values (v_home_id, v_uid, 'customer')
  on conflict (home_id, user_id) do nothing;
  insert into household.home_keys (home_id, recovery_key)
  values (v_home_id, p_key)
  on conflict (home_id) do nothing;
  return v_home_id;
end;
$$;

revoke all on function public.claim_home(text) from public;
grant execute on function public.claim_home(text) to authenticated;

create or replace function public.my_homes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', h.id,
      'name', h.name,
      'address', h.address,
      'role', m.role,
      'recovery_key', k.recovery_key
    ) order by h.name)
    from household.memberships m
    join household.homes h on h.id = m.home_id
    join household.home_keys k on k.home_id = h.id
    where m.user_id = v_uid
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.my_homes() from public;
grant execute on function public.my_homes() to authenticated;

comment on table public.app_admins is
  'App manager. Insert only Alex: insert into public.app_admins (user_id) select id from auth.users where email = ''alex@example.com'';';
