-- Let signed-in members read and write photos in homebook-media under their home id.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261221235500_co_owner_invite_sync.sql.

create or replace function public.home_media_member(p_home text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_home is null or p_home !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return household.caller_home_role(p_home::uuid) is not null;
end;
$$;

create or replace function public.home_media_admin(p_home text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_home is null or p_home !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return household.caller_is_home_admin(p_home::uuid);
end;
$$;

revoke all on function public.home_media_member(text) from public, anon;
revoke all on function public.home_media_admin(text) from public, anon;
grant execute on function public.home_media_member(text) to authenticated;
grant execute on function public.home_media_admin(text) to authenticated;

drop policy if exists homebook_media_member_select on storage.objects;
create policy homebook_media_member_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'homebook-media'
  and public.home_media_member((storage.foldername(name))[1])
);

drop policy if exists homebook_media_admin_insert on storage.objects;
create policy homebook_media_admin_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'homebook-media'
  and public.home_media_admin((storage.foldername(name))[1])
);

drop policy if exists homebook_media_admin_update on storage.objects;
create policy homebook_media_admin_update
on storage.objects
for update
to authenticated
using (
  bucket_id = 'homebook-media'
  and public.home_media_admin((storage.foldername(name))[1])
)
with check (
  bucket_id = 'homebook-media'
  and public.home_media_admin((storage.foldername(name))[1])
);
