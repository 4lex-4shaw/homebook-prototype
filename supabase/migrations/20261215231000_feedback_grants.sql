-- Least privilege on the feedback tables, a reviewer email that follows the JWT,
-- and a cap on anonymous ticket inserts.
-- Apply after 20261215230000_member_access.sql.

revoke all on table public.feedback_tickets from public, anon, authenticated;
revoke all on table public.ticket_events from public, anon, authenticated;
revoke all on table public.ticket_builds from public, anon, authenticated;
revoke all on table public.app_admins from public, anon, authenticated;

do $view$
begin
  if to_regclass('public.ticket_status') is not null then
    execute 'revoke all on table public.ticket_status from public, anon, authenticated';
    execute 'grant select on table public.ticket_status to authenticated';
  end if;
end
$view$;

-- Anon can file a ticket and cannot read the queue. Reviewers select and insert events.
-- No update, delete, truncate, references, or trigger grants.
grant insert on table public.feedback_tickets to anon;
grant select, insert on table public.feedback_tickets to authenticated;
grant select, insert on table public.ticket_events to authenticated;
grant select on table public.ticket_builds to authenticated;

do $reviewers$
begin
  if to_regclass('public.app_reviewers') is not null then
    execute 'revoke all on table public.app_reviewers from public, anon, authenticated';
    execute 'drop table public.app_reviewers';
  end if;
end
$reviewers$;

create or replace function public.force_reviewer_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') = 'service_role'
     or coalesce(auth.jwt() ->> 'role', '') = 'service_role'
  then
    if new.reviewer_email is null or btrim(new.reviewer_email) = '' then
      new.reviewer_email := 'automation';
    end if;
    return new;
  end if;
  new.reviewer_email := coalesce(nullif(btrim(coalesce(auth.jwt() ->> 'email', '')), ''), 'automation');
  return new;
end;
$$;

revoke all on function public.force_reviewer_email() from public, anon, authenticated;

drop trigger if exists ticket_events_force_reviewer on public.ticket_events;
create trigger ticket_events_force_reviewer
  before insert on public.ticket_events
  for each row execute function public.force_reviewer_email();

create or replace function public.limit_feedback_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform household.hit_limit(
    'feedback:' || coalesce(auth.uid()::text, household.client_ip()),
    30,
    interval '1 hour'
  );
  return new;
end;
$$;

revoke all on function public.limit_feedback_insert() from public, anon, authenticated;

drop trigger if exists feedback_tickets_rate on public.feedback_tickets;
create trigger feedback_tickets_rate
  before insert on public.feedback_tickets
  for each row execute function public.limit_feedback_insert();

notify pgrst, 'reload schema';
