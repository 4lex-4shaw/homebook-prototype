-- A signed-in person can read the tickets they sent, and the status of those tickets.
-- Reviewers (app_admins, via is_reviewer) still read every ticket.
-- Anonymous notes stay unowned and stay invisible to everyone except reviewers.
-- Apply on project homebook-feedback after 20261216021311_address_claim_followup.sql.

alter table public.feedback_tickets
  add column if not exists submitter_id uuid references auth.users (id) on delete set null;

comment on column public.feedback_tickets.submitter_id is
  'Account that sent the note. Stamped from auth.uid() on insert. Null when the sender was signed out; only reviewers can read those rows.';

create index if not exists feedback_tickets_submitter_id_idx
  on public.feedback_tickets (submitter_id)
  where submitter_id is not null;

create or replace function public.stamp_feedback_submitter()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') = 'service_role'
     or coalesce(auth.jwt() ->> 'role', '') = 'service_role'
  then
    return new;
  end if;
  new.submitter_id := auth.uid();
  return new;
end;
$$;

revoke all on function public.stamp_feedback_submitter() from public, anon, authenticated;

drop trigger if exists feedback_tickets_stamp_submitter on public.feedback_tickets;
create trigger feedback_tickets_stamp_submitter
  before insert on public.feedback_tickets
  for each row execute function public.stamp_feedback_submitter();

drop policy if exists tickets_read_own on public.feedback_tickets;
create policy tickets_read_own on public.feedback_tickets
  for select to authenticated
  using (submitter_id = (select auth.uid()));

-- Status lives on ticket_events. Without this, a person's own ticket would always look pending.
drop policy if exists events_read_own on public.ticket_events;
create policy events_read_own on public.ticket_events
  for select to authenticated
  using (
    exists (
      select 1
      from public.feedback_tickets as ticket
      where ticket.id = ticket_events.ticket_id
        and ticket.submitter_id = (select auth.uid())
    )
  );

notify pgrst, 'reload schema';
