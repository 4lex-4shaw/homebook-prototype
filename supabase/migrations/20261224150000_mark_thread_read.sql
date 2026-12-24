-- Opening a chat thread must record that the other person's messages were seen.
-- The sender then reads those receipts through phase4_pull.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261223185000_provider_visit_ownership.sql.

create or replace function public.mark_thread_read(p_home_id uuid, p_thread_id text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_sp text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or p_thread_id is null or p_thread_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid record id';
  end if;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;
  if v_role is null then
    raise exception 'not a member';
  end if;
  if v_role = 'provider' and (v_sp is null or p_thread_id <> ('thread-' || v_sp)) then
    raise exception 'not allowed';
  end if;
  insert into household.message_reads (home_id, message_id, reader_role, reader_sp_id, seen_at)
  select
    m.home_id,
    m.id,
    v_role,
    coalesce(v_sp, ''),
    now()
  from household.home_messages m
  where m.home_id = p_home_id
    and m.thread_id = p_thread_id
    and (
      (v_role = 'provider' and m.author_role <> 'provider')
      or (v_role <> 'provider' and m.author_role = 'provider')
    )
  on conflict (home_id, message_id, reader_role, reader_sp_id)
  do update set seen_at = excluded.seen_at;
end;
$$;

revoke all on function public.mark_thread_read(uuid, text) from public, anon;
grant execute on function public.mark_thread_read(uuid, text) to authenticated;

comment on function public.mark_thread_read(uuid, text) is
  'Record that the signed-in member opened this thread and saw the other side of the conversation.';
