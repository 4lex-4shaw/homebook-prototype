-- Rate-limit the signed-out phone lookup and channel hint.
-- Both still return no user data. Expired channel rows are deleted on every write.
-- Live setup: apply after 20261231160000_phone_otp_channel.sql.

create table if not exists household.phone_rpc_limits (
  scope text primary key,
  window_start timestamptz not null,
  hits integer not null
);

alter table household.phone_rpc_limits enable row level security;
revoke all on table household.phone_rpc_limits from public, anon, authenticated;

create or replace function household.phone_rpc_client_ip()
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_headers json;
  v_xff text;
  v_parts text[];
  v_last text;
begin
  begin
    v_headers := nullif(pg_catalog.current_setting('request.headers', true), '')::json;
  exception when others then
    v_headers := null;
  end;
  v_xff := coalesce(v_headers->>'x-forwarded-for', '');
  if v_xff <> '' then
    v_parts := pg_catalog.regexp_split_to_array(v_xff, '\s*,\s*');
    if pg_catalog.cardinality(v_parts) > 0 then
      v_last := nullif(btrim(v_parts[pg_catalog.cardinality(v_parts)]), '');
    end if;
  end if;
  return left(coalesce(v_last, pg_catalog.inet_client_addr()::text, 'unknown'), 80);
end;
$$;

revoke all on function household.phone_rpc_client_ip() from public, anon, authenticated;

create or replace function household.phone_rpc_allow(p_scope text, p_limit integer, p_window interval)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hits integer;
begin
  delete from household.phone_rpc_limits
  where window_start < now() - interval '1 hour';

  insert into household.phone_rpc_limits (scope, window_start, hits)
  values (p_scope, now(), 1)
  on conflict (scope) do update
    set hits = case
          when household.phone_rpc_limits.window_start < now() - p_window then 1
          else household.phone_rpc_limits.hits + 1
        end,
        window_start = case
          when household.phone_rpc_limits.window_start < now() - p_window then now()
          else household.phone_rpc_limits.window_start
        end
  returning hits into v_hits;

  return v_hits <= p_limit;
end;
$$;

revoke all on function household.phone_rpc_allow(text, integer, interval) from public, anon, authenticated;

create or replace function public.remember_otp_channel(p_phone text, p_channel text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_digits text := nullif(household.normalize_phone_digits(p_phone), '');
  v_channel text := lower(trim(coalesce(p_channel, '')));
  v_ip text := household.phone_rpc_client_ip();
begin
  delete from household.otp_channel_hints
  where expires_at <= now();

  if v_digits is null or v_channel not in ('sms', 'whatsapp') then
    return;
  end if;
  if not household.phone_rpc_allow('channel:' || v_digits, 5, interval '10 minutes') then
    return;
  end if;
  if not household.phone_rpc_allow('channel-ip:' || v_ip, 20, interval '10 minutes') then
    return;
  end if;

  insert into household.otp_channel_hints (phone_digits, channel, expires_at)
  values (v_digits, v_channel, now() + interval '2 minutes')
  on conflict (phone_digits) do update
    set channel = excluded.channel,
        expires_at = excluded.expires_at;
end;
$$;

create or replace function public.phone_entry_status(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_digits text := nullif(household.normalize_phone_digits(p_phone), '');
  v_ip text := household.phone_rpc_client_ip();
  v_decision jsonb;
  v_kind text;
begin
  delete from household.otp_channel_hints
  where expires_at <= now();

  if v_digits is null then
    return jsonb_build_object('paired', false, 'stored', false, 'limited', false);
  end if;
  if not household.phone_rpc_allow('status:' || v_digits, 10, interval '1 minute')
     or not household.phone_rpc_allow('status-ip:' || v_ip, 30, interval '1 minute') then
    return jsonb_build_object('paired', false, 'stored', false, 'limited', true);
  end if;

  v_decision := household.phone_signin_decision(p_phone);
  v_kind := coalesce(v_decision ->> 'decision', '');
  return jsonb_build_object(
    'paired', v_kind = 'existing_auth',
    'stored', v_kind in ('blocked', 'ambiguous', 'existing_auth'),
    'limited', false
  );
end;
$$;

revoke all on function public.remember_otp_channel(text, text) from public;
grant execute on function public.remember_otp_channel(text, text) to anon, authenticated;
revoke all on function public.phone_entry_status(text) from public;
grant execute on function public.phone_entry_status(text) to anon, authenticated;

notify pgrst, 'reload schema';
