-- Phone-first sign-in: remember the SMS/WhatsApp choice for the Send SMS hook,
-- and tell the signed-out client whether a number is paired or only stored.
-- The Before User Created guard stays unchanged.
-- Live setup: apply this migration, then redeploy auth-send-sms.

create table if not exists household.otp_channel_hints (
  phone_digits text primary key,
  channel text not null check (channel in ('sms', 'whatsapp')),
  expires_at timestamptz not null
);

alter table household.otp_channel_hints enable row level security;

revoke all on table household.otp_channel_hints from public, anon, authenticated;

create or replace function public.remember_otp_channel(p_phone text, p_channel text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_digits text := nullif(household.normalize_phone_digits(p_phone), '');
  v_channel text := lower(trim(coalesce(p_channel, '')));
begin
  if v_digits is null or v_channel not in ('sms', 'whatsapp') then
    return;
  end if;
  insert into household.otp_channel_hints (phone_digits, channel, expires_at)
  values (v_digits, v_channel, now() + interval '10 minutes')
  on conflict (phone_digits) do update
    set channel = excluded.channel,
        expires_at = excluded.expires_at;
end;
$$;

revoke all on function public.remember_otp_channel(text, text) from public;
grant execute on function public.remember_otp_channel(text, text) to anon, authenticated;

create or replace function public.consume_otp_channel(p_phone text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_digits text := nullif(household.normalize_phone_digits(p_phone), '');
  v_channel text;
begin
  if v_digits is null then
    return 'sms';
  end if;
  delete from household.otp_channel_hints
  where phone_digits = v_digits
    and expires_at > now()
  returning channel into v_channel;
  delete from household.otp_channel_hints
  where expires_at <= now();
  return coalesce(v_channel, 'sms');
end;
$$;

revoke all on function public.consume_otp_channel(text) from public, anon, authenticated;
grant execute on function public.consume_otp_channel(text) to service_role;

create or replace function public.phone_entry_status(p_phone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_decision jsonb := household.phone_signin_decision(p_phone);
  v_kind text := coalesce(v_decision ->> 'decision', '');
begin
  return jsonb_build_object(
    'paired', v_kind = 'existing_auth',
    'stored', v_kind in ('blocked', 'ambiguous', 'existing_auth')
  );
end;
$$;

revoke all on function public.phone_entry_status(text) from public;
grant execute on function public.phone_entry_status(text) to anon, authenticated;

notify pgrst, 'reload schema';
