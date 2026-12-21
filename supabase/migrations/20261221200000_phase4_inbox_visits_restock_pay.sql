-- Phase 4: rich inbox, live visits, restock/fix queue, reimbursements, and pay records.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261221180000_phase3_vault_rooms_emergency_translate.sql.

update storage.buckets
set allowed_mime_types = array[
  'image/jpeg', 'image/png', 'image/webp', 'image/svg+xml',
  'audio/mp4', 'audio/webm', 'audio/mpeg',
  'video/mp4', 'video/webm', 'video/quicktime'
]
where id = 'homebook-media';

create or replace function household.caller_sp_id(p_home uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select sp_id
  from household.memberships
  where home_id = p_home
    and user_id = (select auth.uid())
    and role = 'provider'
  limit 1;
$$;

revoke all on function household.caller_sp_id(uuid) from public, anon, authenticated;

create table if not exists household.message_reactions (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  message_id text not null,
  thread_id text not null,
  emoji text not null check (emoji in ('👍', '❤️', '✅')),
  actor_role text not null check (actor_role in ('customer', 'provider', 'co_owner')),
  actor_sp_id text not null default '',
  created_at timestamptz not null default now(),
  unique (home_id, message_id, emoji, actor_role, actor_sp_id)
);

create table if not exists household.message_reads (
  home_id uuid not null references household.homes(id) on delete cascade,
  message_id text not null,
  reader_role text not null check (reader_role in ('customer', 'provider', 'co_owner')),
  reader_sp_id text not null default '',
  seen_at timestamptz not null default now(),
  primary key (home_id, message_id, reader_role, reader_sp_id)
);

create table if not exists household.message_media (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  message_id text not null,
  kind text not null check (kind in ('voice', 'photo', 'markup')),
  media_path text not null,
  mime_type text not null,
  duration_sec numeric,
  waveform jsonb,
  transcript text,
  markup jsonb,
  created_at timestamptz not null default now()
);

create table if not exists household.visit_live (
  home_id uuid not null references household.homes(id) on delete cascade,
  visit_id text not null,
  sp_id text not null,
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  checklist jsonb not null default '[]'::jsonb,
  leave_checklist jsonb not null default '[]'::jsonb,
  proof jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (home_id, visit_id)
);

create table if not exists household.house_issues (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  kind text not null check (kind in ('restock', 'issue')),
  title text not null,
  room text not null default '',
  urgency text not null check (urgency in ('soon', 'today', 'urgent')),
  status text not null check (status in ('open', 'ordered', 'restocked', 'resolved')),
  sp_id text not null,
  visit_id text,
  media_path text,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists household.reimbursements (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  sp_id text not null,
  amount numeric not null check (amount > 0 and amount <= 2000),
  note text not null,
  receipt_path text,
  status text not null check (status in ('submitted', 'approved', 'paid', 'declined')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  paid_at timestamptz
);

create table if not exists household.pay_records (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references household.homes(id) on delete cascade,
  sp_id text not null,
  visit_id text,
  reimbursement_id uuid references household.reimbursements(id) on delete set null,
  amount numeric not null check (amount >= 0),
  method text check (method in ('venmo', 'zelle', 'apple_cash')),
  memo text not null default '',
  status text not null check (status in ('unpaid', 'requested', 'paid')),
  created_at timestamptz not null default now()
);

create index if not exists message_reactions_home_idx on household.message_reactions (home_id, message_id);
create index if not exists message_reads_home_idx on household.message_reads (home_id, message_id);
create index if not exists message_media_home_idx on household.message_media (home_id, message_id);
create index if not exists visit_live_home_idx on household.visit_live (home_id, sp_id);
create index if not exists house_issues_home_idx on household.house_issues (home_id, status);
create index if not exists reimbursements_home_idx on household.reimbursements (home_id, sp_id);
create index if not exists pay_records_home_idx on household.pay_records (home_id, sp_id);

alter table household.message_reactions enable row level security;
alter table household.message_reads enable row level security;
alter table household.message_media enable row level security;
alter table household.visit_live enable row level security;
alter table household.house_issues enable row level security;
alter table household.reimbursements enable row level security;
alter table household.pay_records enable row level security;

revoke all on household.message_reactions from public, anon, authenticated;
revoke all on household.message_reads from public, anon, authenticated;
revoke all on household.message_media from public, anon, authenticated;
revoke all on household.visit_live from public, anon, authenticated;
revoke all on household.house_issues from public, anon, authenticated;
revoke all on household.reimbursements from public, anon, authenticated;
revoke all on household.pay_records from public, anon, authenticated;

create policy message_reactions_member_select on household.message_reactions
  for select using (household.caller_home_role(home_id) is not null);
create policy message_reactions_member_write on household.message_reactions
  for insert with check (household.caller_home_role(home_id) is not null);
create policy message_reads_member_select on household.message_reads
  for select using (household.caller_home_role(home_id) is not null);
create policy message_reads_member_write on household.message_reads
  for insert with check (household.caller_home_role(home_id) is not null);
create policy message_media_member_select on household.message_media
  for select using (household.caller_home_role(home_id) is not null);
create policy message_media_member_write on household.message_media
  for insert with check (household.caller_home_role(home_id) is not null);

create policy visit_live_select on household.visit_live
  for select using (
    household.caller_is_home_admin(home_id)
    or household.caller_sp_id(home_id) = sp_id
  );
create policy visit_live_helper_write on household.visit_live
  for all using (
    household.caller_is_home_admin(home_id)
    or household.caller_sp_id(home_id) = sp_id
  )
  with check (
    household.caller_is_home_admin(home_id)
    or household.caller_sp_id(home_id) = sp_id
  );

create policy house_issues_select on household.house_issues
  for select using (
    household.caller_is_home_admin(home_id)
    or household.caller_sp_id(home_id) = sp_id
  );
create policy house_issues_helper_insert on household.house_issues
  for insert with check (
    household.caller_is_home_admin(home_id)
    or household.caller_sp_id(home_id) = sp_id
  );
create policy house_issues_admin_update on household.house_issues
  for update using (household.caller_is_home_admin(home_id))
  with check (household.caller_is_home_admin(home_id));

create policy reimbursements_select on household.reimbursements
  for select using (
    household.caller_is_home_admin(home_id)
    or household.caller_sp_id(home_id) = sp_id
  );
create policy reimbursements_helper_insert on household.reimbursements
  for insert with check (household.caller_sp_id(home_id) = sp_id);
create policy reimbursements_admin_update on household.reimbursements
  for update using (household.caller_is_home_admin(home_id))
  with check (household.caller_is_home_admin(home_id));

create policy pay_records_select on household.pay_records
  for select using (
    household.caller_is_home_admin(home_id)
    or household.caller_sp_id(home_id) = sp_id
  );
create policy pay_records_admin_write on household.pay_records
  for all using (household.caller_is_home_admin(home_id))
  with check (household.caller_is_home_admin(home_id));

create or replace function public.phase4_pull(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_sp text;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  v_role := household.caller_home_role(p_home_id);
  if v_role is null then
    raise exception 'not a member';
  end if;
  v_sp := household.caller_sp_id(p_home_id);
  return jsonb_build_object(
    'reactions', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at)
      from household.message_reactions r
      where r.home_id = p_home_id
    ), '[]'::jsonb),
    'reads', coalesce((
      select jsonb_agg(to_jsonb(d))
      from household.message_reads d
      where d.home_id = p_home_id
    ), '[]'::jsonb),
    'media', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.created_at)
      from household.message_media m
      where m.home_id = p_home_id
    ), '[]'::jsonb),
    'visits', coalesce((
      select jsonb_agg(to_jsonb(v))
      from household.visit_live v
      where v.home_id = p_home_id
        and (household.caller_is_home_admin(p_home_id) or v.sp_id = v_sp)
    ), '[]'::jsonb),
    'issues', coalesce((
      select jsonb_agg(to_jsonb(i) order by i.created_at desc)
      from household.house_issues i
      where i.home_id = p_home_id
        and (household.caller_is_home_admin(p_home_id) or i.sp_id = v_sp)
    ), '[]'::jsonb),
    'reimbursements', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.created_at desc)
      from household.reimbursements b
      where b.home_id = p_home_id
        and (household.caller_is_home_admin(p_home_id) or b.sp_id = v_sp)
    ), '[]'::jsonb),
    'pay', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.created_at desc)
      from household.pay_records p
      where p.home_id = p_home_id
        and (household.caller_is_home_admin(p_home_id) or p.sp_id = v_sp)
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.phase4_pull(uuid) from public, anon;
grant execute on function public.phase4_pull(uuid) to authenticated;

create or replace function public.visit_check_in(p_home_id uuid, p_visit_id text, p_sp_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  if household.caller_sp_id(p_home_id) is distinct from p_sp_id
     and not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  insert into household.visit_live (home_id, visit_id, sp_id, checked_in_at)
  values (p_home_id, p_visit_id, p_sp_id, now())
  on conflict (home_id, visit_id) do update
    set checked_in_at = coalesce(household.visit_live.checked_in_at, now()),
        updated_at = now();
end;
$$;

revoke all on function public.visit_check_in(uuid, text, text) from public, anon;
grant execute on function public.visit_check_in(uuid, text, text) to authenticated;

create or replace function public.reimbursement_review(p_home_id uuid, p_id uuid, p_status text)
returns void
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
  if p_status not in ('approved', 'declined', 'paid') then
    raise exception 'not allowed';
  end if;
  update household.reimbursements
  set status = p_status,
      reviewed_at = coalesce(reviewed_at, now()),
      paid_at = case when p_status = 'paid' then now() else paid_at end
  where home_id = p_home_id and id = p_id;
end;
$$;

revoke all on function public.reimbursement_review(uuid, uuid, text) from public, anon;
grant execute on function public.reimbursement_review(uuid, uuid, text) to authenticated;

comment on function public.phase4_pull(uuid) is
  'Owners and co-owners see household Phase 4 rows. Helpers see only their own visits, issues, reimbursements, and pay.';
