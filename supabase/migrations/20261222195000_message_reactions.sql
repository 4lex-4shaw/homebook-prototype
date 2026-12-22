-- Chat reactions must reach the other person.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261222194000_accept_invite_requires_sign_in.sql.

create or replace function public.toggle_message_reaction(
  p_home_id uuid,
  p_message_id text,
  p_thread_id text,
  p_emoji text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_sp text;
  v_actor text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_emoji not in ('👍', '❤️', '✅') then
    raise exception 'invalid reaction';
  end if;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;
  if v_role is null then
    raise exception 'not a member';
  end if;
  v_actor := case when v_role = 'provider' then 'provider' when v_role = 'co_owner' then 'co_owner' else 'customer' end;
  if exists (
    select 1 from household.message_reactions
    where home_id = p_home_id
      and message_id = p_message_id
      and emoji = p_emoji
      and actor_role = v_actor
      and actor_sp_id = coalesce(v_sp, '')
  ) then
    delete from household.message_reactions
    where home_id = p_home_id
      and message_id = p_message_id
      and emoji = p_emoji
      and actor_role = v_actor
      and actor_sp_id = coalesce(v_sp, '');
  else
    insert into household.message_reactions (home_id, message_id, thread_id, emoji, actor_role, actor_sp_id)
    values (p_home_id, p_message_id, p_thread_id, p_emoji, v_actor, coalesce(v_sp, ''));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.toggle_message_reaction(uuid, text, text, text) from public, anon;
grant execute on function public.toggle_message_reaction(uuid, text, text, text) to authenticated;
