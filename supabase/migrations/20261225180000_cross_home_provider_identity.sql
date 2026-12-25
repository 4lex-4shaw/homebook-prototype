-- Cross-home provider identity, schedule consolidation, and booking visibility.
-- A provider account is keyed by normalized phone and/or email. Adding that
-- person to another home links the existing account instead of creating a
-- disconnected duplicate. Apply after merge. Do not run this from the coding
-- agent against production.

create table if not exists household.provider_accounts (
  user_id uuid primary key,
  share_code text not null,
  phone_digits text,
  email text,
  profile jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint provider_accounts_share_code_len check (char_length(share_code) between 12 and 64),
  constraint provider_accounts_phone_len check (phone_digits is null or phone_digits = '' or phone_digits ~ '^[0-9]{7,15}$'),
  constraint provider_accounts_email_len check (email is null or email = '' or char_length(email) <= 120),
  constraint provider_accounts_profile_size check (octet_length(profile::text) <= 16000)
);

create unique index if not exists provider_accounts_share_code_idx
  on household.provider_accounts (share_code);

create unique index if not exists provider_accounts_phone_digits_idx
  on household.provider_accounts (phone_digits)
  where phone_digits is not null and phone_digits <> '';

create unique index if not exists provider_accounts_email_idx
  on household.provider_accounts (email)
  where email is not null and email <> '';

create index if not exists records_provider_phone_idx
  on household.records ((payload->>'phone'))
  where kind = 'provider' and deleted_at is null;

create index if not exists records_provider_email_idx
  on household.records ((lower(payload->>'email')))
  where kind = 'provider' and deleted_at is null;

create index if not exists records_visit_sp_idx
  on household.records ((payload->>'spId'))
  where kind = 'visit' and deleted_at is null;

create index if not exists records_appointment_provider_idx
  on household.records ((payload->>'providerId'))
  where kind = 'appointment' and deleted_at is null;

alter table household.provider_accounts enable row level security;

revoke all on table household.provider_accounts from public, anon, authenticated;

create or replace function household.normalize_phone_digits(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when digits = '' then ''
    when char_length(digits) = 11 and left(digits, 1) = '1' then substr(digits, 2)
    else digits
  end
  from (select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as digits) cleaned;
$$;

revoke all on function household.normalize_phone_digits(text) from public, anon, authenticated;

create or replace function household.normalize_email(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(btrim(coalesce(p_email, '')));
$$;

revoke all on function household.normalize_email(text) from public, anon, authenticated;

create or replace function household.new_provider_share_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select encode(extensions.gen_random_bytes(12), 'hex');
$$;

revoke all on function household.new_provider_share_code() from public, anon, authenticated;

create or replace function household.provider_public_profile(p_profile jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'name', nullif(btrim(coalesce(p_profile->>'name', '')), ''),
    'kind', nullif(btrim(coalesce(p_profile->>'kind', '')), ''),
    'kinds', case when jsonb_typeof(p_profile->'kinds') = 'array' then p_profile->'kinds' else null end,
    'trade', nullif(btrim(coalesce(p_profile->>'trade', '')), ''),
    'service', nullif(btrim(coalesce(p_profile->>'service', '')), ''),
    'bio', nullif(btrim(coalesce(p_profile->>'bio', '')), ''),
    'rate', case when p_profile ? 'rate' then p_profile->'rate' else null end,
    'durationMin', case when p_profile ? 'durationMin' then p_profile->'durationMin' else null end,
    'phone', nullif(btrim(coalesce(p_profile->>'phone', '')), ''),
    'email', nullif(btrim(coalesce(p_profile->>'email', '')), ''),
    'company', nullif(btrim(coalesce(p_profile->>'company', '')), ''),
    'website', nullif(btrim(coalesce(p_profile->>'website', '')), ''),
    'serviceArea', nullif(btrim(coalesce(p_profile->>'serviceArea', '')), ''),
    'preferredContact', nullif(btrim(coalesce(p_profile->>'preferredContact', '')), ''),
    'language', nullif(btrim(coalesce(p_profile->>'language', '')), ''),
    'venmo', nullif(btrim(coalesce(p_profile->>'venmo', '')), ''),
    'zelle', nullif(btrim(coalesce(p_profile->>'zelle', '')), ''),
    'slotTemplates', case when jsonb_typeof(p_profile->'slotTemplates') = 'array' then p_profile->'slotTemplates' else null end,
    'bookable', case when p_profile ? 'bookable' then p_profile->'bookable' else null end
  ));
$$;

revoke all on function household.provider_public_profile(jsonb) from public, anon, authenticated;

create or replace function household.provider_account_by_keys(p_phone text, p_email text)
returns household.provider_accounts
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_phone text := household.normalize_phone_digits(p_phone);
  v_email text := household.normalize_email(p_email);
  v_by_phone household.provider_accounts;
  v_by_email household.provider_accounts;
begin
  if v_phone <> '' then
    select * into v_by_phone
    from household.provider_accounts
    where phone_digits = v_phone;
  end if;
  if v_email <> '' then
    select * into v_by_email
    from household.provider_accounts
    where email = v_email;
  end if;
  if v_by_phone.user_id is not null and v_by_email.user_id is not null
     and v_by_phone.user_id is distinct from v_by_email.user_id then
    raise exception 'provider keys conflict';
  end if;
  if v_by_phone.user_id is not null then
    return v_by_phone;
  end if;
  return v_by_email;
end;
$$;

revoke all on function household.provider_account_by_keys(text, text) from public, anon, authenticated;

create or replace function household.upsert_provider_account(
  p_user uuid,
  p_phone text,
  p_email text,
  p_profile jsonb
)
returns household.provider_accounts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := nullif(household.normalize_phone_digits(p_phone), '');
  v_email text := nullif(household.normalize_email(p_email), '');
  v_row household.provider_accounts;
  v_code text;
  v_profile jsonb := household.provider_public_profile(coalesce(p_profile, '{}'::jsonb));
begin
  if p_user is null then
    raise exception 'sign in first';
  end if;
  if v_phone is not null and exists (
    select 1 from household.provider_accounts a
    where a.phone_digits = v_phone and a.user_id is distinct from p_user
  ) then
    raise exception 'provider keys conflict';
  end if;
  if v_email is not null and exists (
    select 1 from household.provider_accounts a
    where a.email = v_email and a.user_id is distinct from p_user
  ) then
    raise exception 'provider keys conflict';
  end if;

  select * into v_row from household.provider_accounts where user_id = p_user;
  if not found then
    loop
      v_code := household.new_provider_share_code();
      exit when not exists (select 1 from household.provider_accounts where share_code = v_code);
    end loop;
    insert into household.provider_accounts (user_id, share_code, phone_digits, email, profile, updated_at)
    values (p_user, v_code, v_phone, v_email, v_profile, now())
    returning * into v_row;
    return v_row;
  end if;

  update household.provider_accounts
  set phone_digits = coalesce(v_phone, phone_digits),
      email = coalesce(v_email, email),
      profile = coalesce(profile, '{}'::jsonb) || v_profile,
      updated_at = now()
  where user_id = p_user
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function household.upsert_provider_account(uuid, text, text, jsonb) from public, anon, authenticated;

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
begin
  if p_user is null then
    return 0;
  end if;
  select * into v_account from household.provider_accounts where user_id = p_user;
  if not found then
    return 0;
  end if;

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
  loop
    if household.provider_is_removed(v_home, v_sp) then
      continue;
    end if;
    perform household.remember_provider_role(v_home, p_user, v_sp);
    update household.records
    set payload = v_payload
          || household.provider_public_profile(v_account.profile)
          || jsonb_build_object(
            'accountUserId', p_user::text,
            'phone', coalesce(nullif(v_payload->>'phone', ''), v_account.profile->>'phone', v_payload->>'phone'),
            'email', coalesce(nullif(v_payload->>'email', ''), v_account.profile->>'email', v_payload->>'email'),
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

create or replace function household.ensure_account_from_membership(p_user uuid)
returns household.provider_accounts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := '';
  v_email text := '';
  v_profile jsonb := '{}'::jsonb;
  v_row household.provider_accounts;
begin
  select
    coalesce(nullif(household.normalize_phone_digits(r.payload->>'phone'), ''), ''),
    coalesce(nullif(household.normalize_email(r.payload->>'email'), ''), ''),
    household.provider_public_profile(r.payload)
  into v_phone, v_email, v_profile
  from (
    select m.home_id, m.sp_id
    from household.memberships m
    where m.user_id = p_user and m.role = 'provider' and m.sp_id is not null
    union
    select p.home_id, p.sp_id
    from household.provider_memberships p
    where p.user_id = p_user
  ) roles
  join household.records r
    on r.home_id = roles.home_id
   and r.kind = 'provider'
   and r.record_id = roles.sp_id
   and r.deleted_at is null
  order by r.updated_at desc
  limit 1;

  v_row := household.upsert_provider_account(p_user, v_phone, v_email, coalesce(v_profile, '{}'::jsonb));
  perform household.sync_provider_account_homes(p_user);
  return v_row;
end;
$$;

revoke all on function household.ensure_account_from_membership(uuid) from public, anon, authenticated;

-- Backfill accounts for providers who already joined a home.
do $$
declare
  v_user uuid;
begin
  for v_user in
    select distinct user_id
    from (
      select user_id from household.memberships where role = 'provider'
      union
      select user_id from household.provider_memberships
    ) providers
  loop
    begin
      perform household.ensure_account_from_membership(v_user);
    exception
      when others then
        null;
    end;
  end loop;
end $$;

create or replace function public.ensure_provider_account(p_profile jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.provider_accounts;
  v_phone text;
  v_email text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('provider-account:' || v_uid::text, 60, interval '1 hour');
  v_phone := coalesce(p_profile->>'phone', '');
  v_email := coalesce(p_profile->>'email', '');
  if v_phone = '' and v_email = '' then
    v_row := household.ensure_account_from_membership(v_uid);
  else
    v_row := household.upsert_provider_account(v_uid, v_phone, v_email, coalesce(p_profile, '{}'::jsonb));
    perform household.sync_provider_account_homes(v_uid);
  end if;
  return jsonb_build_object(
    'ok', true,
    'share_code', v_row.share_code,
    'phone', coalesce(v_row.phone_digits, ''),
    'email', coalesce(v_row.email, ''),
    'profile', v_row.profile
  );
end;
$$;

revoke all on function public.ensure_provider_account(jsonb) from public, anon;
grant execute on function public.ensure_provider_account(jsonb) to authenticated;

create or replace function public.my_provider_account()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.provider_accounts;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('provider-account-read:' || v_uid::text, 120, interval '1 hour');
  select * into v_row from household.provider_accounts where user_id = v_uid;
  if not found then
    v_row := household.ensure_account_from_membership(v_uid);
  end if;
  return jsonb_build_object(
    'ok', true,
    'share_code', v_row.share_code,
    'phone', coalesce(v_row.phone_digits, ''),
    'email', coalesce(v_row.email, ''),
    'profile', v_row.profile
  );
end;
$$;

revoke all on function public.my_provider_account() from public, anon;
grant execute on function public.my_provider_account() to authenticated;

create or replace function public.lookup_provider_account(
  p_share_code text default null,
  p_phone text default null,
  p_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.provider_accounts;
  v_code text := lower(btrim(coalesce(p_share_code, '')));
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('provider-lookup:' || v_uid::text, 60, interval '1 hour');
  if not exists (
    select 1
    from household.memberships m
    where m.user_id = v_uid
      and (
        (m.role = 'customer' and m.is_owner)
        or m.role = 'co_owner'
      )
  ) then
    raise exception 'not allowed';
  end if;

  if v_code <> '' then
    if v_code !~ '^[a-z0-9]{12,64}$' then
      raise exception 'provider not found';
    end if;
    select * into v_row from household.provider_accounts where share_code = v_code;
  else
    v_row := household.provider_account_by_keys(p_phone, p_email);
  end if;
  if v_row.user_id is null then
    raise exception 'provider not found';
  end if;
  return jsonb_build_object(
    'ok', true,
    'share_code', v_row.share_code,
    'phone', coalesce(v_row.profile->>'phone', v_row.phone_digits, ''),
    'email', coalesce(v_row.profile->>'email', v_row.email, ''),
    'profile', v_row.profile
  );
end;
$$;

revoke all on function public.lookup_provider_account(text, text, text) from public, anon;
grant execute on function public.lookup_provider_account(text, text, text) to authenticated;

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
    return jsonb_build_object('ok', true, 'linked', false);
  end if;
  perform household.remember_provider_role(p_home_id, v_account.user_id, p_sp_id);
  update household.records
  set payload = v_payload
        || household.provider_public_profile(v_account.profile)
        || jsonb_build_object(
          'accountUserId', v_account.user_id::text,
          'notes', coalesce(v_payload->>'notes', ''),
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
    'profile', v_account.profile
  );
end;
$$;

revoke all on function public.link_provider_account(uuid, text) from public, anon;
grant execute on function public.link_provider_account(uuid, text) to authenticated;

create or replace function public.provider_schedule_across_homes()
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
  perform household.hit_limit('provider-schedule:' || v_uid::text, 120, interval '1 hour');
  perform household.ensure_account_from_membership(v_uid);
  return coalesce((
    select jsonb_agg(home_row order by home_row->>'home_name')
    from (
      select jsonb_build_object(
        'home_id', h.id,
        'home_name', h.name,
        'home_address', h.address,
        'sp_id', roles.sp_id,
        'visits', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', r.record_id,
            'spId', r.payload->>'spId',
            'start', r.payload->>'start',
            'end', r.payload->>'end',
            'status', coalesce(r.payload->>'status', 'scheduled'),
            'title', coalesce(r.payload->>'title', ''),
            'kind', coalesce(r.payload->>'kind', 'booking'),
            'checkedInAt', r.payload->>'checkedInAt',
            'checkedOutAt', r.payload->>'checkedOutAt'
          ) order by r.payload->>'start')
          from household.records r
          where r.home_id = h.id
            and r.kind = 'visit'
            and r.deleted_at is null
            and r.payload->>'spId' = roles.sp_id
            and coalesce(r.payload->>'status', '') is distinct from 'cancelled'
        ), '[]'::jsonb),
        'appointments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', r.record_id,
            'providerId', r.payload->>'providerId',
            'date', r.payload->>'date',
            'startTime', r.payload->>'startTime',
            'endTime', r.payload->>'endTime',
            'title', coalesce(r.payload->>'title', '')
          ) order by r.payload->>'date', r.payload->>'startTime')
          from household.records r
          where r.home_id = h.id
            and r.kind = 'appointment'
            and r.deleted_at is null
            and r.payload->>'providerId' = roles.sp_id
        ), '[]'::jsonb)
      ) as home_row
      from (
        select m.home_id, m.sp_id
        from household.memberships m
        where m.user_id = v_uid and m.role = 'provider' and m.sp_id is not null
        union
        select p.home_id, p.sp_id
        from household.provider_memberships p
        where p.user_id = v_uid
      ) roles
      join household.homes h on h.id = roles.home_id
    ) homes
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.provider_schedule_across_homes() from public, anon;
grant execute on function public.provider_schedule_across_homes() to authenticated;

create or replace function public.provider_busy_slots(p_home_id uuid, p_sp_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_payload jsonb;
  v_account household.provider_accounts;
  v_user uuid;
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
  perform household.hit_limit('provider-busy:' || v_uid::text, 180, interval '1 hour');
  if not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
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
  v_user := v_account.user_id;
  if v_user is null then
    select coalesce(m.user_id, p.user_id) into v_user
    from household.records r
    left join household.memberships m
      on m.home_id = r.home_id and m.role = 'provider' and m.sp_id = r.record_id
    left join household.provider_memberships p
      on p.home_id = r.home_id and p.sp_id = r.record_id
    where r.home_id = p_home_id and r.kind = 'provider' and r.record_id = p_sp_id
    limit 1;
  end if;
  if v_user is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(slot order by slot->>'start')
    from (
      select jsonb_build_object(
        'start', r.payload->>'start',
        'end', r.payload->>'end',
        'label', 'Booked in-app'
      ) as slot
      from (
        select m.home_id, m.sp_id
        from household.memberships m
        where m.user_id = v_user and m.role = 'provider' and m.sp_id is not null
        union
        select p.home_id, p.sp_id
        from household.provider_memberships p
        where p.user_id = v_user
      ) roles
      join household.records r
        on r.home_id = roles.home_id
       and r.kind = 'visit'
       and r.deleted_at is null
       and r.payload->>'spId' = roles.sp_id
      where roles.home_id is distinct from p_home_id
        and coalesce(r.payload->>'status', '') is distinct from 'cancelled'
        and r.payload->>'start' is not null
        and r.payload->>'end' is not null
    ) busy
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.provider_busy_slots(uuid, text) from public, anon;
grant execute on function public.provider_busy_slots(uuid, text) to authenticated;

comment on function public.provider_busy_slots(uuid, text) is
  'Home owners and co-owners see other in-app booked times for a linked provider. The payload has start, end, and a booked label only.';

create or replace function public.provider_profile_save(p_home_id uuid, p_profile jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sp text;
  v_existing jsonb;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  v_sp := household.caller_sp_id(p_home_id);
  if v_sp is null then
    raise exception 'not allowed';
  end if;
  select payload into v_existing
  from household.records
  where home_id = p_home_id and kind = 'provider' and record_id = v_sp and deleted_at is null;
  if v_existing is null then
    raise exception 'provider not found';
  end if;
  update household.records
  set payload = v_existing || jsonb_build_object(
        'phone', coalesce(p_profile->>'phone', v_existing->>'phone'),
        'venmo', coalesce(p_profile->>'venmo', v_existing->>'venmo'),
        'zelle', coalesce(p_profile->>'zelle', v_existing->>'zelle'),
        'email', coalesce(p_profile->>'email', v_existing->>'email'),
        'updatedAt', now()
      ),
      updated_at = now()
  where home_id = p_home_id and kind = 'provider' and record_id = v_sp;
  perform household.upsert_provider_account(
    v_uid,
    coalesce(p_profile->>'phone', v_existing->>'phone'),
    coalesce(p_profile->>'email', v_existing->>'email'),
    v_existing || p_profile
  );
  perform household.sync_provider_account_homes(v_uid);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.provider_profile_save(uuid, jsonb) from public, anon;
grant execute on function public.provider_profile_save(uuid, jsonb) to authenticated;

create or replace function public.accept_magic_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
  v_member household.memberships;
  v_provider_sp text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_token is null or length(trim(p_token)) < 8 then
    raise exception 'invite ended';
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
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

  perform household.ensure_account_from_membership(v_uid);

  return jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'home_id', v_row.home_id,
    'sp_id', v_row.sp_id
  );
end;
$$;

revoke all on function public.accept_magic_invite(text) from public, anon;
grant execute on function public.accept_magic_invite(text) to authenticated;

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
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  perform household.hit_limit('accept:' || v_uid::text, 60, interval '1 hour');
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email = '' then
    return '[]'::jsonb;
  end if;
  for v_invite in
    select *
    from household.invites i
    where i.email = v_email
  loop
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
