-- Provider leave stays gone, and owners see the real access state.
-- Apply after 20261230152110.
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
--   public.accept_magic_invite
--   public.member_push
--   public.home_push
--   household.ensure_event_request
--   household.sync_event_request_from_visit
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

create or replace function household.provider_departure_at(p_home_id uuid, p_sp_id text)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_revoked timestamptz;
  v_left timestamptz;
  v_removed timestamptz;
  v_left_raw text;
  v_removed_raw text;
begin
  select r.revoked_at into v_revoked
  from household.provider_access_revocations r
  where r.home_id = p_home_id
    and r.sp_id = p_sp_id;

  select nullif(rec.payload->>'leftAt', ''), nullif(rec.payload->>'removedAt', '')
    into v_left_raw, v_removed_raw
  from household.records rec
  where rec.home_id = p_home_id
    and rec.kind = 'provider'
    and rec.record_id = p_sp_id
    and rec.deleted_at is null;

  begin
    v_left := v_left_raw::timestamptz;
  exception when others then
    v_left := null;
  end;
  begin
    v_removed := v_removed_raw::timestamptz;
  exception when others then
    v_removed := null;
  end;

  return greatest(v_revoked, v_left, v_removed);
end;
$$;

revoke all on function household.provider_departure_at(uuid, text) from public, anon, authenticated;

create or replace function household.provider_invite_is_current(p_home_id uuid, p_sp_id text, p_created_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_created_at is not null
    and (
      household.provider_departure_at(p_home_id, p_sp_id) is null
      or p_created_at > household.provider_departure_at(p_home_id, p_sp_id)
    );
$$;

revoke all on function household.provider_invite_is_current(uuid, text, timestamptz) from public, anon, authenticated;

create or replace function household.provider_accepted_magic_invite(p_home_id uuid, p_sp_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from household.magic_invites i
    where i.home_id = p_home_id
      and i.sp_id = p_sp_id
      and i.accepted_at is not null
  );
$$;

revoke all on function household.provider_accepted_magic_invite(uuid, text) from public, anon, authenticated;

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
      and household.provider_invite_is_current(p_home_id, p_sp_id, i.created_at)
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
      and household.provider_invite_is_current(p_home_id, p_sp_id, i.created_at)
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
  and not (
    household.provider_pending_invite(r.home_id, r.record_id)
    and not household.provider_accepted_magic_invite(r.home_id, r.record_id)
  )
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
      delete from household.invites i
      using household.records r
      where i.home_id = p_home_id
        and r.home_id = p_home_id
        and r.kind = 'provider'
        and r.record_id = v_member.sp_id
        and coalesce(r.payload->>'email', '') <> ''
        and lower(i.email) = lower(r.payload->>'email');
      update household.magic_invites
      set revoked_at = now()
      where home_id = p_home_id
        and revoked_at is null
        and accepted_at is null
        and role_label is distinct from 'co_owner'
        and (
          sp_id = v_member.sp_id
          or (v_email <> '' and lower(contact) = v_email)
          or exists (
            select 1
            from household.records r
            where r.home_id = p_home_id
              and r.kind = 'provider'
              and r.record_id = v_member.sp_id
              and (
                (coalesce(r.payload->>'email', '') <> '' and lower(contact) = lower(r.payload->>'email'))
                or (
                  household.normalize_phone_digits(r.payload->>'phone') is not null
                  and household.normalize_phone_digits(contact) = household.normalize_phone_digits(r.payload->>'phone')
                )
              )
          )
        );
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
         or not household.provider_invite_is_current(v_invite.home_id, v_invite.sp_id, v_invite.created_at)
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
        created_at = now(),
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
    set sp_id = coalesce(p_sp_id, sp_id),
        created_at = now()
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
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  perform household.clear_provider_departure(p_home_id, p_sp_id);
  select payload into v_payload
  from household.records
  where home_id = p_home_id
    and kind = 'provider'
    and record_id = p_sp_id
    and deleted_at is null;
  if v_payload is null then
    raise exception 'provider not found';
  end if;
  v_account := household.provider_account_by_keys(v_payload->>'phone', v_payload->>'email');
  if v_account.user_id is null then
    raise exception 'provider account not found';
  end if;
  -- After the clear, the unmarked-leaver rule would still read Left until
  -- membership exists. Insert that membership here so a failed restore
  -- rolls the clear back with the rest of this transaction.
  if exists (
    select 1 from household.memberships m
    where m.home_id = p_home_id and m.user_id = v_account.user_id and m.role in ('customer', 'co_owner')
  ) then
    insert into household.provider_memberships (home_id, user_id, sp_id)
    values (p_home_id, v_account.user_id, p_sp_id)
    on conflict (home_id, user_id) do update
      set sp_id = excluded.sp_id;
  else
    insert into household.memberships (home_id, user_id, role, is_owner, sp_id)
    values (p_home_id, v_account.user_id, 'provider', false, p_sp_id)
    on conflict (home_id, user_id) do update
      set role = 'provider',
          is_owner = false,
          sp_id = excluded.sp_id;
  end if;
  if not household.provider_has_membership(p_home_id, p_sp_id) then
    raise exception 'provider join failed';
  end if;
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

create or replace function household.assert_new_booking_allowed(
  p_home_id uuid,
  p_kind text,
  p_id text,
  p_payload jsonb,
  p_deleted timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sp text;
  v_old jsonb;
  v_old_sp text;
  v_exc jsonb;
  v_old_exc jsonb;
  v_new_occ text;
  v_old_occ text;
  v_uncancel boolean := false;
begin
  if p_deleted is not null then
    return;
  end if;
  if p_kind is distinct from 'visit' and p_kind is distinct from 'appointment' then
    return;
  end if;
  v_sp := nullif(btrim(coalesce(p_payload->>'spId', p_payload->>'providerId', '')), '');
  select payload into v_old
  from household.records
  where home_id = p_home_id
    and kind = p_kind
    and record_id = p_id
    and deleted_at is null;
  if found then
    v_old_sp := nullif(btrim(coalesce(v_old->>'spId', v_old->>'providerId', '')), '');
  end if;
  -- Putting a cancelled visit back on the schedule is a new booking.
  if found
     and coalesce(v_old->>'status', '') = 'cancelled'
     and coalesce(p_payload->>'status', '') in ('scheduled', 'awaiting') then
    v_uncancel := true;
  end if;
  -- A whole cancel lands only when nothing else changed. Extra provider,
  -- occurrence, time, or notes edits still go through the access checks.
  if found
     and not v_uncancel
     and coalesce(p_payload->>'status', '') = 'cancelled'
     and (p_payload - 'status' - 'updatedAt') is not distinct from (v_old - 'status' - 'updatedAt') then
    return;
  end if;
  if v_sp is not null
     and (v_uncancel or not found or v_old_sp is distinct from v_sp)
     and household.provider_access_status(p_home_id, v_sp) is distinct from 'active' then
    raise exception 'provider does not have access';
  end if;
  if p_kind is distinct from 'visit'
     or pg_catalog.jsonb_typeof(p_payload->'occurrenceExceptions') is distinct from 'array' then
    return;
  end if;
  for v_exc in
    select value from pg_catalog.jsonb_array_elements(p_payload->'occurrenceExceptions')
  loop
    if coalesce((v_exc->>'cancelled')::boolean, false) then
      continue;
    end if;
    v_new_occ := nullif(btrim(coalesce(v_exc->>'spId', '')), '');
    if v_new_occ is null then
      continue;
    end if;
    if v_uncancel then
      if household.provider_access_status(p_home_id, v_new_occ) is distinct from 'active' then
        raise exception 'provider does not have access';
      end if;
      continue;
    end if;
    v_old_occ := null;
    if v_old is not null then
      v_old_exc := null;
      select value into v_old_exc
      from pg_catalog.jsonb_array_elements(coalesce(v_old->'occurrenceExceptions', '[]'::jsonb))
      where value->>'date' = v_exc->>'date'
        and value->>'slotId' = v_exc->>'slotId'
      limit 1;
      if v_old_exc is not null then
        v_old_occ := nullif(btrim(coalesce(v_old_exc->>'spId', v_old->>'spId', '')), '');
      else
        v_old_occ := v_old_sp;
      end if;
    end if;
    if v_old_occ is not distinct from v_new_occ then
      continue;
    end if;
    if household.provider_access_status(p_home_id, v_new_occ) is distinct from 'active' then
      raise exception 'provider does not have access';
    end if;
  end loop;
end;
$$;

revoke all on function household.assert_new_booking_allowed(uuid, text, text, jsonb, timestamptz) from public, anon, authenticated;

-- Live accept_magic_invite. Keep every live clause. A magic link created
-- before the provider left or lost access must not clear the departure.
create or replace function public.accept_magic_invite(p_token text, p_email text DEFAULT ''::text, p_phone text DEFAULT ''::text)
returns jsonb
language plpgsql
security definer
set search_path TO ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
  v_row household.magic_invites;
  v_member household.memberships;
  v_provider_sp text;
  v_account household.provider_accounts;
  v_email text;
  v_phone text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_token is null or length(trim(p_token)) < 8 then
    raise exception 'invite ended';
  end if;
  select home_id into v_home
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
    and revoked_at is null
    and expires_at > now();
  if not found then
    raise exception 'invite ended';
  end if;
  perform household.lock_home_for_event_decision(v_home);
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
    and home_id = v_home
    and revoked_at is null
    and expires_at > now()
  for update;
  if not found then
    raise exception 'invite ended';
  end if;
  if v_row.role_label = 'co_owner' then
    raise exception 'sign in first';
  end if;
  if v_row.sp_id is not null and household.provider_is_removed(v_row.home_id, v_row.sp_id) then
    raise exception 'invite ended';
  end if;
  if v_row.sp_id is not null
     and not household.provider_invite_is_current(v_row.home_id, v_row.sp_id, v_row.created_at) then
    raise exception 'invite ended';
  end if;

  select * into v_account from household.provider_accounts where user_id = v_uid;
  v_email := coalesce(
    nullif(household.normalize_email(p_email), ''),
    nullif(household.normalize_email(auth.jwt() ->> 'email'), ''),
    nullif(v_account.email, ''),
    ''
  );
  v_phone := coalesce(
    nullif(household.normalize_phone_digits(p_phone), ''),
    nullif(household.normalize_phone_digits(auth.jwt() -> 'user_metadata' ->> 'phone'), ''),
    nullif(v_account.phone_digits, ''),
    ''
  );
  perform household.require_signup_contacts(v_email, v_phone);

  select * into v_member
  from household.memberships
  where home_id = v_row.home_id
    and user_id = v_uid;
  v_provider_sp := household.provider_sp_id(v_row.home_id, v_uid);

  if v_row.accepted_at is not null
     and v_row.accepted_by is distinct from v_uid
     and not (
       v_provider_sp is not null
       and (v_row.sp_id is null or v_provider_sp is not distinct from v_row.sp_id)
     ) then
    raise exception 'invite ended';
  end if;

  if v_row.sp_id is not null
     and household.provider_departure_at(v_row.home_id, v_row.sp_id) is not null
     and household.provider_invite_is_current(v_row.home_id, v_row.sp_id, v_row.created_at) then
    perform household.clear_provider_departure(v_row.home_id, v_row.sp_id);
  end if;

  if v_row.sp_id is not null then
    delete from household.provider_access_revocations
    where home_id = v_row.home_id
      and sp_id = v_row.sp_id;
  end if;

  perform household.remember_provider_role(v_row.home_id, v_uid, v_row.sp_id);

  update household.magic_invites
  set accepted_at = coalesce(accepted_at, now()),
      accepted_by = coalesce(accepted_by, v_uid)
  where home_id = v_row.home_id
    and revoked_at is null
    and role_label is distinct from 'co_owner'
    and (
      id = v_row.id
      or lower(contact) = lower(v_row.contact)
      or (v_row.sp_id is not null and sp_id = v_row.sp_id)
    );

  if household.provider_sp_id(v_row.home_id, v_uid) is null
     or (v_row.sp_id is not null and household.provider_sp_id(v_row.home_id, v_uid) is distinct from v_row.sp_id) then
    raise exception 'provider join failed';
  end if;

  perform household.upsert_provider_account(
    v_uid,
    v_phone,
    v_email,
    jsonb_build_object('email', v_email, 'phone', v_phone)
  );
  perform household.ensure_account_from_membership(v_uid);

  return jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'home_id', v_row.home_id,
    'sp_id', v_row.sp_id
  );
end;
$function$;

revoke all on function public.accept_magic_invite(text, text, text) from public, anon;
grant execute on function public.accept_magic_invite(text, text, text) to authenticated, service_role;


-- Live member_push, with a new-visit access check.
CREATE OR REPLACE FUNCTION public.member_push(p_home_id uuid, p_records jsonb, p_profile jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_phone_raw text;
  v_phone text;
  v_kind text;
  v_id text;
  v_updated timestamptz;
  v_deleted timestamptz;
  v_existing_at timestamptz;
  v_payload jsonb;
  v_refused jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  if p_profile is not null then
    v_phone := null;
    if pg_catalog.jsonb_typeof(p_profile) = 'object' and pg_catalog.jsonb_exists(p_profile, 'phone') then
      v_phone_raw := btrim(coalesce(p_profile->>'phone', ''));
      if v_phone_raw <> '' then
        if pg_catalog.char_length(v_phone_raw) > 40
          or pg_catalog.char_length(pg_catalog.regexp_replace(v_phone_raw, '[^0-9]', '', 'g')) < 7
          or pg_catalog.char_length(pg_catalog.regexp_replace(v_phone_raw, '[^0-9]', '', 'g')) > 15
        then
          raise exception 'invalid phone';
        end if;
        v_phone := v_phone_raw;
      end if;
    end if;
    update household.homes
    set
      name = coalesce(nullif(p_profile->>'name', ''), name),
      address = coalesce(p_profile->>'address', address),
      phone = coalesce(v_phone, phone),
      updated_at = now()
    where id = p_home_id;
  end if;
  if p_records is not null then
    for v_item in select value from jsonb_array_elements(p_records)
    loop
      v_kind := v_item->>'kind';
      v_id := v_item->>'id';
      v_updated := coalesce((v_item->>'updated_at')::timestamptz, now());
      v_deleted := case when v_item->>'deleted_at' is null or v_item->>'deleted_at' = '' then null else (v_item->>'deleted_at')::timestamptz end;
      v_payload := coalesce(v_item->'payload', '{}'::jsonb);
      select updated_at into v_existing_at
      from household.records
      where home_id = p_home_id and kind = v_kind and record_id = v_id;
      if v_existing_at is not null and v_existing_at >= v_updated then
        continue;
      end if;
      begin
        perform household.assert_new_booking_allowed(p_home_id, v_kind, v_id, v_payload, v_deleted);
      exception
        when others then
          if sqlerrm is distinct from 'provider does not have access' then
            raise;
          end if;
          v_refused := v_refused || pg_catalog.to_jsonb(v_id);
          continue;
      end;
      insert into household.records (home_id, kind, record_id, payload, updated_at, deleted_at)
      values (p_home_id, v_kind, v_id, v_payload, v_updated, v_deleted)
      on conflict (home_id, kind, record_id) do update
        set payload = excluded.payload,
            updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at;
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'refused', v_refused);
end;
$function$;

revoke all on function public.member_push(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.member_push(uuid, jsonb, jsonb) to authenticated, service_role;

-- Live home_push, with a new-visit access check.
CREATE OR REPLACE FUNCTION public.home_push(p_key text, p_records jsonb, p_profile jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_home household.homes;
  v_row jsonb;
  v_kind text;
  v_id text;
  v_payload jsonb;
  v_updated timestamptz;
  v_deleted timestamptz;
  v_existing_at timestamptz;
  v_old integer;
  v_new integer;
  v_home_bytes bigint;
  v_global bigint;
  v_count integer;
  v_cap integer;
  v_accepted integer := 0;
  v_skipped integer := 0;
  v_refused jsonb := '[]'::jsonb;
  v_seen integer := 0;
  v_profile_at timestamptz;
  v_profile_name text;
  v_profile_address text;
  v_phone_present boolean := false;
  v_phone_raw text;
  v_profile_phone text;
begin
  if p_records is null or pg_catalog.jsonb_typeof(p_records) <> 'array' then
    raise exception 'records must be a list';
  end if;
  if pg_catalog.octet_length(p_records::text) > 2000000 then
    raise exception 'payload too large';
  end if;
  perform household.hit_limit('push:global', 3000, interval '1 hour');
  perform household.hit_limit('push:' || household.client_ip(), 600, interval '1 hour');

  select * into v_home from household.homes where key_hash = household.key_hash(p_key) for update;
  if not found then
    raise exception 'home not found';
  end if;
  perform household.require_owner(v_home.id);

  select coalesce(sum(pg_catalog.octet_length(payload::text)), 0)
  into v_home_bytes
  from household.records
  where home_id = v_home.id;

  select payload_bytes into v_global from household.stats where id for update;

  for v_row in select value from pg_catalog.jsonb_array_elements(p_records)
  loop
    v_seen := v_seen + 1;
    if v_seen > 40 then
      raise exception 'too many records in one save';
    end if;
    v_kind := v_row->>'kind';
    v_id := v_row->>'id';
    if v_kind is null or v_kind <> all (array['provider', 'note', 'visit', 'appointment']::text[]) then
      raise exception 'unknown record kind';
    end if;
    if v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,80}$' then
      raise exception 'invalid record id';
    end if;
    begin
      v_updated := (v_row->>'updated_at')::timestamptz;
    exception when others then
      raise exception 'invalid updated_at';
    end;
    if v_updated is null then
      raise exception 'invalid updated_at';
    end if;
    if v_updated > pg_catalog.now() + interval '10 minutes' then
      v_updated := pg_catalog.now();
    end if;
    v_deleted := null;
    if nullif(v_row->>'deleted_at', '') is not null then
      begin
        v_deleted := (v_row->>'deleted_at')::timestamptz;
      exception when others then
        raise exception 'invalid deleted_at';
      end;
    end if;
    if v_deleted is not null then
      v_payload := '{}'::jsonb;
    else
      v_payload := coalesce(v_row->'payload', '{}'::jsonb);
      if pg_catalog.jsonb_typeof(v_payload) <> 'object' then
        raise exception 'record payload must be an object';
      end if;
    end if;
    if pg_catalog.octet_length(v_payload::text) > 48000 then
      raise exception 'record is too large';
    end if;

    v_cap := case v_kind
      when 'provider' then 50
      when 'note' then 250
      when 'visit' then 250
      else 400
    end;
    if v_deleted is null and not exists (
      select 1 from household.records
      where home_id = v_home.id and kind = v_kind and record_id = v_id and deleted_at is null
    ) then
      select count(*) into v_count
      from household.records
      where home_id = v_home.id and kind = v_kind and deleted_at is null;
      if v_count >= v_cap then
        raise exception 'household row limit reached';
      end if;
    end if;

    select updated_at, pg_catalog.octet_length(payload::text)
    into v_existing_at, v_old
    from household.records
    where home_id = v_home.id and kind = v_kind and record_id = v_id;
    if not found then
      v_old := 0;
    end if;
    v_new := pg_catalog.octet_length(v_payload::text);
    if v_existing_at is not null and v_existing_at >= v_updated then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    begin
      perform household.assert_new_booking_allowed(v_home.id, v_kind, v_id, v_payload, v_deleted);
    exception
      when others then
        if sqlerrm is distinct from 'provider does not have access' then
          raise;
        end if;
        v_refused := v_refused || pg_catalog.to_jsonb(v_id);
        continue;
    end;
    if v_home_bytes - coalesce(v_old, 0) + v_new > 1500 * 1024 then
      raise exception 'household storage limit reached';
    end if;
    if v_global - coalesce(v_old, 0) + v_new > 350 * 1024 * 1024 then
      raise exception 'storage is full';
    end if;

    insert into household.records as rec (home_id, kind, record_id, payload, updated_at, deleted_at)
    values (v_home.id, v_kind, v_id, v_payload, v_updated, v_deleted)
    on conflict (home_id, kind, record_id) do update
      set payload = excluded.payload,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at;

    v_home_bytes := v_home_bytes - coalesce(v_old, 0) + v_new;
    v_global := v_global - coalesce(v_old, 0) + v_new;
    v_accepted := v_accepted + 1;
  end loop;

  update household.stats
  set payload_bytes = (
    select coalesce(sum(pg_catalog.octet_length(payload::text)), 0) from household.records
  ) + (
    select coalesce(sum(pg_catalog.octet_length(body)), 0) from household.home_messages
  )
  where id;

  if p_profile is not null and pg_catalog.jsonb_typeof(p_profile) = 'object' then
    begin
      v_profile_at := nullif(p_profile->>'updated_at', '')::timestamptz;
    exception when others then
      v_profile_at := null;
    end;
    v_profile_name := left(btrim(coalesce(p_profile->>'name', '')), 120);
    v_profile_address := left(btrim(coalesce(p_profile->>'address', '')), 240);
    v_phone_present := pg_catalog.jsonb_exists(p_profile, 'phone');
    v_profile_phone := null;
    if v_phone_present then
      v_phone_raw := btrim(coalesce(p_profile->>'phone', ''));
      if v_phone_raw <> '' then
        if char_length(v_phone_raw) > 40
          or char_length(regexp_replace(v_phone_raw, '[^0-9]', '', 'g')) < 7
          or char_length(regexp_replace(v_phone_raw, '[^0-9]', '', 'g')) > 15
        then
          raise exception 'invalid phone';
        end if;
        v_profile_phone := v_phone_raw;
      end if;
    end if;
    if v_profile_at is not null
      and v_profile_at > v_home.updated_at
      and v_profile_at <= pg_catalog.now() + interval '10 minutes'
      and (v_profile_name <> '' or v_profile_address <> '' or v_phone_present)
    then
      update household.homes
      set
        name = case when v_profile_name <> '' then v_profile_name else name end,
        address = v_profile_address,
        phone = case when v_phone_present then v_profile_phone else phone end,
        updated_at = v_profile_at
      where id = v_home.id;
    elsif v_phone_present
      and v_profile_phone is not null
      and v_home.phone is null
      and v_home.updated_at = v_home.created_at
    then
      update household.homes
      set phone = v_profile_phone
      where id = v_home.id
        and phone is null
        and updated_at = created_at;
    end if;
  end if;

  return pg_catalog.jsonb_build_object('ok', true, 'accepted', v_accepted, 'skipped', v_skipped, 'refused', v_refused);
end;
$function$;

revoke all on function public.home_push(text, jsonb, jsonb) from public, anon;
grant execute on function public.home_push(text, jsonb, jsonb) to anon, authenticated, service_role;

-- Live ensure_event_request. A new request requires active access.
CREATE OR REPLACE FUNCTION household.ensure_event_request(p_home_id uuid, p_visit_id text, p_payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sp text;
  v_title text;
  v_start text;
  v_end text;
  v_message_id text;
  v_body text;
  v_owner text;
  v_inserted integer := 0;
begin
  if p_home_id is null or p_visit_id is null or p_payload is null then
    return;
  end if;
  if not household.is_owner_created_event(p_home_id, p_payload) then
    return;
  end if;
  v_sp := nullif(btrim(coalesce(p_payload->>'spId', '')), '');
  if v_sp is null then
    return;
  end if;
  if v_sp !~ '^[A-Za-z0-9_-]{1,80}$' or p_visit_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    return;
  end if;
  if household.provider_access_status(p_home_id, v_sp) is distinct from 'active' then
    raise exception 'provider does not have access';
  end if;
  v_owner := household.event_request_owner_name(p_home_id);
  if v_owner is null then
    raise exception 'Add your name before asking a provider to confirm.';
  end if;

  v_title := left(coalesce(nullif(btrim(p_payload->>'title'), ''), 'Visit'), 200);
  v_start := coalesce(p_payload->>'start', '');
  v_end := coalesce(p_payload->>'end', '');
  v_message_id := household.event_request_message_id(p_visit_id);
  v_body := left(
    household.event_request_first_name(household.event_request_provider_name(p_home_id, v_sp))
    || ', '
    || v_owner
    || ' has requested a '
    || case when coalesce(p_payload->>'recurrence', 'none') in ('', 'none') then 'one-time' else 'recurring' end
    || ' appointment for '
    || household.event_request_when_label(p_payload)
    || '. Please reply YES to confirm, or NO to reject.',
    4000
  );

  insert into household.event_requests (
    home_id, visit_id, request_id, sp_id, message_id, status, title, start_at, end_at, when_label, kind_word, owner_name, provider_name
  )
  values (
    p_home_id,
    p_visit_id,
    substr(replace(gen_random_uuid()::text, '-', ''), 1, 32),
    v_sp,
    v_message_id,
    'pending',
    v_title,
    v_start,
    v_end,
    household.event_request_when_label(p_payload),
    case when coalesce(p_payload->>'recurrence', 'none') in ('', 'none') then 'one-time' else 'recurring' end,
    v_owner,
    household.event_request_provider_name(p_home_id, v_sp)
  )
  on conflict (home_id, visit_id) do nothing;
  get diagnostics v_inserted = row_count;

  insert into household.home_messages (
    home_id, id, thread_id, sp_id, author_role, author_user_id, body, proposal
  )
  values (
    p_home_id,
    v_message_id,
    'thread-' || v_sp,
    v_sp,
    'customer',
    (select auth.uid()),
    v_body,
    jsonb_build_object(
      'kind', 'event_request',
      'status', 'pending',
      'visitId', p_visit_id,
      'slots', jsonb_build_array(jsonb_build_object('start', v_start, 'end', v_end))
    )
  )
  on conflict (home_id, id) do nothing;

  update household.records
  set payload = household.stamp_visit_event_status(payload, coalesce(
        (select status from household.event_requests where home_id = p_home_id and visit_id = p_visit_id),
        'pending'
      )),
      updated_at = now()
  where home_id = p_home_id
    and kind = 'visit'
    and record_id = p_visit_id
    and deleted_at is null
    and coalesce(payload->>'eventStatus', '') is distinct from coalesce(
      (select status from household.event_requests where home_id = p_home_id and visit_id = p_visit_id),
      'pending'
    );
end;
$function$;

-- Live sync_event_request_from_visit. New requests go through ensure_event_request.
CREATE OR REPLACE FUNCTION household.sync_event_request_from_visit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_status text;
  v_sp text;
begin
  if new.kind is distinct from 'visit' then
    return new;
  end if;

  if new.deleted_at is not null
     or coalesce(new.payload->>'status', '') = 'cancelled'
     or nullif(btrim(coalesce(new.payload->>'spId', '')), '') is null then
    perform household.cancel_event_request(new.home_id, new.record_id);
    return new;
  end if;

  select status into v_status
  from household.event_requests
  where home_id = new.home_id and visit_id = new.record_id;

  if v_status is not null and tg_op = 'UPDATE' and household.caller_is_home_admin(new.home_id) then
    perform household.refresh_pending_event_request(new.home_id, new.record_id, old.payload, new.payload);
    select status into v_status
    from household.event_requests
    where home_id = new.home_id and visit_id = new.record_id;
  end if;

  if v_status is not null then
    if v_status = 'canceled' then
      return new;
    end if;
    if coalesce(new.payload->>'eventStatus', '') is distinct from v_status
      or (
        v_status = 'pending'
        and coalesce(new.payload->>'status', '') not in ('awaiting', 'completed', 'cancelled')
      )
      or (
        v_status = 'confirmed'
        and coalesce(new.payload->>'confirmStatus', '') is distinct from 'yes'
      )
      or (
        v_status = 'rejected'
        and coalesce(new.payload->>'confirmStatus', '') is distinct from 'no'
      )
    then
      update household.records
      set payload = household.stamp_visit_event_status(new.payload, v_status)
      where home_id = new.home_id
        and kind = 'visit'
        and record_id = new.record_id;
    end if;
    return new;
  end if;

  if tg_op is distinct from 'INSERT' then
    return new;
  end if;

  perform household.ensure_event_request(new.home_id, new.record_id, new.payload);
  return new;
end;
$function$;
