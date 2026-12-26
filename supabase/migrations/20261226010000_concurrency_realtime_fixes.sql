-- Concurrency and Realtime gap fixes for Homebook.
-- 1. Providers can SELECT only their own home-scoped records so Realtime delivers
--    visit and note CTAs without waiting on the 12s provider_pull poll.
-- 2. Address-join approvals grant co-owner / home-admin parity, with a backfill
--    that never demotes an existing owner or rewrites provider rows.
-- 3. CTA tables join supabase_realtime with home-scoped SELECT policies.
-- Apply after 20261225230000_realtime_rls_helper_grants.sql.
-- Do not apply this from the coding agent against production.

-- ---------------------------------------------------------------------------
-- Helpers used by Realtime RLS. SECURITY DEFINER + empty search_path.
-- ---------------------------------------------------------------------------

create or replace function household.caller_home_role(p_home uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select m.role
      from household.memberships m
      where m.home_id = p_home
        and m.user_id = (select auth.uid())
        and (
          (m.role = 'customer' and m.is_owner)
          or m.role = 'co_owner'
          or (
            m.role = 'provider'
            and m.sp_id is not null
            and not household.provider_lacks_home_access(m.home_id, m.sp_id)
          )
        )
      limit 1
    ),
    case
      when household.provider_sp_id(p_home, (select auth.uid())) is not null then 'provider'
      else null
    end
  );
$$;

revoke all on function household.caller_home_role(uuid) from public, anon;
grant execute on function household.caller_home_role(uuid) to authenticated;

create or replace function household.caller_can_select_provider_record(
  p_home uuid,
  p_kind text,
  p_record_id text,
  p_payload jsonb
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sp text;
  v_provider jsonb;
  v_kinds text[];
  v_kind text;
begin
  if p_home is null or (select auth.uid()) is null then
    return false;
  end if;
  v_sp := household.provider_sp_id(p_home, (select auth.uid()));
  if v_sp is null then
    return false;
  end if;
  if p_kind = 'provider' then
    return p_record_id = v_sp;
  end if;
  if p_kind = 'visit' then
    return coalesce(p_payload->>'spId', '') = v_sp;
  end if;
  if p_kind is distinct from 'note' then
    return false;
  end if;
  select payload into v_provider
  from household.records
  where home_id = p_home
    and kind = 'provider'
    and record_id = v_sp
    and deleted_at is null;
  v_kind := v_provider->>'kind';
  v_kinds := household.provider_kind_list(coalesce(v_provider, '{}'::jsonb));
  if coalesce(array_length(v_kinds, 1), 0) = 0 and v_kind is not null then
    v_kinds := array[v_kind];
  end if;
  return exists (
    select 1
    from unnest(v_kinds) as allowed(kind)
    where household.note_visible_to_provider(coalesce(p_payload, '{}'::jsonb), v_sp, allowed.kind)
  );
end;
$$;

revoke all on function household.caller_can_select_provider_record(uuid, text, text, jsonb) from public, anon;
grant execute on function household.caller_can_select_provider_record(uuid, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- P0 #1 Provider records SELECT for Realtime. Admin policy stays in place.
-- ---------------------------------------------------------------------------

drop policy if exists records_provider_select on household.records;
create policy records_provider_select
on household.records
for select
to authenticated
using (
  household.caller_can_select_provider_record(home_id, kind, record_id, payload)
);

grant select on table household.records to authenticated;
alter table household.records replica identity full;

-- ---------------------------------------------------------------------------
-- P0 #2 Join-approved members become co-owners / home admins.
-- ---------------------------------------------------------------------------

create or replace function public.approve_join_request(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.home_join_requests;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('decide-join:' || v_uid::text, 30, interval '1 hour');
  select * into v_row from household.home_join_requests where id = p_id and status = 'pending';
  if not found then
    raise exception 'request not found';
  end if;
  if not household.caller_is_home_admin(v_row.home_id) then
    raise exception 'not allowed';
  end if;
  insert into household.memberships (home_id, user_id, role, is_owner)
  values (v_row.home_id, v_row.requester_id, 'co_owner', false)
  on conflict (home_id, user_id) do update
    set role = 'co_owner', sp_id = null, is_owner = false
    where household.memberships.role = 'provider'
       or (household.memberships.role = 'customer' and household.memberships.is_owner = false);
  update household.home_join_requests
  set status = 'approved', decided_at = pg_catalog.now(), decided_by = v_uid
  where id = p_id;
end;
$$;

revoke all on function public.approve_join_request(uuid) from public, anon;
grant execute on function public.approve_join_request(uuid) to authenticated;

-- Backfill approved join-request members. Never demote is_owner = true rows
-- and never rewrite provider memberships.
update household.memberships m
set role = 'co_owner',
    is_owner = false,
    sp_id = null
where m.role = 'customer'
  and m.is_owner = false
  and exists (
    select 1
    from household.home_join_requests r
    where r.home_id = m.home_id
      and r.requester_id = m.user_id
      and r.status = 'approved'
  );

-- ---------------------------------------------------------------------------
-- RLS SELECT so Realtime only delivers authorized home rows.
-- ---------------------------------------------------------------------------

drop policy if exists magic_invites_admin_select on household.magic_invites;
create policy magic_invites_admin_select
on household.magic_invites
for select
to authenticated
using (household.caller_is_home_admin(home_id));

drop policy if exists vendor_passes_admin_select on household.vendor_passes;
create policy vendor_passes_admin_select
on household.vendor_passes
for select
to authenticated
using (household.caller_is_home_admin(home_id));

drop policy if exists home_join_requests_select on household.home_join_requests;
create policy home_join_requests_select
on household.home_join_requests
for select
to authenticated
using (
  household.caller_is_home_admin(home_id)
  or requester_id = (select auth.uid())
);

drop policy if exists home_transfers_select on household.home_transfers;
create policy home_transfers_select
on household.home_transfers
for select
to authenticated
using (
  from_user = (select auth.uid())
  or to_user = (select auth.uid())
  or household.caller_is_home_admin(home_id)
  or lower(to_email) = lower(coalesce((
    select u.email from auth.users u where u.id = (select auth.uid())
  ), ''))
);

drop policy if exists invites_admin_select on household.invites;
create policy invites_admin_select
on household.invites
for select
to authenticated
using (household.caller_is_home_admin(home_id));

drop policy if exists kb_proposals_select on household.kb_proposals;
create policy kb_proposals_select
on household.kb_proposals
for select
to authenticated
using (
  household.caller_is_home_admin(home_id)
  or household.caller_sp_id(home_id) = sp_id
);

drop policy if exists message_reactions_member_select on household.message_reactions;
create policy message_reactions_member_select
on household.message_reactions
for select
to authenticated
using (household.caller_home_role(home_id) is not null);

drop policy if exists message_media_member_select on household.message_media;
create policy message_media_member_select
on household.message_media
for select
to authenticated
using (household.caller_home_role(home_id) is not null);

drop policy if exists visit_live_select on household.visit_live;
create policy visit_live_select
on household.visit_live
for select
to authenticated
using (
  household.caller_is_home_admin(home_id)
  or household.caller_sp_id(home_id) = sp_id
);

drop policy if exists house_issues_select on household.house_issues;
create policy house_issues_select
on household.house_issues
for select
to authenticated
using (
  household.caller_is_home_admin(home_id)
  or household.caller_sp_id(home_id) = sp_id
);

drop policy if exists reimbursements_select on household.reimbursements;
create policy reimbursements_select
on household.reimbursements
for select
to authenticated
using (
  household.caller_is_home_admin(home_id)
  or household.caller_sp_id(home_id) = sp_id
);

drop policy if exists pay_records_select on household.pay_records;
create policy pay_records_select
on household.pay_records
for select
to authenticated
using (
  household.caller_is_home_admin(home_id)
  or household.caller_sp_id(home_id) = sp_id
);

grant usage on schema household to authenticated;
grant select on table household.magic_invites to authenticated;
grant select on table household.vendor_passes to authenticated;
grant select on table household.home_join_requests to authenticated;
grant select on table household.home_transfers to authenticated;
grant select on table household.invites to authenticated;
grant select on table household.kb_proposals to authenticated;
grant select on table household.message_reactions to authenticated;
grant select on table household.message_media to authenticated;
grant select on table household.visit_live to authenticated;
grant select on table household.house_issues to authenticated;
grant select on table household.reimbursements to authenticated;
grant select on table household.pay_records to authenticated;
grant select on table household.homes to authenticated;

alter table household.magic_invites replica identity full;
alter table household.vendor_passes replica identity full;
alter table household.home_join_requests replica identity full;
alter table household.home_transfers replica identity full;
alter table household.invites replica identity full;
alter table household.kb_proposals replica identity full;
alter table household.message_reactions replica identity full;
alter table household.message_media replica identity full;
alter table household.visit_live replica identity full;
alter table household.house_issues replica identity full;
alter table household.reimbursements replica identity full;
alter table household.pay_records replica identity full;
alter table household.homes replica identity full;

grant execute on function household.caller_is_home_admin(uuid) to authenticated;
grant execute on function household.caller_is_home_member(uuid) to authenticated;
grant execute on function household.caller_sp_id(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Idempotent Realtime publication. Only add tables that exist.
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'magic_invites',
    'vendor_passes',
    'home_join_requests',
    'home_transfers',
    'visit_live',
    'house_issues',
    'reimbursements',
    'pay_records',
    'kb_proposals',
    'message_reactions',
    'message_media',
    'invites',
    'homes',
    'records'
  ]
  loop
    if exists (
      select 1
      from information_schema.tables
      where table_schema = 'household'
        and table_name = t
    ) and not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'household'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table household.%I', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
