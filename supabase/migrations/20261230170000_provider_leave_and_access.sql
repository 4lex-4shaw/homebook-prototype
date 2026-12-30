-- Provider leave stays gone, and owners see the real access state.
-- Apply after 20261230160000_task_cross_home_privacy.sql.
-- Built from the live definitions on project ffhmsxgqzmljpyyidfrz
-- after the Tasks migrations 20261230152105, 20261230152108 and
-- 20261230152110. Do not apply this from the coding agent against production.
--
-- Live functions redefined, each starting from the current live body:
--   public.leave_home
--   household.sync_provider_account_homes
--   household.remember_provider_role
--   public.accept_invites
--   public.prepare_provider_invite
--   public.invite_provider(text, text, text)
--   public.create_magic_invite
--   public.link_provider_account
--   public.home_task_assignees
--
-- Left unchanged on purpose:
--   household.note_group_for_payload
--   household.kind_allowed_for_note_group
--   household.note_visible_to_provider
--   household.drop_provider_home_access

alter table household.provider_access_revocations
  add column if not exists reason text not null default 'removed';

alter table household.provider_access_revocations
  drop constraint if exists provider_access_revocations_reason_check;

alter table household.provider_access_revocations
  add constraint provider_access_revocations_reason_check
  check (reason in ('removed', 'left'));

comment on column household.provider_access_revocations.reason is
  'removed when an owner revoked access. left when the provider left the home.';

create or replace function household.provider_has_membership(p_home_id uuid, p_sp_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_home_id is not null
    and p_sp_id is not null
    and (
      exists (
        select 1
        from household.memberships m
        where m.home_id = p_home_id
          and m.role = 'provider'
          and m.sp_id = p_sp_id
      )
      or exists (
        select 1
        from household.provider_memberships m
        where m.home_id = p_home_id
          and m.sp_id = p_sp_id
      )
    );
$$;

revoke all on function household.provider_has_membership(uuid, text) from public, anon, authenticated;

create or replace function household.provider_left_home(p_home_id uuid, p_sp_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_home_id is not null
    and p_sp_id is not null
    and (
      exists (
        select 1
        from household.provider_access_revocations r
        where r.home_id = p_home_id
          and r.sp_id = p_sp_id
          and r.reason = 'left'
      )
      or exists (
        select 1
        from household.records rec
        where rec.home_id = p_home_id
          and rec.kind = 'provider'
          and rec.record_id = p_sp_id
          and rec.deleted_at is null
          and coalesce(rec.payload->>'leftAt', '') <> ''
      )
    );
$$;

revoke all on function household.provider_left_home(uuid, text) from public, anon, authenticated;

create or replace function household.provider_pending_invite(p_home_id uuid, p_sp_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.invites i
    where i.home_id = p_home_id
      and i.sp_id = p_sp_id
  )
  or exists (
    select 1
    from household.magic_invites i
    where i.home_id = p_home_id
      and i.sp_id = p_sp_id
      and i.role_label is distinct from 'co_owner'
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now()
  );
$$;

revoke all on function household.provider_pending_invite(uuid, text) from public, anon, authenticated;

create or replace function household.provider_access_status(p_home_id uuid, p_sp_id text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payload jsonb;
  v_account text;
begin
  if p_home_id is null or p_sp_id is null then
    return 'no_access';
  end if;

  select payload into v_payload
  from household.records
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;

  if household.provider_has_membership(p_home_id, p_sp_id)
     and not household.provider_lacks_home_access(p_home_id, p_sp_id) then
    return 'active';
  end if;

  if household.provider_left_home(p_home_id, p_sp_id) then
    return 'left';
  end if;

  if household.provider_access_revoked(p_home_id, p_sp_id)
     or household.provider_is_removed(p_home_id, p_sp_id) then
    return 'no_access';
  end if;

  if household.provider_pending_invite(p_home_id, p_sp_id) then
    return 'invited';
  end if;

  -- A provider who left before this marker existed still has the account
  -- id from the earlier join, and no membership. Treat that as Left so
  -- sync cannot put them back, and so owners do not see Active.
  v_account := coalesce(v_payload->>'accountUserId', '');
  if v_account <> ''
     and not household.provider_has_membership(p_home_id, p_sp_id) then
    return 'left';
  end if;

  return 'no_access';
end;
$$;

revoke all on function household.provider_access_status(uuid, text) from public, anon, authenticated;

create or replace function household.record_provider_leave(p_home_id uuid, p_sp_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_home_id is null or p_sp_id is null or p_sp_id = '' then
    return;
  end if;

  insert into household.provider_access_revocations (home_id, sp_id, revoked_at, reason)
  values (p_home_id, p_sp_id, now(), 'left')
  on conflict (home_id, sp_id) do update
    set revoked_at = excluded.revoked_at,
        reason = 'left';

  update household.records
  set payload = payload || jsonb_build_object(
        'leftAt', coalesce(nullif(payload->>'leftAt', ''), now()::text),
        'updatedAt', now()
      ),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;
end;
$$;

revoke all on function household.record_provider_leave(uuid, text) from public, anon, authenticated;

create or replace function household.clear_provider_departure(p_home_id uuid, p_sp_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_home_id is null or p_sp_id is null or p_sp_id = '' then
    return;
  end if;

  delete from household.provider_access_revocations
  where home_id = p_home_id
    and sp_id = p_sp_id;

  update household.records
  set payload = (payload - 'leftAt' - 'removedAt') || jsonb_build_object(
        'active', true,
        'updatedAt', now()
      ),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;
end;
$$;

revoke all on function household.clear_provider_departure(uuid, text) from public, anon, authenticated;

-- Pre-fix leavers lost membership and kept the directory row. Mark those
-- rows Left now so a later profile save or Today load cannot restore them.
insert into household.provider_access_revocations (home_id, sp_id, revoked_at, reason)
select r.home_id, r.record_id, now(), 'left'
from household.records r
where r.kind = 'provider'
  and r.deleted_at is null
  and coalesce(r.payload->>'accountUserId', '') <> ''
  and coalesce(r.payload->>'removedAt', '') = ''
  and lower(coalesce(r.payload->>'active', 'true')) <> 'false'
  and not household.provider_has_membership(r.home_id, r.record_id)
  and not exists (
    select 1
    from household.provider_access_revocations v
    where v.home_id = r.home_id
      and v.sp_id = r.record_id
  )
on conflict (home_id, sp_id) do nothing;

update household.records r
set payload = r.payload || jsonb_build_object(
      'leftAt', coalesce(nullif(r.payload->>'leftAt', ''), now()::text),
      'updatedAt', now()
    ),
    updated_at = now()
where r.kind = 'provider'
  and r.deleted_at is null
  and coalesce(r.payload->>'accountUserId', '') <> ''
  and not household.provider_has_membership(r.home_id, r.record_id)
  and exists (
    select 1
    from household.provider_access_revocations v
    where v.home_id = r.home_id
      and v.sp_id = r.record_id
      and v.reason = 'left'
  );

create or replace function public.home_provider_access(p_home_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'sp_id', r.record_id,
      'status', household.provider_access_status(p_home_id, r.record_id),
      'bookable', household.provider_access_status(p_home_id, r.record_id) = 'active'
        and lower(coalesce(r.payload->>'bookable', 'true')) <> 'false'
    ) order by r.record_id)
    from household.records r
    where r.home_id = p_home_id
      and r.kind = 'provider'
      and r.deleted_at is null
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.home_provider_access(uuid) from public, anon;
grant execute on function public.home_provider_access(uuid) to authenticated;

comment on function public.home_provider_access(uuid) is
  'Owner and co-owner access state for each provider on one home: active, invited, left, or no_access.';

-- Live leave_home now includes the home lock added by the Tasks migration.
-- Keep every live clause, including that lock. Record the leave in the same
-- transaction as the membership delete. The membership delete still fires
-- the Tasks trigger that moves this provider's tasks.
create or replace function public.leave_home(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_member household.memberships;
  v_email text;
  v_removed int;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  perform household.hit_limit('leave-home:' || v_uid::text, 30, interval '1 hour');
  perform household.lock_home_for_event_decision(p_home_id);
  select * into v_member
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;
  if not found then
    raise exception 'not a member';
  end if;
  if v_member.role = 'customer' and v_member.is_owner then
    raise exception 'not allowed';
  end if;
  if v_member.role = 'co_owner' then
    raise exception 'not allowed';
  end if;

  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));

  if v_member.role = 'provider' then
    update household.magic_invites
    set revoked_at = now()
    where home_id = p_home_id
      and revoked_at is null
      and accepted_by = v_uid;
    if v_email <> '' then
      delete from household.invites
      where home_id = p_home_id
        and lower(email) = v_email;
    end if;
    if v_member.sp_id is not null then
      delete from household.invites
      where home_id = p_home_id
        and sp_id = v_member.sp_id;
    end if;
    if v_member.sp_id is not null then
      perform household.record_provider_leave(p_home_id, v_member.sp_id);
    end if;
  end if;

  delete from household.memberships
  where home_id = p_home_id
    and user_id = v_uid
    and not (role = 'customer' and is_owner);
  get diagnostics v_removed = row_count;
  if v_removed = 0 then
    raise exception 'not allowed';
  end if;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.leave_home(uuid) from public, anon;
grant execute on function public.leave_home(uuid) to authenticated;

comment on function public.leave_home(uuid) is
  'A provider or household member leaves a home. The primary owner cannot leave through this RPC, and a co-owner uses leave_co_owner.';

create or replace function household.remember_provider_role(p_home uuid, p_user uuid, p_sp text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  if p_home is null or p_user is null then
    raise exception 'provider join failed';
  end if;
  if p_sp is not null and household.provider_lacks_home_access(p_home, p_sp) then
    raise exception 'invite ended';
  end if;
  if p_sp is not null and household.provider_access_status(p_home, p_sp) = 'left' then
    raise exception 'invite ended';
  end if;
  if p_sp is not null and exists (
    select 1
    from household.memberships m
    where m.home_id = p_home
      and m.role = 'provider'
      and m.sp_id = p_sp
      and m.user_id is distinct from p_user
  ) then
    raise exception 'invite ended';
  end if;
  if p_sp is not null and exists (
    select 1
    from household.provider_memberships m
    where m.home_id = p_home
      and m.sp_id = p_sp
      and m.user_id is distinct from p_user
  ) then
    raise exception 'invite ended';
  end if;

  select role into v_role
  from household.memberships
  where home_id = p_home and user_id = p_user;

  if v_role is null then
    insert into household.memberships (home_id, user_id, role, is_owner, sp_id)
    values (p_home, p_user, 'provider', false, p_sp);
    return;
  end if;
  if v_role = 'provider' then
    update household.memberships
    set sp_id = coalesce(p_sp, sp_id)
    where home_id = p_home and user_id = p_user and role = 'provider';
    return;
  end if;
  insert into household.provider_memberships (home_id, user_id, sp_id)
  values (p_home, p_user, p_sp)
  on conflict (home_id, user_id) do update
    set sp_id = excluded.sp_id;
end;
$$;

revoke all on function household.remember_provider_role(uuid, uuid, text) from public, anon, authenticated;

create or replace function household.sync_provider_account_homes(p_user uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account household.provider_accounts;
  v_home uuid;
  v_sp text;
  v_payload jsonb;
  v_linked integer := 0;
  v_locked uuid;
begin
  if p_user is null then
    return 0;
  end if;
  select * into v_account from household.provider_accounts where user_id = p_user;
  if not found then
    return 0;
  end if;

  for v_locked in
    select distinct r.home_id
    from household.records r
    where r.kind = 'provider'
      and r.deleted_at is null
      and coalesce(r.payload->>'removedAt', '') = ''
      and (
        (v_account.phone_digits is not null and household.normalize_phone_digits(r.payload->>'phone') = v_account.phone_digits)
        or (v_account.email is not null and household.normalize_email(r.payload->>'email') = v_account.email)
      )
    order by 1
  loop
    perform household.lock_home_for_event_decision(v_locked);
  end loop;

  for v_home, v_sp, v_payload in
    select r.home_id, r.record_id, r.payload
    from household.records r
    where r.kind = 'provider'
      and r.deleted_at is null
      and coalesce(r.payload->>'removedAt', '') = ''
      and (
        (v_account.phone_digits is not null and household.normalize_phone_digits(r.payload->>'phone') = v_account.phone_digits)
        or (v_account.email is not null and household.normalize_email(r.payload->>'email') = v_account.email)
      )
    order by r.home_id, r.record_id
  loop
    if household.provider_lacks_home_access(v_home, v_sp) then
      continue;
    end if;
    if household.provider_access_status(v_home, v_sp) = 'left' then
      continue;
    end if;
    -- A first match with no earlier account id can still join. A provider
    -- who already joined and then lost membership stays out until re-invite.
    if coalesce(v_payload->>'accountUserId', '') <> ''
       and not household.provider_has_membership(v_home, v_sp) then
      continue;
    end if;
    perform household.remember_provider_role(v_home, p_user, v_sp);
    update household.records
    set payload = v_payload
          || household.provider_share_profile(v_account.profile)
          || jsonb_build_object(
            'accountUserId', p_user::text,
            'phone', coalesce(nullif(v_payload->>'phone', ''), v_account.profile->>'phone', v_payload->>'phone'),
            'email', coalesce(nullif(v_payload->>'email', ''), v_account.profile->>'email', v_payload->>'email'),
            'rate', v_payload->'rate',
            'updatedAt', now()
          ),
        updated_at = now()
    where home_id = v_home
      and kind = 'provider'
      and record_id = v_sp
      and deleted_at is null;
    v_linked := v_linked + 1;
  end loop;
  return v_linked;
end;
$$;

revoke all on function household.sync_provider_account_homes(uuid) from public, anon, authenticated;

create or replace function public.accept_invites()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_invite household.invites;
  v_locked uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('accept:' || v_uid::text, 60, interval '1 hour');
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email = '' then
    return '[]'::jsonb;
  end if;
  for v_locked in
    select distinct i.home_id
    from household.invites i
    where i.email = v_email
    order by 1
  loop
    perform household.lock_home_for_event_decision(v_locked);
  end loop;
  for v_invite in
    select *
    from household.invites i
    where i.email = v_email
  loop
    if v_invite.sp_id is not null
       and (
         household.provider_lacks_home_access(v_invite.home_id, v_invite.sp_id)
         or household.provider_access_status(v_invite.home_id, v_invite.sp_id) = 'left'
       ) then
      continue;
    end if;
    perform household.remember_provider_role(v_invite.home_id, v_uid, v_invite.sp_id);
  end loop;
  perform household.ensure_account_from_membership(v_uid);
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'home_id', roles.home_id,
      'sp_id', roles.sp_id
    ))
    from (
      select m.home_id, m.sp_id
      from household.memberships m
      where m.user_id = v_uid
        and m.role = 'provider'
        and exists (
          select 1 from household.invites i
          where i.home_id = m.home_id and i.email = v_email
        )
      union
      select p.home_id, p.sp_id
      from household.provider_memberships p
      where p.user_id = v_uid
        and exists (
          select 1 from household.invites i
          where i.home_id = p.home_id and i.email = v_email
        )
    ) roles
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.accept_invites() from public, anon;
grant execute on function public.accept_invites() to authenticated;

create or replace function public.prepare_provider_invite(p_home_id uuid, p_email text, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_record text;
  v_sent timestamptz;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('invite:' || v_uid::text, 30, interval '1 hour');
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 200 then
    raise exception 'invalid email';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    if exists (
      select 1 from household.memberships
      where home_id = p_home_id and role in ('customer', 'co_owner')
    ) then
      raise exception 'not allowed';
    end if;
    raise exception 'claim this home';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  if household.provider_access_status(p_home_id, p_sp_id) in ('left', 'no_access')
     or household.provider_is_removed(p_home_id, p_sp_id)
     or household.provider_access_revoked(p_home_id, p_sp_id) then
    perform household.clear_provider_departure(p_home_id, p_sp_id);
  end if;
  if household.provider_is_removed(p_home_id, p_sp_id) then
    raise exception 'provider was removed';
  end if;
  select lower(btrim(coalesce(r.payload->>'email', ''))) into v_record
  from household.records r
  where r.home_id = p_home_id
    and r.kind = 'provider'
    and r.record_id = p_sp_id
    and r.deleted_at is null;
  if v_record is null then
    raise exception 'provider not found';
  end if;
  if v_record = '' then
    raise exception 'provider has no email';
  end if;
  if v_record <> v_email then
    raise exception 'email does not match this provider';
  end if;
  if not household.provider_access_revoked(p_home_id, p_sp_id)
     and (
       exists (
         select 1
         from household.memberships m
         where m.home_id = p_home_id and m.role = 'provider' and m.sp_id = p_sp_id
       )
       or exists (
         select 1
         from household.provider_memberships m
         where m.home_id = p_home_id and m.sp_id = p_sp_id
       )
     ) then
    return pg_catalog.jsonb_build_object('status', 'already_member', 'email_sent', false);
  end if;
  insert into household.invites (home_id, email, sp_id)
  values (p_home_id, v_email, p_sp_id)
  on conflict (home_id, email) do update
    set sp_id = excluded.sp_id,
        email_sent_at = null,
        email_error = null;
  select email_sent_at into v_sent
  from household.invites
  where home_id = p_home_id and email = v_email;
  if v_sent is not null then
    return pg_catalog.jsonb_build_object('status', 'already_invited', 'email_sent', true);
  end if;
  return pg_catalog.jsonb_build_object('status', 'invited', 'email_sent', false);
end;
$$;

create or replace function public.invite_provider(p_key text, p_email text, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('invite:' || v_uid::text, 60, interval '1 hour');
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 200 then
    raise exception 'invalid email';
  end if;
  if p_sp_id is not null and p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  select id into v_home from household.homes where key_hash = household.key_hash(p_key);
  if v_home is null then
    raise exception 'home not found';
  end if;
  perform household.require_owner(v_home);
  perform household.lock_home_for_event_decision(v_home);
  if p_sp_id is not null
     and (
       household.provider_access_status(v_home, p_sp_id) in ('left', 'no_access')
       or household.provider_is_removed(v_home, p_sp_id)
       or household.provider_access_revoked(v_home, p_sp_id)
     ) then
    perform household.clear_provider_departure(v_home, p_sp_id);
  end if;
  if exists (
    select 1
    from household.memberships m
    join auth.users u on u.id = m.user_id
    where m.home_id = v_home
      and lower(u.email) = v_email
  ) then
    return pg_catalog.jsonb_build_object('status', 'already_member');
  end if;
  if exists (
    select 1 from household.invites
    where home_id = v_home and email = v_email
  ) then
    update household.invites
    set sp_id = coalesce(p_sp_id, sp_id)
    where home_id = v_home and email = v_email;
    return pg_catalog.jsonb_build_object('status', 'already_invited');
  end if;
  insert into household.invites (home_id, email, sp_id)
  values (v_home, v_email, p_sp_id);
  return pg_catalog.jsonb_build_object('status', 'invited');
end;
$$;

create or replace function public.create_magic_invite(p_home_id uuid, p_helper_name text, p_role_label text, p_language text, p_contact text, p_sp_id text DEFAULT NULL::text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_id uuid;
  v_contact text := left(trim(p_contact), 160);
  v_sp text := nullif(trim(p_sp_id), '');
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  if v_sp is not null
     and (
       household.provider_access_status(p_home_id, v_sp) in ('left', 'no_access')
       or household.provider_is_removed(p_home_id, v_sp)
       or household.provider_access_revoked(p_home_id, v_sp)
     ) then
    perform household.clear_provider_departure(p_home_id, v_sp);
  end if;
  if v_sp is not null and household.provider_is_removed(p_home_id, v_sp) then
    raise exception 'provider was removed';
  end if;
  if v_sp is not null and exists (
    select 1
    from household.memberships m
    where m.home_id = p_home_id
      and m.role = 'provider'
      and m.sp_id = v_sp
  ) then
    raise exception 'already joined';
  end if;
  if v_sp is not null and exists (
    select 1
    from household.provider_memberships m
    where m.home_id = p_home_id
      and m.sp_id = v_sp
  ) then
    raise exception 'already joined';
  end if;
  update household.magic_invites
  set revoked_at = now()
  where home_id = p_home_id
    and accepted_at is null
    and revoked_at is null
    and role_label is distinct from 'co_owner'
    and (
      lower(contact) = lower(v_contact)
      or (v_sp is not null and sp_id = v_sp)
    );
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into household.magic_invites (
    home_id, token_hash, helper_name, role_label, language, contact, sp_id, created_by, expires_at
  ) values (
    p_home_id,
    household.token_hash(v_token),
    left(trim(p_helper_name), 120),
    left(trim(p_role_label), 40),
    left(coalesce(nullif(trim(p_language), ''), 'en'), 8),
    v_contact,
    v_sp,
    v_uid,
    now() + interval '14 days'
  )
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', (now() + interval '14 days'));
end;
$$;

create or replace function public.link_provider_account(p_home_id uuid, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_payload jsonb;
  v_account household.provider_accounts;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  perform household.hit_limit('provider-link:' || v_uid::text, 60, interval '1 hour');
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  select payload into v_payload
  from household.records
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;
  if v_payload is null then
    raise exception 'provider not found';
  end if;
  if household.provider_lacks_home_access(p_home_id, p_sp_id)
     or household.provider_access_status(p_home_id, p_sp_id) = 'left' then
    return jsonb_build_object('ok', true, 'linked', false);
  end if;
  v_account := household.provider_account_by_keys(v_payload->>'phone', v_payload->>'email');
  if v_account.user_id is null then
    return jsonb_build_object('ok', true, 'linked', false);
  end if;
  perform household.remember_provider_role(p_home_id, v_account.user_id, p_sp_id);
  update household.records
  set payload = v_payload
        || household.provider_share_profile(v_account.profile)
        || jsonb_build_object(
          'accountUserId', v_account.user_id::text,
          'notes', coalesce(v_payload->>'notes', ''),
          'rate', v_payload->'rate',
          'updatedAt', now()
        ),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id;
  return jsonb_build_object(
    'ok', true,
    'linked', true,
    'share_code', v_account.share_code,
    'profile', household.provider_share_profile(v_account.profile)
  );
end;
$$;

revoke all on function public.link_provider_account(uuid, text) from public, anon;
grant execute on function public.link_provider_account(uuid, text) to authenticated;

-- Explicit owner or co-owner relink. Automatic link_provider_account stays
-- blocked while the provider has left or has no access.
create or replace function public.relink_provider_account(p_home_id uuid, p_sp_id text)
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
  if p_home_id is null then
    raise exception 'home not found';
  end if;
  if p_sp_id is null or p_sp_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid provider';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  perform household.clear_provider_departure(p_home_id, p_sp_id);
  return public.link_provider_account(p_home_id, p_sp_id);
end;
$$;

revoke all on function public.relink_provider_account(uuid, text) from public, anon;
grant execute on function public.relink_provider_account(uuid, text) to authenticated;

-- Live home_task_assignees already requires current membership. Keep every
-- live clause and use the same access state the owner screens read.
create or replace function public.home_task_assignees(p_home_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.hit_limit('task-assignees:' || v_uid::text, 240, interval '1 hour');
  return coalesce((
    select jsonb_agg(r.record_id order by r.payload->>'name', r.record_id)
    from household.records r
    where r.home_id = p_home_id
      and r.kind = 'provider'
      and r.deleted_at is null
      and household.provider_has_home_access(p_home_id, r.record_id)
      and household.provider_access_status(p_home_id, r.record_id) = 'active'
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.home_task_assignees(uuid) from public, anon;
grant execute on function public.home_task_assignees(uuid) to authenticated, service_role;
