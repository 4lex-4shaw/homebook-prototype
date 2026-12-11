-- The first confirmation can carry the profile the inviter already filled in.
-- The recipient only sees it after they confirm.

alter table household.confirmations
  add column if not exists profile jsonb;

alter table household.confirmations
  drop constraint if exists confirmations_profile_size;

alter table household.confirmations
  add constraint confirmations_profile_size check (
    profile is null
    or (jsonb_typeof(profile) = 'object' and octet_length(profile::text) <= 8000)
  );

drop function if exists public.confirmation_create(text, text, text, text);

create or replace function public.confirmation_create(
  p_key text,
  p_token text,
  p_visit_id text,
  p_summary text,
  p_profile jsonb default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_home uuid;
  v_hash text;
begin
  perform household.hit_limit('confirm-create:' || household.client_ip(), 60, interval '1 hour');
  select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  if not found then
    raise exception 'home not found';
  end if;
  if p_visit_id is null or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid confirmation';
  end if;
  if p_summary is null or char_length(btrim(p_summary)) < 1 or char_length(p_summary) > 500 then
    raise exception 'invalid confirmation';
  end if;
  if p_profile is not null and (jsonb_typeof(p_profile) <> 'object' or octet_length(p_profile::text) > 8000) then
    raise exception 'invalid confirmation';
  end if;
  v_hash := household.token_hash(p_token);
  insert into household.confirmations (token_hash, home_id, visit_id, summary, profile)
  values (v_hash, v_home, p_visit_id, btrim(p_summary), p_profile)
  on conflict (token_hash) do update
    set
      summary = excluded.summary,
      profile = coalesce(excluded.profile, household.confirmations.profile)
    where household.confirmations.home_id = excluded.home_id
      and household.confirmations.status = 'pending';
end;
$$;

create or replace function public.confirmation_preview(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row household.confirmations;
begin
  perform household.hit_limit('confirm-read:' || household.client_ip(), 120, interval '1 hour');
  select * into v_row from household.confirmations where token_hash = household.token_hash(p_token);
  if not found then
    return null;
  end if;
  return pg_catalog.jsonb_build_object(
    'status', v_row.status,
    'summary', v_row.summary,
    'profile', case when v_row.status = 'yes' then v_row.profile else null end
  );
end;
$$;

create or replace function public.confirmation_yes(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row household.confirmations;
begin
  perform household.hit_limit('confirm-yes:' || household.client_ip(), 30, interval '1 hour');
  update household.confirmations
  set status = 'yes', answered_at = pg_catalog.now()
  where token_hash = household.token_hash(p_token)
    and status = 'pending'
  returning * into v_row;
  if not found then
    select * into v_row from household.confirmations where token_hash = household.token_hash(p_token);
  end if;
  if not found then
    return null;
  end if;
  return pg_catalog.jsonb_build_object('status', v_row.status, 'summary', v_row.summary, 'profile', v_row.profile);
end;
$$;

revoke all on function public.confirmation_create(text, text, text, text, jsonb) from public;
grant execute on function public.confirmation_create(text, text, text, text, jsonb) to anon, authenticated;

comment on function public.confirmation_create(text, text, text, text, jsonb) is
  'Store a pending confirmation and, on the first text, the profile the inviter already filled in.';
