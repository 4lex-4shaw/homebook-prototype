-- Stream household.message_reads over Supabase Realtime so both sender and
-- recipient concurrently see Read / Unread updates as soon as any intended
-- recipient opens a thread.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261225020000_remove_visit_window_auto_lock.sql.

alter table household.message_reads enable row level security;

drop policy if exists message_reads_select_own_home on household.message_reads;

create policy message_reads_select_own_home
on household.message_reads
for select
to authenticated
using (
  exists (
    select 1
    from household.home_messages m
    where m.home_id = household.message_reads.home_id
      and m.id = household.message_reads.message_id
      and (select household.can_read_home_message(m.home_id, m.sp_id))
  )
);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'household'
      and tablename = 'message_reads'
  ) then
    alter publication supabase_realtime add table household.message_reads;
  end if;
end $$;

notify pgrst, 'reload schema';
