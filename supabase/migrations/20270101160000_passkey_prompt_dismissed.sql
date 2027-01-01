-- Face ID setup skip, home-page prompt dismissal, and registration markers
-- are account state, not device storage. Skipping first-run setup is separate
-- from dismissing the later home prompt, so a new user who taps Not now once
-- can still be offered Face ID on the home page.
-- Adding nullable columns is safe on existing account_onboarding rows.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261231180000_account_onboarding.sql.

alter table household.account_onboarding
  add column if not exists passkey_prompt_dismissed_at timestamptz;

alter table household.account_onboarding
  add column if not exists passkey_setup_skipped_at timestamptz;

alter table household.account_onboarding
  add column if not exists passkey_registered_at timestamptz;

drop policy if exists account_onboarding_self_insert on household.account_onboarding;
create policy account_onboarding_self_insert
  on household.account_onboarding
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists account_onboarding_self_update on household.account_onboarding;
create policy account_onboarding_self_update
  on household.account_onboarding
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant insert (
  user_id,
  passkey_prompt_dismissed_at,
  passkey_setup_skipped_at,
  passkey_registered_at,
  created_at,
  updated_at
) on table household.account_onboarding to authenticated;

grant update (
  passkey_prompt_dismissed_at,
  passkey_setup_skipped_at,
  passkey_registered_at,
  updated_at
) on table household.account_onboarding to authenticated;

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
  v_passkey_prompt_dismissed_at timestamptz;
  v_passkey_setup_skipped_at timestamptz;
  v_passkey_registered_at timestamptz;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;

  v_has_membership := household.account_has_home_membership(v_uid);
  v_has_provider_profile := household.account_has_provider_profile(v_uid);

  select
    completed_at is not null,
    passkey_prompt_dismissed_at,
    passkey_setup_skipped_at,
    passkey_registered_at
    into
      v_completed,
      v_passkey_prompt_dismissed_at,
      v_passkey_setup_skipped_at,
      v_passkey_registered_at
  from household.account_onboarding
  where user_id = v_uid;

  v_completed := coalesce(v_completed, false);

  return jsonb_build_object(
    'completed', v_completed,
    'has_membership', v_has_membership,
    'has_provider_profile', v_has_provider_profile,
    'established', v_has_membership or v_has_provider_profile,
    'passkey_prompt_dismissed_at', v_passkey_prompt_dismissed_at,
    'passkey_setup_skipped_at', v_passkey_setup_skipped_at,
    'passkey_registered_at', v_passkey_registered_at
  );
end;
$$;

revoke all on function public.my_account_onboarding() from public, anon;
grant execute on function public.my_account_onboarding() to authenticated, service_role;

create or replace function public.dismiss_passkey_prompt()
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

  insert into household.account_onboarding (user_id, passkey_prompt_dismissed_at, updated_at)
  values (v_uid, now(), now())
  on conflict (user_id) do update
    set passkey_prompt_dismissed_at = coalesce(
          household.account_onboarding.passkey_prompt_dismissed_at,
          excluded.passkey_prompt_dismissed_at
        ),
        updated_at = now();

  return public.my_account_onboarding();
end;
$$;

revoke all on function public.dismiss_passkey_prompt() from public, anon;
grant execute on function public.dismiss_passkey_prompt() to authenticated, service_role;

create or replace function public.skip_passkey_setup()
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

  insert into household.account_onboarding (user_id, passkey_setup_skipped_at, updated_at)
  values (v_uid, now(), now())
  on conflict (user_id) do update
    set passkey_setup_skipped_at = coalesce(
          household.account_onboarding.passkey_setup_skipped_at,
          excluded.passkey_setup_skipped_at
        ),
        updated_at = now();

  return public.my_account_onboarding();
end;
$$;

revoke all on function public.skip_passkey_setup() from public, anon;
grant execute on function public.skip_passkey_setup() to authenticated, service_role;

create or replace function public.mark_passkey_registered()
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

  insert into household.account_onboarding (user_id, passkey_registered_at, updated_at)
  values (v_uid, now(), now())
  on conflict (user_id) do update
    set passkey_registered_at = coalesce(
          household.account_onboarding.passkey_registered_at,
          excluded.passkey_registered_at
        ),
        updated_at = now();

  return public.my_account_onboarding();
end;
$$;

revoke all on function public.mark_passkey_registered() from public, anon;
grant execute on function public.mark_passkey_registered() to authenticated, service_role;

create or replace function public.clear_passkey_registered()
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

  update household.account_onboarding
    set passkey_registered_at = null,
        updated_at = now()
  where user_id = v_uid;

  return public.my_account_onboarding();
end;
$$;

revoke all on function public.clear_passkey_registered() from public, anon;
grant execute on function public.clear_passkey_registered() to authenticated, service_role;

notify pgrst, 'reload schema';
