-- Private homebook-media / homebook-vault buckets were created without
-- storage.objects policies. RLS is enabled, so every client INSERT, UPDATE,
-- DELETE, SELECT, and createSignedUrl is rejected and no photo is stored.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261221235500_co_owner_invite_sync.sql.

-- Folder names that are not UUIDs must not raise a cast error inside a policy.
create or replace function household.home_id_from_storage_path(p_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  folder text;
begin
  folder := (storage.foldername(p_name))[1];
  if folder is null or folder !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return folder::uuid;
exception
  when others then
    return null;
end;
$$;

revoke all on function household.home_id_from_storage_path(text) from public, anon;
grant execute on function household.home_id_from_storage_path(text) to authenticated;

-- Memberships live in household, which authenticated cannot read directly.
-- These helpers check auth.uid() and stay in the unexposed household schema.
create or replace function household.member_can_read_home_storage(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.memberships m
    where m.home_id = household.home_id_from_storage_path(p_name)
      and m.user_id = (select auth.uid())
      and m.role in ('customer', 'co_owner', 'provider')
  );
$$;

create or replace function household.member_can_write_home_media(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.memberships m
    where m.home_id = household.home_id_from_storage_path(p_name)
      and m.user_id = (select auth.uid())
      and m.role in ('customer', 'co_owner', 'provider')
  );
$$;

create or replace function household.member_can_write_home_vault(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.memberships m
    where m.home_id = household.home_id_from_storage_path(p_name)
      and m.user_id = (select auth.uid())
      and m.role in ('customer', 'co_owner')
  );
$$;

revoke all on function household.member_can_read_home_storage(text) from public, anon;
revoke all on function household.member_can_write_home_media(text) from public, anon;
revoke all on function household.member_can_write_home_vault(text) from public, anon;
grant execute on function household.member_can_read_home_storage(text) to authenticated;
grant execute on function household.member_can_write_home_media(text) to authenticated;
grant execute on function household.member_can_write_home_vault(text) to authenticated;

comment on function household.home_id_from_storage_path(text) is
  'First path folder as a home UUID. Non-UUID folders return null instead of raising.';
comment on function household.member_can_read_home_storage(text) is
  'True when the signed-in customer, co-owner, or helper belongs to the home named by the object path.';
comment on function household.member_can_write_home_media(text) is
  'Owners, co-owners, and helpers may write JPEGs under <home_id>/ in homebook-media.';
comment on function household.member_can_write_home_vault(text) is
  'Only owners and co-owners may write homebook-vault objects.';

drop policy if exists homebook_media_member_select on storage.objects;
drop policy if exists homebook_media_member_insert on storage.objects;
drop policy if exists homebook_media_member_update on storage.objects;
drop policy if exists homebook_media_member_delete on storage.objects;
drop policy if exists homebook_vault_member_select on storage.objects;
drop policy if exists homebook_vault_member_insert on storage.objects;
drop policy if exists homebook_vault_member_update on storage.objects;
drop policy if exists homebook_vault_member_delete on storage.objects;

create policy homebook_media_member_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'homebook-media'
  and household.member_can_read_home_storage(name)
);

create policy homebook_media_member_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'homebook-media'
  and household.member_can_write_home_media(name)
);

create policy homebook_media_member_update
on storage.objects
for update
to authenticated
using (
  bucket_id = 'homebook-media'
  and household.member_can_write_home_media(name)
)
with check (
  bucket_id = 'homebook-media'
  and household.member_can_write_home_media(name)
);

create policy homebook_media_member_delete
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'homebook-media'
  and household.member_can_write_home_media(name)
);

create policy homebook_vault_member_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'homebook-vault'
  and household.member_can_write_home_vault(name)
);

create policy homebook_vault_member_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'homebook-vault'
  and household.member_can_write_home_vault(name)
);

create policy homebook_vault_member_update
on storage.objects
for update
to authenticated
using (
  bucket_id = 'homebook-vault'
  and household.member_can_write_home_vault(name)
)
with check (
  bucket_id = 'homebook-vault'
  and household.member_can_write_home_vault(name)
);

create policy homebook_vault_member_delete
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'homebook-vault'
  and household.member_can_write_home_vault(name)
);
