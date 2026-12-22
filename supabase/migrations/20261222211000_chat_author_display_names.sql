-- Chat author labels use stored display names. Emails and email prefixes stay hidden.
-- Keep list_home_messages VOLATILE because it writes rate-limit rows.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261222200000_message_authors_and_visit_privacy.sql.

create or replace function household.public_display_name(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_value is null then null
    when btrim(p_value) = '' then null
    when position('@' in p_value) > 0 then null
    else btrim(p_value)
  end;
$$;

revoke all on function household.public_display_name(text) from public, anon, authenticated;

create or replace function public.list_home_messages(p_key text default null, p_home_id uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
  v_role text;
  v_sp text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('list-messages:' || v_uid::text, 600, interval '1 hour');
  if p_home_id is not null then
    v_home := p_home_id;
  elsif p_key is not null and p_key <> '' then
    select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  end if;
  if v_home is null then
    raise exception 'home not found';
  end if;
  select role, sp_id into v_role, v_sp
  from household.memberships
  where home_id = v_home and user_id = v_uid;
  if v_role is null then
    raise exception 'not a member';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', m.id,
      'threadId', m.thread_id,
      'spId', m.sp_id,
      'from', m.author_role,
      'authorUserId', m.author_user_id,
      'authorName', case
        when m.author_role = 'provider' then coalesce(
          household.public_display_name((
            select r.payload->>'name'
            from household.records r
            where r.home_id = m.home_id
              and r.kind = 'provider'
              and r.record_id = m.sp_id
              and r.deleted_at is null
          )),
          'Provider'
        )
        else coalesce(
          household.public_display_name((
            select inv.helper_name
            from household.magic_invites inv
            where inv.home_id = m.home_id
              and inv.accepted_by = m.author_user_id
              and inv.role_label = 'co_owner'
            order by inv.accepted_at desc nulls last
            limit 1
          )),
          household.public_display_name((
            select coalesce(
              u.raw_user_meta_data->>'full_name',
              u.raw_user_meta_data->>'name',
              u.raw_user_meta_data->>'display_name'
            )
            from auth.users u
            where u.id = m.author_user_id
          )),
          case
            when exists (
              select 1
              from household.memberships owner_row
              where owner_row.home_id = m.home_id
                and owner_row.user_id = m.author_user_id
                and owner_row.role = 'co_owner'
            ) then 'Co-owner'
            else 'Homeowner'
          end
        )
      end,
      'body', m.body,
      'createdAt', m.created_at,
      'kind', m.kind,
      'media', m.media
    ) order by m.created_at)
    from household.home_messages m
    where m.home_id = v_home
      and (v_role in ('customer', 'co_owner') or m.sp_id = v_sp)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_home_messages(text, uuid) from public, anon;
grant execute on function public.list_home_messages(text, uuid) to authenticated;

comment on function public.list_home_messages(text, uuid) is
  'Home messages for a member. Each row names the author without an email address.';
