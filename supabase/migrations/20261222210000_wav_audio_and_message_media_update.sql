-- WAV voice notes must upload. Older chat memos can attach a storage path after
-- the file is recovered from the recording device.
-- Apply after merge. Do not run this from the coding agent against production.
-- Apply after 20261222200000_message_authors_and_visit_privacy.sql.

update storage.buckets
set allowed_mime_types = array[
  'image/jpeg', 'image/png', 'image/webp', 'image/svg+xml',
  'audio/mp4', 'audio/webm', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/wave',
  'video/mp4', 'video/webm', 'video/quicktime'
]
where id = 'homebook-media';

create or replace function public.update_home_message_media(
  p_home_id uuid,
  p_message_id text,
  p_media jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_author uuid;
begin
  if v_uid is null then
    raise exception 'sign in first';
  end if;
  if p_home_id is null or p_message_id is null or p_message_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid record id';
  end if;
  if p_media is null or jsonb_typeof(p_media) <> 'object' then
    raise exception 'invalid message';
  end if;
  select role into v_role
  from household.memberships
  where home_id = p_home_id and user_id = v_uid;
  if v_role is null then
    raise exception 'not a member';
  end if;
  select author_user_id into v_author
  from household.home_messages
  where home_id = p_home_id and id = p_message_id;
  if v_author is null then
    raise exception 'not allowed';
  end if;
  if v_author <> v_uid and v_role not in ('customer', 'co_owner') then
    raise exception 'not allowed';
  end if;
  update household.home_messages
  set media = p_media
  where home_id = p_home_id and id = p_message_id;
  update household.message_media
  set media_path = coalesce(p_media->>'mediaPath', p_media->>'photoSrc', media_path),
      mime_type = coalesce(p_media->>'mimeType', mime_type),
      transcript = coalesce(p_media->>'transcript', transcript)
  where home_id = p_home_id and message_id = p_message_id;
  if not found then
    insert into household.message_media (home_id, message_id, kind, media_path, mime_type, transcript)
    values (
      p_home_id,
      p_message_id,
      case when coalesce(p_media->>'mimeType', '') like 'audio/%' then 'voice' else 'photo' end,
      coalesce(p_media->>'mediaPath', p_media->>'photoSrc', ''),
      coalesce(p_media->>'mimeType', 'audio/webm'),
      p_media->>'transcript'
    );
  end if;
end;
$$;

revoke all on function public.update_home_message_media(uuid, text, jsonb) from public, anon;
grant execute on function public.update_home_message_media(uuid, text, jsonb) to authenticated;

comment on function public.update_home_message_media(uuid, text, jsonb) is
  'Attach a recovered chat media path after the recording device uploads the file.';
