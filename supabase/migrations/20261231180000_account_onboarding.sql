-- First-run "Three things to start" is account state, not device storage.
-- Log out clears localStorage, so a returning user must be recognized from
-- household memberships, a provider profile, or this completion marker.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261231170000_phone_otp_rate_limit.sql.

create table if not exists household.account_onboarding (
  user_id uuid primary key references auth.users (id) on delete cascade,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table household.account_onboarding enable row level security;

revoke all on table household.account_onboarding from public, anon, authenticated;

drop policy if exists account_onboarding_self_select on household.account_onboarding;
create policy account_onboarding_self_select
  on household.account_onboarding
  for select
  to authenticated
  using (user_id = (select auth.uid()));

grant select on table household.account_onboarding to authenticated;

alter table household.account_onboarding replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'household'
      and tablename = 'account_onboarding'
  ) then
    alter publication supabase_realtime add table household.account_onboarding;
  end if;
end;
$$;

-- Accounts that already belong to a home, or already have a provider profile,
-- are returning users. New sign-ups after this migration are not backfilled.
-- household.provider_accounts.user_id is not an auth.users foreign key, so skip
-- orphan profile rows. Do not delete or rewrite those provider_accounts rows.
insert into household.account_onboarding (user_id, completed_at)
select distinct existing.user_id, now()
from (
  select user_id from household.memberships
  union
  select user_id from household.provider_memberships
  union
  select user_id from household.provider_accounts
) existing
join auth.users u on u.id = existing.user_id
where existing.user_id is not null
on conflict (user_id) do update
  set completed_at = coalesce(household.account_onboarding.completed_at, excluded.completed_at),
      updated_at = now();

create or replace function household.account_has_home_membership(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from household.memberships where user_id = p_uid
  ) or exists (
    select 1 from household.provider_memberships where user_id = p_uid
  );
$$;

revoke all on function household.account_has_home_membership(uuid) from public, anon, authenticated;

create or replace function household.account_has_provider_profile(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from household.provider_accounts where user_id = p_uid
  );
$$;

revoke all on function household.account_has_provider_profile(uuid) from public, anon, authenticated;

create or replace function public.my_account_onboarding()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_completed boolean := false;
  v_has_membership boolean := false;
  v_has_provider_profile boolean := false;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;

  v_has_membership := household.account_has_home_membership(v_uid);
  v_has_provider_profile := household.account_has_provider_profile(v_uid);

  select completed_at is not null
    into v_completed
  from household.account_onboarding
  where user_id = v_uid;

  v_completed := coalesce(v_completed, false);

  return jsonb_build_object(
    'completed', v_completed,
    'has_membership', v_has_membership,
    'has_provider_profile', v_has_provider_profile,
    'established', v_has_membership or v_has_provider_profile
  );
end;
$$;

revoke all on function public.my_account_onboarding() from public, anon;
grant execute on function public.my_account_onboarding() to authenticated, service_role;

create or replace function public.complete_account_onboarding()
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
  if not exists (select 1 from auth.users where id = v_uid) then
    raise exception 'sign in first';
  end if;

  insert into household.account_onboarding (user_id, completed_at, updated_at)
  values (v_uid, now(), now())
  on conflict (user_id) do update
    set completed_at = coalesce(household.account_onboarding.completed_at, excluded.completed_at),
        updated_at = now();

  return public.my_account_onboarding();
end;
$$;

revoke all on function public.complete_account_onboarding() from public, anon;
grant execute on function public.complete_account_onboarding() to authenticated, service_role;

notify pgrst, 'reload schema';
