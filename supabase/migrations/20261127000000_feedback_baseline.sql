-- Local stacks start empty. The live project already has these feedback tables,
-- so every statement is safe to re-run. Later migrations alter ticket_events and
-- grant access to feedback_tickets.
-- Do not apply this from the coding agent against production.

create table if not exists public.feedback_tickets (
  id uuid primary key,
  created_at timestamptz not null default now(),
  title text not null,
  body text not null,
  type text not null,
  severity text,
  flow text not null default '',
  step text not null default '',
  screen text not null default '',
  route text not null default '',
  role text not null default '',
  tester_name text,
  context jsonb,
  app_version text
);

create table if not exists public.ticket_events (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.feedback_tickets (id),
  created_at timestamptz not null default now(),
  decision text not null,
  note text,
  reviewer_email text,
  constraint ticket_events_decision_check check (decision = any (array[
    'approved',
    'disapproved',
    'reopened'
  ]::text[]))
);

alter table public.feedback_tickets enable row level security;
alter table public.ticket_events enable row level security;

create table if not exists public.app_reviewers (
  email text primary key
);

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.app_admins enable row level security;

create or replace function public.is_reviewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_admins
    where user_id = (select auth.uid())
  );
$$;
