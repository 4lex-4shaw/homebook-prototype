-- Owner, Co-Owner, and unattached Provider invites.
-- Rebuilt from live pg_get_functiondef on project ffhmsxgqzmljpyyidfrz
-- after migration 20261230191915. Do not apply from this pull request.

alter table household.magic_invites
  alter column home_id drop not null;

alter table household.magic_invites
  add column if not exists invite_kind text;

alter table household.magic_invites
  add column if not exists invitee_email text;

alter table household.magic_invites
  add column if not exists invitee_phone text;

alter table household.magic_invites
  alter column contact drop not null;

alter table household.magic_invites
  add column if not exists delivery text;

update household.magic_invites
set delivery = case
  when contact like 'qr-%' then 'qr'
  when contact like 'link-%' then 'link'
  when position('@' in coalesce(contact, '')) > 0 then 'email'
  else 'whatsapp'
end
where delivery is null;

-- Read-only live check on 2026-12-30 found one accepted co_owner row whose contact starts with qr-.
-- Null every qr-/link- placeholder so its digits cannot be saved as an invitee phone.
update household.magic_invites
set delivery = case when contact like 'link-%' then 'link' else 'qr' end,
    contact = null,
    invitee_phone = null,
    invitee_email = null
where contact like 'qr-%' or contact like 'link-%';

alter table household.magic_invites
  alter column delivery set default 'whatsapp';

alter table household.magic_invites
  alter column delivery set not null;

alter table household.magic_invites
  drop constraint if exists magic_invites_delivery_check;

alter table household.magic_invites
  add constraint magic_invites_delivery_check
  check (delivery in ('email', 'sms', 'whatsapp', 'qr', 'link'));

alter table household.magic_invites
  drop constraint if exists magic_invites_delivery_contact_check;

alter table household.magic_invites
  add constraint magic_invites_delivery_contact_check
  check (
    (delivery in ('email', 'sms', 'whatsapp') and contact is not null and length(trim(contact)) > 0)
    or (delivery in ('qr', 'link') and contact is null)
  );

update household.magic_invites
set invite_kind = case
  when role_label = 'co_owner' then 'co_owner'
  when role_label = 'owner' then 'owner'
  else 'provider'
end
where invite_kind is null;

alter table household.magic_invites
  alter column invite_kind set default 'provider';

alter table household.magic_invites
  alter column invite_kind set not null;

alter table household.magic_invites
  drop constraint if exists magic_invites_invite_kind_check;

alter table household.magic_invites
  add constraint magic_invites_invite_kind_check
  check (invite_kind in ('owner', 'co_owner', 'provider'));

alter table household.magic_invites
  drop constraint if exists magic_invites_kind_home_check;

alter table household.magic_invites
  add constraint magic_invites_kind_home_check
  check (
    (invite_kind = 'owner' and home_id is null)
    or (invite_kind = 'co_owner' and home_id is not null)
    or (invite_kind = 'provider')
  );

create index if not exists magic_invites_created_by_open_idx
  on household.magic_invites (created_by, created_at desc)
  where accepted_at is null and revoked_at is null;

create index if not exists magic_invites_invitee_email_idx
  on household.magic_invites (lower(invitee_email))
  where invitee_email is not null;

drop policy if exists magic_invites_admin_select on household.magic_invites;
create policy magic_invites_admin_select
  on household.magic_invites
  for select
  to authenticated
  using (
    (home_id is not null and household.caller_is_home_admin(home_id))
    or created_by = (select auth.uid())
  );

grant select on household.magic_invites to authenticated;

alter table household.magic_invites replica identity full;

create table if not exists household.owner_setup_pending (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table household.owner_setup_pending enable row level security;

drop policy if exists owner_setup_pending_self_select on household.owner_setup_pending;
create policy owner_setup_pending_self_select
  on household.owner_setup_pending
  for select
  to authenticated
  using (user_id = (select auth.uid()));

grant select on household.owner_setup_pending to authenticated;

alter table household.owner_setup_pending replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'household'
      and tablename = 'owner_setup_pending'
  ) then
    alter publication supabase_realtime add table household.owner_setup_pending;
  end if;
end;
$$;

create or replace function household.invite_trade_ok(p_role text)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select lower(trim(coalesce(p_role, ''))) in (
    'house_manager', 'house manager',
    'cleaner',
    'dog_walker', 'dog walker',
    'pet_sitter', 'pet sitter',
    'babysitter',
    'teacher',
    'piano_teacher', 'piano teacher',
    'music_teacher', 'music teacher',
    'tutor',
    'language_tutor', 'language tutor',
    'nurse',
    'plumber',
    'electrician',
    'hvac',
    'handyman',
    'other'
  );
$$;

create or replace function household.invite_trade_id(p_role text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case lower(trim(coalesce(p_role, '')))
    when 'house_manager' then 'house_manager'
    when 'house manager' then 'house_manager'
    when 'cleaner' then 'cleaner'
    when 'dog_walker' then 'dog_walker'
    when 'dog walker' then 'dog_walker'
    when 'pet_sitter' then 'pet_sitter'
    when 'pet sitter' then 'pet_sitter'
    when 'babysitter' then 'babysitter'
    when 'teacher' then 'teacher'
    when 'piano_teacher' then 'piano_teacher'
    when 'piano teacher' then 'piano_teacher'
    when 'music_teacher' then 'music_teacher'
    when 'music teacher' then 'music_teacher'
    when 'tutor' then 'tutor'
    when 'language_tutor' then 'language_tutor'
    when 'language tutor' then 'language_tutor'
    when 'nurse' then 'nurse'
    when 'plumber' then 'plumber'
    when 'electrician' then 'electrician'
    when 'hvac' then 'hvac'
    when 'handyman' then 'handyman'
    when 'other' then 'other'
    else null
  end;
$$;

create or replace function household.invite_trade_label(p_role text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case lower(trim(coalesce(p_role, '')))
    when 'house_manager' then 'House manager'
    when 'house manager' then 'House manager'
    when 'cleaner' then 'Cleaner'
    when 'dog_walker' then 'Dog walker'
    when 'dog walker' then 'Dog walker'
    when 'pet_sitter' then 'Pet sitter'
    when 'pet sitter' then 'Pet sitter'
    when 'babysitter' then 'Babysitter'
    when 'teacher' then 'Teacher'
    when 'piano_teacher' then 'Piano teacher'
    when 'piano teacher' then 'Piano teacher'
    when 'music_teacher' then 'Music teacher'
    when 'music teacher' then 'Music teacher'
    when 'tutor' then 'Tutor'
    when 'language_tutor' then 'Language tutor'
    when 'language tutor' then 'Language tutor'
    when 'nurse' then 'Nurse'
    when 'plumber' then 'Plumber'
    when 'electrician' then 'Electrician'
    when 'hvac' then 'HVAC'
    when 'handyman' then 'Handyman'
    else 'Other'
  end;
$$;

create or replace function household.caller_is_provider()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from household.memberships m
    where m.user_id = (select auth.uid())
      and m.role = 'provider'
      and m.sp_id is not null
      and not household.provider_lacks_home_access(m.home_id, m.sp_id)
  ) or exists (
    select 1 from household.provider_memberships p
    where p.user_id = (select auth.uid())
      and not household.provider_lacks_home_access(p.home_id, p.sp_id)
  ) or exists (
    select 1 from household.magic_invites i
    where i.accepted_by = (select auth.uid())
      and i.invite_kind = 'provider'
      and i.home_id is null
      and i.accepted_at is not null
      and i.revoked_at is null
  );
$$;

create or replace function household.caller_contact_phone()
returns text
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(
    (
      select nullif(household.normalize_phone_digits(u.phone), '')
      from auth.users u
      where u.id = (select auth.uid())
    ),
    (
      select nullif(household.normalize_phone_digits(u.raw_user_meta_data ->> 'phone'), '')
      from auth.users u
      where u.id = (select auth.uid())
    ),
    (
      select nullif(a.phone_digits, '')
      from household.provider_accounts a
      where a.user_id = (select auth.uid())
    ),
    ''
  );
$$;

create or replace function household.caller_owns_home()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from household.memberships
    where user_id = (select auth.uid())
      and role = 'customer'
  );
$$;

create or replace function household.close_sibling_account_invites(
  p_invite_id uuid,
  p_kind text,
  p_email text,
  p_phone text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := household.normalize_phone_digits(p_phone);
begin
  perform 1
  from household.magic_invites i
  where i.home_id is null
    and i.invite_kind = p_kind
    and i.accepted_at is null
    and i.revoked_at is null
    and i.id is distinct from p_invite_id
    and (
      (v_email <> '' and lower(coalesce(i.invitee_email, '')) = v_email)
      or (v_phone <> '' and household.normalize_phone_digits(i.invitee_phone) = v_phone)
      or (v_email <> '' and lower(i.contact) = v_email)
      or (v_phone <> '' and household.normalize_phone_digits(i.contact) = v_phone)
    )
  for update;

  update household.magic_invites i
  set revoked_at = now()
  where i.home_id is null
    and i.invite_kind = p_kind
    and i.accepted_at is null
    and i.revoked_at is null
    and i.id is distinct from p_invite_id
    and (
      (v_email <> '' and lower(coalesce(i.invitee_email, '')) = v_email)
      or (v_phone <> '' and household.normalize_phone_digits(i.invitee_phone) = v_phone)
      or (v_email <> '' and lower(i.contact) = v_email)
      or (v_phone <> '' and household.normalize_phone_digits(i.contact) = v_phone)
    );
end;
$$;

create or replace function household.clear_owner_setup_when_home_owned()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.role = 'customer' then
    delete from household.owner_setup_pending where user_id = new.user_id;
  end if;
  return new;
end;
$$;

drop trigger if exists memberships_clear_owner_setup on household.memberships;
create trigger memberships_clear_owner_setup
after insert or update of role, is_owner on household.memberships
for each row
execute function household.clear_owner_setup_when_home_owned();

create or replace function household.lock_invite_contacts(p_email text, p_phone text)
returns void
language plpgsql
set search_path to ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := household.normalize_phone_digits(p_phone);
begin
  if v_email <> '' then
    perform pg_advisory_xact_lock(hashtext('invite-email:' || v_email));
  end if;
  if v_phone <> '' then
    perform pg_advisory_xact_lock(hashtext('invite-phone:' || v_phone));
  end if;
end;
$$;

-- Live create_magic_invite, plus invite_kind and contact lock.
create or replace function public.create_magic_invite(
  p_home_id uuid,
  p_helper_name text,
  p_role_label text,
  p_language text,
  p_contact text,
  p_sp_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_id uuid;
  v_raw text := left(trim(coalesce(p_contact, '')), 160);
  v_open boolean := v_raw = '' or left(v_raw, 3) = 'qr-' or left(v_raw, 5) = 'link-';
  v_contact text := case when v_open then null else v_raw end;
  v_delivery text := case
    when left(v_raw, 5) = 'link-' then 'link'
    when v_open then 'qr'
    when position('@' in v_raw) > 0 then 'email'
    else 'whatsapp'
  end;
  v_sp text := nullif(trim(p_sp_id), '');
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if lower(trim(coalesce(p_role_label, ''))) in ('owner', 'co_owner', 'co-owner') then
    raise exception 'not allowed';
  end if;
  if not v_open and v_contact is null then
    raise exception 'contact required';
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  if not v_open then
    perform household.lock_invite_contacts(
      case when position('@' in v_contact) > 0 then v_contact else '' end,
      case when position('@' in v_contact) > 0 then '' else v_contact end
    );
  end if;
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
    and invite_kind = 'provider'
    and (
      (not v_open and v_contact is not null and lower(contact) = lower(v_contact))
      or (v_sp is not null and sp_id = v_sp)
    );
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into household.magic_invites (
    home_id, token_hash, helper_name, role_label, language, contact, sp_id, created_by, expires_at,
    invite_kind, invitee_email, invitee_phone, delivery
  ) values (
    p_home_id,
    household.token_hash(v_token),
    left(trim(p_helper_name), 120),
    left(trim(p_role_label), 40),
    left(coalesce(nullif(trim(p_language), ''), 'en'), 8),
    v_contact,
    v_sp,
    v_uid,
    now() + interval '14 days',
    'provider',
    case when v_contact is not null and position('@' in v_contact) > 0 then lower(v_contact) else null end,
    case when v_contact is not null and position('@' in v_contact) = 0 then nullif(regexp_replace(v_contact, '[^0-9]', '', 'g'), '') else null end,
    v_delivery
  )
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', (now() + interval '14 days'));
end;
$function$;

-- Live invite_co_owner, plus home lock. QR and link invites store a null contact.
drop function if exists public.invite_co_owner(uuid, text, text);

create or replace function public.invite_co_owner(
  p_home_id uuid,
  p_email text,
  p_name text default 'Owner'::text,
  p_delivery text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_raw text := trim(coalesce(p_email, ''));
  v_delivery text := lower(trim(coalesce(p_delivery, '')));
  v_open boolean;
  v_contact text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or not household.caller_is_home_admin(p_home_id) then
    raise exception 'not allowed';
  end if;
  if v_delivery = '' then
    v_delivery := case
      when v_raw = '' or left(v_raw, 5) = 'link-' then 'link'
      when left(v_raw, 3) = 'qr-' then 'qr'
      when position('@' in v_raw) > 0 then 'email'
      else 'whatsapp'
    end;
  end if;
  if v_delivery not in ('email', 'sms', 'whatsapp', 'qr', 'link') then
    raise exception 'not allowed';
  end if;
  v_open := v_delivery in ('qr', 'link');
  if v_open then
    v_contact := null;
  else
    if v_raw = '' or left(v_raw, 3) = 'qr-' or left(v_raw, 5) = 'link-' then
      raise exception 'contact required';
    end if;
    v_contact := case when position('@' in v_raw) > 0 then lower(v_raw) else v_raw end;
  end if;
  perform household.lock_home_for_event_decision(p_home_id);
  if not v_open then
    perform household.lock_invite_contacts(
      case when position('@' in v_contact) > 0 then v_contact else '' end,
      case when position('@' in v_contact) > 0 then '' else v_contact end
    );
    update household.magic_invites
    set revoked_at = now()
    where home_id = p_home_id
      and invite_kind = 'co_owner'
      and accepted_at is null
      and revoked_at is null
      and contact is not null
      and lower(contact) = lower(v_contact);
  end if;
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into household.magic_invites (
    home_id, token_hash, helper_name, role_label, language, contact, created_by, expires_at,
    invite_kind, invitee_email, invitee_phone, delivery
  ) values (
    p_home_id,
    household.token_hash(v_token),
    left(coalesce(nullif(trim(p_name), ''), 'Owner'), 120),
    'co_owner',
    'en',
    v_contact,
    v_uid,
    now() + interval '14 days',
    'co_owner',
    case when v_contact is not null and position('@' in v_contact) > 0 then v_contact else null end,
    case when v_contact is not null and position('@' in v_contact) = 0 then nullif(regexp_replace(v_contact, '[^0-9]', '', 'g'), '') else null end,
    v_delivery
  );
  return jsonb_build_object('ok', true, 'token', v_token);
end;
$function$;

create or replace function public.create_account_invite(
  p_kind text,
  p_email text,
  p_phone text,
  p_role_label text default '',
  p_helper_name text default '',
  p_contact text default ''
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := trim(coalesce(p_phone, ''));
  v_phone_digits text := regexp_replace(v_phone, '[^0-9]', '', 'g');
  v_raw text := left(trim(coalesce(nullif(p_contact, ''), nullif(v_email, ''), v_phone)), 160);
  v_open boolean := v_kind = 'provider' and (v_raw = '' or left(v_raw, 3) = 'qr-' or left(v_raw, 5) = 'link-') and v_email = '' and v_phone_digits = '';
  v_delivery text := case
    when v_email <> '' then 'email'
    when v_phone_digits <> '' then 'whatsapp'
    when left(v_raw, 5) = 'link-' then 'link'
    when v_open or left(v_raw, 3) = 'qr-' then 'qr'
    when position('@' in coalesce(v_raw, '')) > 0 then 'email'
    else 'whatsapp'
  end;
  v_contact text := case when v_delivery in ('qr', 'link') then null else nullif(v_raw, '') end;
  v_role text;
  v_name text;
  v_token text;
  v_id uuid;
  v_self_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_self_phone text := household.caller_contact_phone();
  v_trade_id text;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if v_kind not in ('owner', 'provider') then
    raise exception 'not allowed';
  end if;
  if v_kind = 'owner' then
    perform household.require_signup_contacts(v_email, v_phone);
    v_role := 'owner';
    v_name := left(coalesce(nullif(trim(p_helper_name), ''), 'Owner'), 120);
  else
    if not household.caller_is_provider() then
      raise exception 'not allowed';
    end if;
    if v_email = '' and v_phone_digits = '' and not v_open then
      raise exception 'contact required';
    end if;
    if v_email <> '' and not household.signup_email_ok(v_email) then
      raise exception 'Add both your email address and phone number.';
    end if;
    v_trade_id := household.invite_trade_id(p_role_label);
    if v_trade_id is null then
      raise exception 'Choose a provider type.';
    end if;
    v_role := household.invite_trade_label(v_trade_id);
    v_name := left(coalesce(nullif(trim(p_helper_name), ''), v_role), 120);
  end if;
  if (v_self_email <> '' and v_email <> '' and v_self_email = v_email)
     or (v_self_phone <> '' and v_phone_digits <> '' and v_self_phone = household.normalize_phone_digits(v_phone_digits)) then
    raise exception 'You cannot invite yourself.';
  end if;
  if not v_open then
    perform household.lock_invite_contacts(v_email, v_phone_digits);
  end if;
  update household.magic_invites
  set revoked_at = now()
  where created_by = v_uid
    and home_id is null
    and invite_kind = v_kind
    and accepted_at is null
    and revoked_at is null
    and not v_open
    and (
      (v_email <> '' and lower(coalesce(invitee_email, '')) = v_email)
      or (v_phone_digits <> '' and coalesce(invitee_phone, '') = v_phone_digits)
      or (v_contact is not null and contact is not null and lower(contact) = lower(v_contact))
    );
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into household.magic_invites (
    home_id, token_hash, helper_name, role_label, language, contact, created_by, expires_at,
    invite_kind, invitee_email, invitee_phone, delivery
  ) values (
    null,
    household.token_hash(v_token),
    v_name,
    v_role,
    'en',
    v_contact,
    v_uid,
    now() + interval '14 days',
    v_kind,
    nullif(v_email, ''),
    nullif(v_phone_digits, ''),
    v_delivery
  )
  returning id into v_id;
  return jsonb_build_object(
    'id', v_id,
    'token', v_token,
    'expires_at', (now() + interval '14 days'),
    'invite_kind', v_kind
  );
end;
$function$;

create or replace function public.open_magic_invite(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_row household.magic_invites;
  v_home household.homes;
  v_status text;
begin
  if p_token is null or length(trim(p_token)) < 8 then
    return jsonb_build_object('status', 'expired');
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token);
  if not found or v_row.revoked_at is not null or v_row.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  if v_row.home_id is not null
     and v_row.sp_id is not null
     and household.provider_is_removed(v_row.home_id, v_row.sp_id) then
    return jsonb_build_object('status', 'expired');
  end if;
  v_status := case when v_row.accepted_at is not null then 'accepted' else 'open' end;
  if v_row.home_id is not null then
    select * into v_home from household.homes where id = v_row.home_id;
  end if;
  return jsonb_build_object(
    'status', v_status,
    'home_id', v_row.home_id,
    'sp_id', v_row.sp_id,
    'helper_name', v_row.helper_name,
    'role_label', v_row.role_label,
    'invite_kind', v_row.invite_kind,
    'language', v_row.language,
    'home_name', coalesce(v_home.name, case when v_row.invite_kind = 'owner' then 'Homebook' else 'Home' end),
    'address', coalesce(v_home.address, ''),
    'contact', v_row.contact,
    'delivery', v_row.delivery,
    'invitee_email', v_row.invitee_email,
    'invitee_phone', v_row.invitee_phone,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at,
    'accepted_at', v_row.accepted_at
  );
end;
$function$;

create or replace function public.peek_magic_invite(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_row household.magic_invites;
  v_home household.homes;
  v_status text;
begin
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token);
  if not found or v_row.revoked_at is not null or v_row.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  v_status := case when v_row.accepted_at is not null then 'accepted' else 'open' end;
  if v_row.home_id is not null then
    select * into v_home from household.homes where id = v_row.home_id;
  end if;
  return jsonb_build_object(
    'status', v_status,
    'helper_name', v_row.helper_name,
    'role_label', v_row.role_label,
    'invite_kind', v_row.invite_kind,
    'language', v_row.language,
    'home_name', coalesce(v_home.name, case when v_row.invite_kind = 'owner' then 'Homebook' else 'Home' end),
    'contact_hint', case
      when v_row.delivery in ('qr', 'link') then v_row.delivery
      when v_row.delivery = 'email' or position('@' in coalesce(v_row.contact, '')) > 0 then 'email'
      else 'phone'
    end,
    'delivery', v_row.delivery,
    'accepted_at', v_row.accepted_at
  );
end;
$function$;

create or replace function public.service_magic_invite_by_hash(p_token_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_row household.magic_invites;
  v_home household.homes;
begin
  if p_token_hash is null or length(trim(p_token_hash)) < 32 then
    return null;
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = trim(p_token_hash);
  if not found then
    return null;
  end if;
  if v_row.home_id is not null then
    select * into v_home from household.homes where id = v_row.home_id;
  end if;
  return pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'home_id', v_row.home_id,
    'helper_name', v_row.helper_name,
    'role_label', v_row.role_label,
    'invite_kind', v_row.invite_kind,
    'contact', v_row.contact,
    'delivery', v_row.delivery,
    'expires_at', v_row.expires_at,
    'accepted_at', v_row.accepted_at,
    'accepted_by', v_row.accepted_by,
    'revoked_at', v_row.revoked_at,
    'home_name', coalesce(v_home.name, 'Home')
  );
end;
$function$;

create or replace function public.accept_co_owner(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
  v_member household.memberships;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
    and role_label = 'co_owner'
    and invite_kind = 'co_owner'
    and revoked_at is null
    and expires_at > now();
  if not found or v_row.home_id is null then
    raise exception 'invite ended';
  end if;
  perform household.lock_home_for_event_decision(v_row.home_id);
  select * into v_row
  from household.magic_invites
  where id = v_row.id
  for update;
  if not found
     or v_row.revoked_at is not null
     or v_row.expires_at <= now()
     or v_row.role_label is distinct from 'co_owner' then
    raise exception 'invite ended';
  end if;

  select * into v_member
  from household.memberships
  where home_id = v_row.home_id
    and user_id = v_uid;

  if v_row.accepted_at is not null then
    if v_row.accepted_by is not distinct from v_uid
      or (v_member.user_id is not null and v_member.role = 'co_owner') then
      return jsonb_build_object('home_id', v_row.home_id, 'role', 'co_owner', 'status', 'accepted');
    end if;
    raise exception 'invite ended';
  end if;

  insert into household.memberships (home_id, user_id, role, is_owner)
  values (v_row.home_id, v_uid, 'co_owner', false)
  on conflict (home_id, user_id) do update
    set role = 'co_owner', is_owner = false, sp_id = null
    where household.memberships.role is distinct from 'customer' or household.memberships.is_owner = false;

  update household.magic_invites
  set accepted_at = now(),
      accepted_by = v_uid
  where id = v_row.id
    and accepted_at is null
    and revoked_at is null;

  if not found then
    raise exception 'invite ended';
  end if;

  return jsonb_build_object('home_id', v_row.home_id, 'role', 'co_owner', 'status', 'accepted');
end;
$function$;

create or replace function public.service_accept_co_owner_invite(p_invite_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_row household.magic_invites;
  v_member household.memberships;
begin
  if p_invite_id is null or p_user_id is null then
    raise exception 'invite ended';
  end if;
  select * into v_row
  from household.magic_invites
  where id = p_invite_id;
  if not found
    or v_row.role_label is distinct from 'co_owner'
    or v_row.invite_kind is distinct from 'co_owner'
    or v_row.home_id is null
    or v_row.revoked_at is not null
    or v_row.expires_at <= now() then
    raise exception 'invite ended';
  end if;

  perform household.lock_home_for_event_decision(v_row.home_id);
  select * into v_row
  from household.magic_invites
  where id = p_invite_id
  for update;
  if not found
    or v_row.role_label is distinct from 'co_owner'
    or v_row.invite_kind is distinct from 'co_owner'
    or v_row.home_id is null
    or v_row.revoked_at is not null
    or v_row.expires_at <= now() then
    raise exception 'invite ended';
  end if;

  select * into v_member
  from household.memberships
  where home_id = v_row.home_id
    and user_id = p_user_id;

  if v_member.user_id is not null and v_member.role = 'customer' and v_member.is_owner then
    raise exception 'invite is for the invited co-owner';
  end if;

  if v_row.accepted_at is not null then
    if v_row.accepted_by is distinct from p_user_id
      and (v_member.user_id is null or v_member.role is distinct from 'co_owner') then
      raise exception 'invite used';
    end if;
  end if;

  if v_member.user_id is not null and v_member.role = 'provider' and v_member.sp_id is not null then
    insert into household.provider_memberships (home_id, user_id, sp_id)
    values (v_row.home_id, p_user_id, v_member.sp_id)
    on conflict (home_id, user_id) do update
      set sp_id = excluded.sp_id;
  end if;

  insert into household.memberships (home_id, user_id, role, is_owner)
  values (v_row.home_id, p_user_id, 'co_owner', false)
  on conflict (home_id, user_id) do update
    set role = 'co_owner', is_owner = false, sp_id = null
    where household.memberships.role is distinct from 'customer'
       or household.memberships.is_owner = false;

  update household.magic_invites
  set accepted_at = coalesce(accepted_at, now()),
      accepted_by = coalesce(accepted_by, p_user_id)
  where id = v_row.id
    and accepted_at is null
    and revoked_at is null;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'home_id', v_row.home_id,
    'role', 'co_owner',
    'already_accepted', v_row.accepted_at is not null
  );
end;
$function$;

create or replace function public.accept_magic_invite(
  p_token text,
  p_email text default ''::text,
  p_phone text default ''::text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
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
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
    and revoked_at is null
    and expires_at > now();
  if not found then
    raise exception 'invite ended';
  end if;
  if v_row.invite_kind = 'owner' or v_row.role_label = 'owner' then
    return public.accept_owner_invite(p_token, p_email, p_phone);
  end if;
  if v_row.invite_kind = 'provider' and v_row.home_id is null then
    return public.accept_unattached_provider_invite(p_token, p_email, p_phone);
  end if;
  v_home := v_row.home_id;
  if v_home is null then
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
    and invite_kind = 'provider'
    and (
      id = v_row.id
      or (v_row.contact is not null and contact is not null and lower(contact) = lower(v_row.contact))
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

create or replace function public.accept_owner_invite(
  p_token text,
  p_email text default ''::text,
  p_phone text default ''::text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
  v_email text;
  v_phone text;
  v_self_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token);
  if not found
     or v_row.invite_kind is distinct from 'owner' then
    raise exception 'invite ended';
  end if;
  v_email := coalesce(
    nullif(household.normalize_email(p_email), ''),
    nullif(household.normalize_email(v_self_email), ''),
    nullif(v_row.invitee_email, ''),
    ''
  );
  v_phone := coalesce(
    nullif(household.normalize_phone_digits(p_phone), ''),
    nullif(v_row.invitee_phone, ''),
    ''
  );
  perform household.require_signup_contacts(v_email, v_phone);
  perform household.lock_invite_contacts(v_email, v_phone);
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
  for update;
  if not found
     or v_row.invite_kind is distinct from 'owner'
     or v_row.revoked_at is not null
     or v_row.expires_at <= now() then
    raise exception 'invite ended';
  end if;
  if v_row.invitee_email is not null and v_email is distinct from v_row.invitee_email then
    raise exception 'Sign in with the invited email address.';
  end if;
  if v_row.accepted_at is not null then
    if v_row.accepted_by is not distinct from v_uid then
      if not household.caller_owns_home() then
        insert into household.owner_setup_pending (user_id)
        values (v_uid)
        on conflict (user_id) do nothing;
      end if;
      return jsonb_build_object(
        'ok', true,
        'status', 'accepted',
        'invite_kind', 'owner',
        'home_id', null,
        'needs_owner_setup', not household.caller_owns_home()
      );
    end if;
    raise exception 'invite ended';
  end if;
  update household.magic_invites
  set accepted_at = now(),
      accepted_by = v_uid
  where id = v_row.id
    and accepted_at is null
    and revoked_at is null;
  if not found then
    raise exception 'invite ended';
  end if;
  perform household.close_sibling_account_invites(v_row.id, 'owner', v_email, v_phone);
  if not household.caller_owns_home() then
    insert into household.owner_setup_pending (user_id)
    values (v_uid)
    on conflict (user_id) do nothing;
  end if;
  return jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'invite_kind', 'owner',
    'home_id', null,
    'needs_owner_setup', not household.caller_owns_home()
  );
end;
$function$;

create or replace function public.accept_unattached_provider_invite(
  p_token text,
  p_email text default ''::text,
  p_phone text default ''::text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
  v_account household.provider_accounts;
  v_email text;
  v_phone text;
  v_trade_id text;
  v_existing_trade text;
  v_kinds jsonb;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token);
  if not found
     or v_row.invite_kind is distinct from 'provider'
     or v_row.home_id is not null then
    raise exception 'invite ended';
  end if;

  select * into v_account from household.provider_accounts where user_id = v_uid;
  v_email := coalesce(
    nullif(household.normalize_email(p_email), ''),
    nullif(household.normalize_email(auth.jwt() ->> 'email'), ''),
    nullif(v_account.email, ''),
    nullif(v_row.invitee_email, ''),
    ''
  );
  v_phone := coalesce(
    nullif(household.normalize_phone_digits(p_phone), ''),
    nullif(v_account.phone_digits, ''),
    nullif(v_row.invitee_phone, ''),
    ''
  );
  perform household.require_signup_contacts(v_email, v_phone);
  perform household.lock_invite_contacts(v_email, v_phone);
  select * into v_row
  from household.magic_invites
  where token_hash = household.token_hash(p_token)
  for update;
  if not found
     or v_row.invite_kind is distinct from 'provider'
     or v_row.home_id is not null
     or v_row.revoked_at is not null
     or v_row.expires_at <= now() then
    raise exception 'invite ended';
  end if;
  select * into v_account from household.provider_accounts where user_id = v_uid;

  if v_row.accepted_at is not null then
    if v_row.accepted_by is not distinct from v_uid then
      return jsonb_build_object(
        'ok', true,
        'status', 'accepted',
        'invite_kind', 'provider',
        'home_id', null,
        'role_label', v_row.role_label,
        'trade', household.invite_trade_id(v_row.role_label)
      );
    end if;
    raise exception 'invite ended';
  end if;

  v_trade_id := household.invite_trade_id(v_row.role_label);
  if v_trade_id is null then
    raise exception 'Choose a provider type.';
  end if;
  v_existing_trade := household.invite_trade_id(coalesce(v_account.profile ->> 'trade', v_account.profile ->> 'kind', ''));
  v_kinds := coalesce(v_account.profile -> 'kinds', '[]'::jsonb);
  if jsonb_typeof(v_kinds) is distinct from 'array' then
    v_kinds := '[]'::jsonb;
  end if;
  if v_existing_trade is not null and not (v_kinds ? v_existing_trade) then
    v_kinds := v_kinds || jsonb_build_array(v_existing_trade);
  end if;
  if not (v_kinds ? v_trade_id) then
    v_kinds := v_kinds || jsonb_build_array(v_trade_id);
  end if;

  perform household.upsert_provider_account(
    v_uid,
    v_phone,
    v_email,
    jsonb_build_object(
      'email', v_email,
      'phone', v_phone,
      'trade', coalesce(v_existing_trade, v_trade_id),
      'kind', coalesce(v_existing_trade, v_trade_id),
      'kinds', v_kinds
    )
  );

  update household.magic_invites
  set accepted_at = now(),
      accepted_by = v_uid
  where id = v_row.id
    and accepted_at is null
    and revoked_at is null;
  if not found then
    raise exception 'invite ended';
  end if;
  perform household.close_sibling_account_invites(v_row.id, 'provider', v_email, v_phone);

  return jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'invite_kind', 'provider',
    'home_id', null,
    'role_label', v_row.role_label,
    'trade', v_trade_id
  );
end;
$function$;

create or replace function public.list_co_owner_invites(p_home_id uuid)
returns jsonb
language plpgsql
stable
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
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', i.id,
      'name', i.helper_name,
      'contact', i.contact,
      'delivery', i.delivery,
      'created_at', i.created_at,
      'expires_at', i.expires_at
    ) order by i.created_at desc)
    from household.magic_invites i
    where i.home_id = p_home_id
      and i.role_label = 'co_owner'
      and i.invite_kind = 'co_owner'
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now()
  ), '[]'::jsonb);
end;
$function$;

create or replace function public.list_helper_invites(p_home_id uuid)
returns jsonb
language plpgsql
stable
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
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', i.id,
      'name', i.helper_name,
      'contact', i.contact,
      'delivery', i.delivery,
      'role_label', i.role_label,
      'created_at', i.created_at,
      'expires_at', i.expires_at
    ) order by i.created_at desc)
    from household.magic_invites i
    where i.home_id = p_home_id
      and i.role_label is distinct from 'co_owner'
      and i.invite_kind = 'provider'
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now()
  ), '[]'::jsonb);
end;
$function$;

create or replace function public.list_my_sent_invites()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', i.id,
      'name', i.helper_name,
      'contact', i.contact,
      'delivery', i.delivery,
      'role_label', i.role_label,
      'invite_kind', i.invite_kind,
      'home_id', i.home_id,
      'invitee_email', i.invitee_email,
      'invitee_phone', i.invitee_phone,
      'created_at', i.created_at,
      'expires_at', i.expires_at
    ) order by i.created_at desc)
    from household.magic_invites i
    where i.created_by = v_uid
      and i.home_id is null
      and i.invite_kind in ('owner', 'provider')
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now()
  ), '[]'::jsonb);
end;
$function$;

create or replace function public.revoke_account_invite(p_invite_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  select * into v_row
  from household.magic_invites
  where id = p_invite_id
  for update;
  if not found then
    raise exception 'not allowed';
  end if;
  if v_row.home_id is not null
     or v_row.invite_kind not in ('owner', 'provider') then
    raise exception 'not allowed';
  end if;
  if v_row.created_by is distinct from v_uid then
    raise exception 'not allowed';
  end if;
  update household.magic_invites
  set revoked_at = now()
  where id = p_invite_id
    and revoked_at is null
    and accepted_at is null;
  return jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.revoke_co_owner_invite(p_invite_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row household.magic_invites;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_invite_id is null then
    raise exception 'not allowed';
  end if;
  select * into v_row
  from household.magic_invites
  where id = p_invite_id;
  if not found or v_row.role_label is distinct from 'co_owner' then
    raise exception 'not allowed';
  end if;
  if v_row.home_id is null or not household.caller_is_home_admin(v_row.home_id) then
    raise exception 'not allowed';
  end if;
  update household.magic_invites
  set revoked_at = now()
  where id = p_invite_id
    and revoked_at is null
    and accepted_at is null;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.create_account_invite(text, text, text, text, text, text) from public, anon;
revoke all on function public.accept_owner_invite(text, text, text) from public, anon;
revoke all on function public.accept_unattached_provider_invite(text, text, text) from public, anon;
revoke all on function public.list_my_sent_invites() from public, anon;
revoke all on function public.revoke_account_invite(uuid) from public, anon;

grant execute on function public.create_account_invite(text, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.accept_owner_invite(text, text, text) to authenticated, service_role;
grant execute on function public.accept_unattached_provider_invite(text, text, text) to authenticated, service_role;
grant execute on function public.list_my_sent_invites() to authenticated, service_role;
grant execute on function public.revoke_account_invite(uuid) to authenticated, service_role;

grant execute on function public.create_magic_invite(uuid, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.invite_co_owner(uuid, text, text, text) to authenticated, service_role;
grant execute on function public.accept_co_owner(text) to authenticated, service_role;
grant execute on function public.accept_magic_invite(text, text, text) to authenticated, service_role;
grant execute on function public.open_magic_invite(text) to anon, authenticated, service_role;
grant execute on function public.peek_magic_invite(text) to anon, authenticated, service_role;
grant execute on function public.list_co_owner_invites(uuid) to authenticated, service_role;
grant execute on function public.list_helper_invites(uuid) to authenticated, service_role;
grant execute on function public.revoke_co_owner_invite(uuid) to authenticated, service_role;
grant execute on function public.service_accept_co_owner_invite(uuid, uuid) to service_role;
grant execute on function public.service_magic_invite_by_hash(text) to service_role;

create or replace function public.my_owner_setup_pending()
returns boolean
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
  if household.caller_owns_home() then
    delete from household.owner_setup_pending where user_id = v_uid;
    return false;
  end if;
  return exists (
    select 1 from household.owner_setup_pending where user_id = v_uid
  );
end;
$function$;

revoke all on function public.my_owner_setup_pending() from public, anon;
grant execute on function public.my_owner_setup_pending() to authenticated, service_role;

revoke all on function household.invite_trade_ok(text) from public, anon, authenticated;
revoke all on function household.invite_trade_id(text) from public, anon, authenticated;
revoke all on function household.invite_trade_label(text) from public, anon, authenticated;
revoke all on function household.lock_invite_contacts(text, text) from public, anon, authenticated;
revoke all on function household.caller_is_provider() from public, anon, authenticated;
revoke all on function household.caller_contact_phone() from public, anon, authenticated;
revoke all on function household.caller_owns_home() from public, anon, authenticated;
revoke all on function household.close_sibling_account_invites(uuid, text, text, text) from public, anon, authenticated;
revoke all on function household.clear_owner_setup_when_home_owned() from public, anon, authenticated;
