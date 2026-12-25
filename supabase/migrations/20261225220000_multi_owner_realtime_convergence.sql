-- Multi-owner / multi-home Realtime and membership visibility.
-- Owners (role = customer, is_owner) and invited owners (role = co_owner) must
-- both SELECT household.records and household.memberships so Realtime delivers
-- change events. my_homes() must list every customer and co_owner membership.

create or replace function household.caller_is_home_admin(p_home uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.memberships
    where home_id = p_home
      and user_id = (select auth.uid())
      and (
        (role = 'customer' and is_owner)
        or role = 'co_owner'
      )
  );
$$;

revoke all on function household.caller_is_home_admin(uuid) from public, anon, authenticated;

create or replace function household.caller_is_home_member(p_home uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.memberships
    where home_id = p_home
      and user_id = (select auth.uid())
      and role in ('customer', 'co_owner', 'provider')
  );
$$;

revoke all on function household.caller_is_home_member(uuid) from public, anon, authenticated;

alter table household.records replica identity full;
alter table household.memberships replica identity full;
alter table household.provider_memberships replica identity full;
alter table household.homes replica identity full;

drop policy if exists records_admin_select on household.records;
create policy records_admin_select
on household.records
for select
to authenticated
using (household.caller_is_home_admin(home_id));

drop policy if exists memberships_self_or_admin_select on household.memberships;
create policy memberships_self_or_admin_select
on household.memberships
for select
to authenticated
using (
  user_id = (select auth.uid())
  or household.caller_is_home_admin(home_id)
);

drop policy if exists provider_memberships_self_or_admin_select on household.provider_memberships;
create policy provider_memberships_self_or_admin_select
on household.provider_memberships
for select
to authenticated
using (
  user_id = (select auth.uid())
  or household.caller_is_home_admin(home_id)
);

drop policy if exists homes_member_select on household.homes;
create policy homes_member_select
on household.homes
for select
to authenticated
using (household.caller_is_home_member(id));

grant usage on schema household to authenticated;
grant select on table household.records to authenticated;
grant select on table household.memberships to authenticated;
grant select on table household.provider_memberships to authenticated;
grant select on table household.homes to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'household' and tablename = 'records'
  ) then
    alter publication supabase_realtime add table household.records;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'household' and tablename = 'memberships'
  ) then
    alter publication supabase_realtime add table household.memberships;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'household' and tablename = 'provider_memberships'
  ) then
    alter publication supabase_realtime add table household.provider_memberships;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'household' and tablename = 'homes'
  ) then
    alter publication supabase_realtime add table household.homes;
  end if;
end $$;

create or replace function public.my_homes()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('homes:' || v_uid::text, 120, interval '1 hour');
  return coalesce((
    select jsonb_agg(row_data order by row_data->>'name', row_data->>'role')
    from (
      select jsonb_build_object(
        'id', h.id,
        'name', h.name,
        'address', h.address,
        'phone', h.phone,
        'role', m.role,
        'sp_id', m.sp_id,
        'is_owner', m.role = 'customer' and m.is_owner,
        'recovery_key', case
          when m.role = 'customer' and m.is_owner then household.reveal_recovery_key(h.id)
          else null
        end
      ) as row_data
      from household.memberships m
      join household.homes h on h.id = m.home_id
      where m.user_id = v_uid
        and m.role in ('customer', 'co_owner', 'provider')
        and (
          m.role is distinct from 'provider'
          or (
            m.sp_id is not null
            and not household.provider_lacks_home_access(m.home_id, m.sp_id)
          )
        )
      union all
      select jsonb_build_object(
        'id', h.id,
        'name', h.name,
        'address', h.address,
        'phone', h.phone,
        'role', 'provider',
        'sp_id', p.sp_id,
        'is_owner', false,
        'recovery_key', null
      )
      from household.provider_memberships p
      join household.homes h on h.id = p.home_id
      where p.user_id = v_uid
        and not household.provider_lacks_home_access(p.home_id, p.sp_id)
        and not exists (
          select 1
          from household.memberships existing
          where existing.home_id = p.home_id
            and existing.user_id = v_uid
            and existing.role = 'provider'
            and existing.sp_id = p.sp_id
        )
    ) homes
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.my_homes() from public, anon;
grant execute on function public.my_homes() to authenticated;

create or replace function public.member_pull(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home household.homes;
  v_records jsonb;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('member-pull:' || v_uid::text, 600, interval '1 hour');
  if p_home_id is null or not exists (
    select 1 from household.memberships
    where home_id = p_home_id
      and user_id = v_uid
      and role in ('customer', 'co_owner')
  ) then
    raise exception 'not allowed';
  end if;
  select * into v_home from household.homes where id = p_home_id;
  if not found then
    raise exception 'home not found';
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'kind', r.kind,
    'id', r.record_id,
    'payload', r.payload,
    'updated_at', r.updated_at,
    'deleted_at', r.deleted_at
  ) order by r.updated_at), '[]'::jsonb)
  into v_records
  from household.records r
  where r.home_id = v_home.id;
  return pg_catalog.jsonb_build_object(
    'home', pg_catalog.jsonb_build_object(
      'id', v_home.id,
      'name', v_home.name,
      'address', v_home.address,
      'phone', v_home.phone,
      'updated_at', v_home.updated_at
    ),
    'records', v_records
  );
end;
$$;

revoke all on function public.member_pull(uuid) from public, anon;
grant execute on function public.member_pull(uuid) to authenticated;
