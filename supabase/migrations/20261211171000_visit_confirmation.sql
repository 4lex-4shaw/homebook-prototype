-- A provider confirms a visit by presenting a one-time token. The household key is not in the link.
-- The token is stored only as a SHA-256 hash. Other homes cannot read or answer it.

create table if not exists household.confirmations (
  token_hash text primary key,
  home_id uuid not null references household.homes (id) on delete cascade,
  visit_id text not null,
  status text not null default 'pending',
  summary text not null,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  constraint confirmations_status_check check (status = any (array['pending', 'yes', 'no']::text[])),
  constraint confirmations_visit_id_check check (visit_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint confirmations_summary_len check (char_length(summary) between 1 and 500)
);

create index if not exists confirmations_home_id_idx on household.confirmations (home_id);

alter table household.confirmations enable row level security;
revoke all on table household.confirmations from public, anon, authenticated;

create or replace function household.token_hash(p_token text)
returns text
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{22,64}$' then
    raise exception 'invalid confirmation';
  end if;
  return encode(extensions.digest(convert_to(p_token, 'utf8'), 'sha256'), 'hex');
end;
$$;

revoke all on function household.token_hash(text) from public, anon, authenticated;

create or replace function public.confirmation_create(p_key text, p_token text, p_visit_id text, p_summary text)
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
  v_hash := household.token_hash(p_token);
  insert into household.confirmations (token_hash, home_id, visit_id, summary)
  values (v_hash, v_home, p_visit_id, btrim(p_summary))
  on conflict (token_hash) do update
    set summary = excluded.summary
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
  return pg_catalog.jsonb_build_object('status', v_row.status, 'summary', v_row.summary);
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
  return pg_catalog.jsonb_build_object('status', v_row.status, 'summary', v_row.summary);
end;
$$;

create or replace function public.confirmation_status(p_key text, p_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  perform household.hit_limit('confirm-status:' || household.client_ip(), 240, interval '1 hour');
  select c.status into v_status
  from household.confirmations c
  join household.homes h on h.id = c.home_id
  where c.token_hash = household.token_hash(p_token)
    and h.key_hash = household.key_hash(p_key);
  if not found then
    return 'missing';
  end if;
  return v_status;
end;
$$;

revoke all on function public.confirmation_create(text, text, text, text) from public;
revoke all on function public.confirmation_preview(text) from public;
revoke all on function public.confirmation_yes(text) from public;
revoke all on function public.confirmation_status(text, text) from public;

grant execute on function public.confirmation_create(text, text, text, text) to anon, authenticated;
grant execute on function public.confirmation_preview(text) to anon, authenticated;
grant execute on function public.confirmation_yes(text) to anon, authenticated;
grant execute on function public.confirmation_status(text, text) to anon, authenticated;

comment on function public.confirmation_create(text, text, text, text) is
  'Store a pending provider confirmation for one household. The token is hashed.';
comment on function public.confirmation_preview(text) is
  'Show one confirmation to the person who has its token.';
comment on function public.confirmation_yes(text) is
  'Mark one confirmation YES. The visit is booked only after this.';
comment on function public.confirmation_status(text, text) is
  'Read one confirmation for the household that created it.';
