-- Let an unauthenticated recipient open a live magic invite by token.
-- Also store a co-owner name and accept a phone or email contact.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261221200000_phase4_inbox_visits_restock_pay.sql.

create or replace function public.open_magic_invite(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row household.magic_invites;
  v_home household.homes;
begin
  if p_token is null or length(trim(p_token)) < 8 then
    return jsonb_build_object('status', 'expired');
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token);
  if not found or v_row.revoked_at is not null or v_row.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  select * into v_home from household.homes where id = v_row.home_id;
  return jsonb_build_object(
    'status', 'open',
    'helper_name', v_row.helper_name,
    'role_label', v_row.role_label,
    'language', v_row.language,
    'home_name', coalesce(v_home.name, 'Home'),
    'address', coalesce(v_home.address, ''),
    'contact', v_row.contact,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at
  );
end;
$$;

revoke all on function public.open_magic_invite(text) from public;
grant execute on function public.open_magic_invite(text) to anon, authenticated;

comment on function public.open_magic_invite(text) is
  'Returns the helper name, home, and contact for a live invite token so another phone can open #/invite/<token>. Expired tokens return status expired.';

drop function if exists public.invite_co_owner(uuid, text);

create or replace function public.invite_co_owner(
  p_home_id uuid,
  p_email text,
  p_name text default 'Co-owner'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_contact text := trim(p_email);
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_owner(p_home_id) then
    raise exception 'not allowed';
  end if;
  if v_contact = '' then
    raise exception 'contact required';
  end if;
  if position('@' in v_contact) > 0 then
    v_contact := lower(v_contact);
  end if;
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into household.magic_invites (
    home_id, token_hash, helper_name, role_label, language, contact, created_by, expires_at
  ) values (
    p_home_id,
    household.token_hash(v_token),
    left(coalesce(nullif(trim(p_name), ''), 'Co-owner'), 120),
    'co_owner',
    'en',
    left(v_contact, 160),
    v_uid,
    now() + interval '14 days'
  );
  return jsonb_build_object('ok', true, 'token', v_token);
end;
$$;

revoke all on function public.invite_co_owner(uuid, text, text) from public, anon;
grant execute on function public.invite_co_owner(uuid, text, text) to authenticated;
