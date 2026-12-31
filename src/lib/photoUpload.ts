import { readMeta } from './householdCache';
import { trackPendingSave } from './pendingSaves';
import { fileToJpegBlob, fileToStoredImage } from './images';
import {
  cacheIdForPath,
  cacheMedia,
  deleteHomeMedia,
  isMediaSrc,
  isStorageSrc,
  loadCachedMedia,
  mediaSrc,
  PHOTO_UPLOAD_FAILED,
  storageObjectPath,
  storageSrc,
  uploadHomeMedia,
} from './media';
import { attachPhotoToRooms, roomsForPhoto } from './myHome';
import { liveSharedHome, PHOTO_SHARE_SYNC_FAILED, requireCloudPhotoSrc } from './sharedPhoto';
import { encodeAudioForStorage, normalizeAudioType, normalizeVideoType } from './homeAudio';
import { loadVoiceBlob } from './voiceMedia';
import { supabase } from './supabaseClient';
import type { RoomGuide } from './rooms';
import type { Message, State } from './types';

export const PHOTO_SAVED_COPY = 'Photo saved';
export const PHOTO_WAITING_BACKUP_COPY = 'Photo saved on this phone. It will upload when the home backup finishes.';
export const PHOTO_SYNC_FAILED_COPY =
  'A photo is only on this phone. Homebook will retry saving it for everyone in this home.';

export function homeBackupId(): string | null {
  return readMeta()?.homeId ?? null;
}

/** Cache a camera/library file, then upload the JPEG when this home has a backup id. */
export async function storeAndUploadPhoto(file: File, imageId: string, folder = 'notes'): Promise<string> {
  return trackPendingSave((async () => {
    const media = await fileToStoredImage(file, imageId);
    if (liveSharedHome() && !homeBackupId()) throw new Error(PHOTO_SHARE_SYNC_FAILED);
    const uploaded = await uploadCachedPhoto(imageId, folder);
    return requireCloudPhotoSrc(uploaded ?? media);
  })());
}

/** Save a My home photo even when the home has no rooms yet. Never drops the file. */
export async function saveHomePhoto(input: {
  rooms: RoomGuide[];
  selectedRoomId?: string;
  file: File;
  caption?: string;
  now?: string;
}): Promise<{ rooms: RoomGuide[]; src: string; roomId: string }> {
  const now = input.now ?? new Date().toISOString();
  const prepared = roomsForPhoto(input.rooms, input.selectedRoomId, now);
  const imageId = `room-${prepared.room.id}-${Date.now()}`;
  const src = await storeAndUploadPhoto(input.file, imageId, 'rooms');
  return {
    rooms: attachPhotoToRooms(prepared.rooms, prepared.room.id, src, now, input.caption),
    src,
    roomId: prepared.room.id,
  };
}

export async function jpegFileFromBlob(blob: Blob, name = 'photo.jpg'): Promise<File> {
  const jpeg = await fileToJpegBlob(blob);
  return new File([jpeg], name, { type: jpeg.type || 'image/jpeg' });
}

/** True when a stored household photo can actually be shown. */
export function usableHouseholdPhoto(src?: string): string | undefined {
  if (!src || src === 'saved') return undefined;
  if (
    src.startsWith('data:')
    || src.startsWith('blob:')
    || src.startsWith('http')
    || src.startsWith('media:')
    || src.startsWith('storage:')
    || src.startsWith('/')
    || src.startsWith('images/')
    || src.startsWith('avatars/')
    || src.includes('/avatars/')
  ) {
    return src;
  }
  return undefined;
}

/** Cache a household member photo and upload it when this home has a backup. */
export async function storeMemberPhoto(file: File, memberId: string): Promise<string> {
  const imageId = `member-${memberId}-${Date.now()}`;
  return storeAndUploadPhoto(file, imageId, 'members');
}

export async function uploadCachedPhoto(imageId: string, folder = 'notes'): Promise<string | null> {
  const homeId = homeBackupId();
  if (!homeId) return null;
  const blob = await loadCachedMedia(imageId);
  if (!blob) throw new Error(PHOTO_UPLOAD_FAILED);
  const contentType = blob.type && blob.type !== 'application/octet-stream' ? blob.type : 'image/jpeg';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType) && contentType !== 'image/jpg') {
    throw new Error(PHOTO_UPLOAD_FAILED);
  }
  const objectPath = await uploadHomeMedia({
    homeId,
    path: `${folder}/${imageId}.jpg`,
    blob,
    contentType: 'image/jpeg',
  });
  await cacheMedia(cacheIdForPath(objectPath), blob, 'image/jpeg');
  return storageSrc(objectPath);
}

export async function publishLocalSrc(src: string, folder = 'notes'): Promise<string> {
  if (!src || isStorageSrc(src) || !isMediaSrc(src)) return src;
  const uploaded = await uploadCachedPhoto(src.slice('media:'.length), folder);
  return uploaded ?? src;
}

async function publishClip(mediaId: string): Promise<string> {
  if (!mediaId || isStorageSrc(mediaId)) return mediaId;
  const homeId = homeBackupId();
  if (!homeId) return mediaId;
  const cacheId = isMediaSrc(mediaId) ? mediaId.slice('media:'.length) : mediaId;
  const blob = await loadCachedMedia(cacheId);
  if (!blob) return mediaId;
  const contentType = normalizeVideoType(blob.type);
  const path = await uploadHomeMedia({
    homeId,
    path: `clips/${cacheId}`,
    blob,
    contentType,
  });
  await cacheMedia(cacheIdForPath(path), blob, contentType);
  return storageSrc(path);
}

async function uploadChatAudio(homeId: string, mediaId: string, blob: Blob, mimeType: string): Promise<string> {
  const prepared = await encodeAudioForStorage(blob, mimeType || blob.type);
  const path = await uploadHomeMedia({
    homeId,
    path: `messages/${mediaId}`,
    blob: prepared.blob,
    contentType: prepared.contentType,
  });
  await cacheMedia(cacheIdForPath(path), prepared.blob, prepared.contentType);
  return path;
}

async function syncChatMediaPath(message: Message): Promise<void> {
  const meta = readMeta();
  if (!meta?.homeId || !message.media?.mediaPath || message.pending) return;
  const { error } = await supabase.rpc('update_home_message_media', {
    p_home_id: meta.homeId,
    p_message_id: message.id,
    p_media: message.media,
  });
  if (error) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('homebook:thread-error', { detail: error.message }));
    }
    throw new Error(error.message);
  }
}

async function publishChatMedia(message: Message): Promise<Message> {
  const media = message.media;
  if (!media) return message;
  const homeId = homeBackupId();
  if (!homeId) return message;
  let photoSrc = media.photoSrc;
  if (photoSrc) {
    try {
      photoSrc = await publishLocalSrc(photoSrc, 'messages');
    } catch {
      photoSrc = media.photoSrc;
    }
  }
  let mediaPath = media.mediaPath;
  if (message.kind === 'voice' && media.mediaId && !mediaPath) {
    const blob = await loadCachedMedia(media.mediaId) ?? await loadVoiceBlob(media.mediaId);
    if (blob) {
      mediaPath = await uploadChatAudio(homeId, media.mediaId, blob, media.mimeType || blob.type);
    }
  }
  if (photoSrc === media.photoSrc && mediaPath === media.mediaPath) return message;
  const next = {
    ...message,
    media: {
      ...media,
      photoSrc,
      mediaPath: mediaPath || (photoSrc && isStorageSrc(photoSrc) ? storageObjectPath(photoSrc) : media.mediaPath),
    },
  };
  await syncChatMediaPath(next);
  return next;
}

export async function removeStoredPhoto(src: string): Promise<void> {
  if (!isStorageSrc(src) || !homeBackupId()) return;
  await deleteHomeMedia(storageObjectPath(src));
}

function stampIfChanged<T extends { updatedAt?: string }>(row: T, changed: boolean, now: string): T {
  return changed ? { ...row, updatedAt: now } : row;
}

/** Upload device-only media: photos so the next home push stores storage: paths. */
export async function publishHomePhotos(state: State, now = new Date().toISOString()): Promise<{ state: State; failed: boolean }> {
  return trackPendingSave(publishHomePhotosNow(state, now));
}

async function publishHomePhotosNow(state: State, now = new Date().toISOString()): Promise<{ state: State; failed: boolean }> {
  if (!homeBackupId()) return { state, failed: false };
  let failed = false;

  const publish = async (src: string | undefined, folder: string): Promise<string | undefined> => {
    if (!src) return src;
    try {
      return await publishLocalSrc(src, folder);
    } catch {
      failed = true;
      return src;
    }
  };

  const items = [];
  for (const item of state.items) {
    let changed = false;
    const images = [];
    for (const image of item.images) {
      const src = (await publish(image.src, 'notes')) ?? image.src;
      if (src !== image.src) changed = true;
      images.push(src === image.src ? image : { ...image, src });
    }
    items.push(stampIfChanged({ ...item, images }, changed, now));
  }

  const visits = [];
  for (const visit of state.visits) {
    let changed = false;
    const proof = [];
    for (const row of visit.proof ?? []) {
      const photoSrc = await publish(row.photoSrc, 'visits');
      if (photoSrc !== row.photoSrc) changed = true;
      proof.push(photoSrc === row.photoSrc ? row : { ...row, photoSrc });
    }
    const checklist = [];
    for (const task of visit.checklist ?? []) {
      const photoSrc = await publish(task.photoSrc, 'visits');
      if (photoSrc !== task.photoSrc) changed = true;
      checklist.push(photoSrc === task.photoSrc ? task : { ...task, photoSrc });
    }
    visits.push(stampIfChanged({
      ...visit,
      proof: visit.proof ? proof : visit.proof,
      checklist: visit.checklist ? checklist : visit.checklist,
    }, changed, now));
  }

  const issues = [];
  for (const issue of state.issues ?? []) {
    const photoSrc = await publish(issue.photoSrc, 'issues');
    const changed = photoSrc !== issue.photoSrc;
    issues.push(stampIfChanged({ ...issue, photoSrc }, changed, now));
  }

  const reimbursements = [];
  for (const row of state.reimbursements ?? []) {
    const receiptSrc = await publish(row.receiptSrc, 'receipts');
    reimbursements.push(receiptSrc === row.receiptSrc ? row : { ...row, receiptSrc });
  }

  const rooms = [];
  for (const room of state.rooms ?? []) {
    const photo = await publish(room.photo, 'rooms');
    let changed = photo !== room.photo;
    let photos = room.photos;
    if (room.photos?.length) {
      photos = [];
      for (const entry of room.photos) {
        const nextSrc = (await publish(entry.src, 'rooms')) ?? entry.src;
        if (nextSrc !== entry.src) changed = true;
        photos.push(nextSrc === entry.src ? entry : { ...entry, src: nextSrc });
      }
    }
    let clip = room.clip;
    if (clip?.mediaId) {
      const uploaded = await publishClip(clip.mediaId);
      if (uploaded && uploaded !== clip.mediaId) {
        changed = true;
        clip = { ...clip, mediaId: uploaded };
      }
    }
    rooms.push(stampIfChanged({ ...room, photo: photo ?? room.photo, clip, ...(photos ? { photos } : {}) }, changed, now));
  }

  const emergency = [];
  for (const row of state.emergency ?? []) {
    const photo = await publish(row.photo, 'emergency');
    emergency.push(stampIfChanged({ ...row, photo }, photo !== row.photo, now));
  }

  const householdMembers = [];
  for (const member of state.householdMembers ?? []) {
    const photo = await publish(member.photo, 'members');
    householdMembers.push(stampIfChanged({ ...member, photo }, photo !== member.photo, now));
  }

  const messages = [];
  const myRole = state.persona === 'provider' ? 'provider' : 'customer';
  for (const message of state.messages) {
    if (message.from !== myRole) {
      messages.push(message);
      continue;
    }
    try {
      const published = await publishChatMedia(message);
      messages.push(published);
    } catch {
      failed = true;
      messages.push(message);
    }
  }

  const voiceNotes = [];
  for (const note of state.voiceNotes ?? []) {
    if (!note.audioId || isStorageSrc(note.audioId) || !homeBackupId()) {
      voiceNotes.push(note);
      continue;
    }
    try {
      const blob = await loadVoiceBlob(note.audioId);
      if (!blob) {
        voiceNotes.push(note);
        continue;
      }
      const prepared = await encodeAudioForStorage(blob, note.mimeType || blob.type);
      const path = await uploadHomeMedia({
        homeId: homeBackupId()!,
        path: `voice/${note.audioId}`,
        blob: prepared.blob,
        contentType: prepared.contentType || normalizeAudioType(note.mimeType),
      });
      await cacheMedia(cacheIdForPath(path), prepared.blob, prepared.contentType);
      voiceNotes.push({ ...note, audioId: storageSrc(path), mimeType: prepared.contentType, updatedAt: now });
    } catch {
      failed = true;
      voiceNotes.push(note);
    }
  }

  const next: State = {
    ...state,
    items,
    visits,
    issues: state.issues ? issues : state.issues,
    reimbursements: state.reimbursements ? reimbursements : state.reimbursements,
    messages,
    rooms: state.rooms ? rooms : state.rooms,
    emergency: state.emergency ? emergency : state.emergency,
    householdMembers: state.householdMembers ? householdMembers : state.householdMembers,
    voiceNotes: state.voiceNotes ? voiceNotes : state.voiceNotes,
  };
  return { state: next, failed };
}

export function photoSaveFeedback(src: string): string {
  if (isStorageSrc(src)) return PHOTO_SAVED_COPY;
  if (homeBackupId()) return PHOTO_UPLOAD_FAILED;
  return PHOTO_WAITING_BACKUP_COPY;
}

export { mediaSrc };
