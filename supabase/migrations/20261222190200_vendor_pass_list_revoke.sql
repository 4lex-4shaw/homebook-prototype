-- Guest passes must revoke on the server and list on every owner device.
-- Opening a pass dropped the local id, so Revoke never called revoke_vendor_pass.
-- Second devices never saw the pass because the list lived only in localStorage.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261222190100_revoke_removed_helper_invites.sql.

create or replace function public.list_vendor_passes(p_home_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'vendor_name', p.vendor_name,
    'purpose', p.purpose,
    'starts_at', p.starts_at,
    'ends_at', p.ends_at,
    'revoked_at', p.revoked_at,
    'entry_notes', p.entry_notes,
    'task_note', p.task_note
  ) order by p.created_at desc), '[]'::jsonb)
  into v_rows
  from household.vendor_passes p
  where p.home_id = p_home_id;
  return v_rows;
end;
$$;

revoke all on function public.list_vendor_passes(uuid) from public, anon;
grant execute on function public.list_vendor_passes(uuid) to authenticated;

create or replace function public.revoke_vendor_pass_by_token(p_home_id uuid, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if p_token is null or length(trim(p_token)) < 8 then
    raise exception 'pass not found';
  end if;
  update household.vendor_passes
  set revoked_at = now()
  where home_id = p_home_id
    and token_hash = household.token_hash(p_token)
    and revoked_at is null;
  if not found then
    -- Already revoked is success: the pass is off.
    if exists (
      select 1 from household.vendor_passes
      where home_id = p_home_id and token_hash = household.token_hash(p_token)
    ) then
      return jsonb_build_object('ok', true);
    end if;
    raise exception 'pass not found';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.revoke_vendor_pass_by_token(uuid, text) from public, anon;
grant execute on function public.revoke_vendor_pass_by_token(uuid, text) to authenticated;

comment on function public.list_vendor_passes(uuid) is
  'Home admins list guest passes, including revoked ones, without returning the raw token.';
comment on function public.revoke_vendor_pass_by_token(uuid, text) is
  'Home admins revoke a guest pass by the share token when the local pass id was lost.';
