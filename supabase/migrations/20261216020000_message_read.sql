-- Realtime evaluates home_messages SELECT as the signed-in role.
-- That policy read household.memberships directly, and authenticated has no
-- SELECT on memberships, so realtime.apply_rls raised permission denied and
-- delivered no inserts. The helper reads memberships as its owner.
-- Apply after 20261216001054_anon_execute.sql.
-- household.home_messages is the only table in supabase_realtime.

create or replace function household.can_read_home_message(p_home uuid, p_sp text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.memberships m
    where m.home_id = p_home
      and m.user_id = (select auth.uid())
      and (
        m.role = 'customer'
        or (
          m.role = 'provider'
          and m.sp_id is not null
          and m.sp_id = p_sp
        )
      )
  );
$$;

comment on function household.can_read_home_message(uuid, text) is
  'True when the caller may read one home message. Customers read every thread in their home. A provider reads only rows whose sp_id matches their membership.';

revoke all on function household.can_read_home_message(uuid, text) from public, anon;
grant execute on function household.can_read_home_message(uuid, text) to authenticated;

drop policy if exists home_messages_select_own_threads on household.home_messages;

create policy home_messages_select_own_threads
on household.home_messages
for select
to authenticated
using ((select household.can_read_home_message(home_id, sp_id)));

notify pgrst, 'reload schema';
