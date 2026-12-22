import { readMeta } from './householdCache';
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
import type { RoomGuide } from './rooms';
import type { State } from './types';

export const PHOTO_SAVED_COPY = 'Photo saved';
export const PHOTO_WAITING_BACKUP_COPY = 'Photo saved on this phone. It will upload when the home backup finishes.';
export const PHOTO_SYNC_FAILED_COPY =
  'A photo is only on this phone. Homebook will retry saving it for everyone in this home.';

export function homeBackupId(): string | null {
  return readMeta()?.homeId ?? null;
}

/** Cache a camera/library file, then upload the JPEG when this home has a backup id. */
export async function storeAndUploadPhoto(file: File, imageId: string, folder = 'notes'): Promise<string> {
  const media = await fileToStoredImage(file, imageId);
  if (liveSharedHome() && !homeBackupId()) throw new Error(PHOTO_SHARE_SYNC_FAILED);
  const uploaded = await uploadCachedPhoto(imageId, folder);
  return requireCloudPhotoSrc(uploaded ?? media);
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

export async function removeStoredPhoto(src: string): Promise<void> {
  if (!isStorageSrc(src) || !homeBackupId()) return;
  await deleteHomeMedia(storageObjectPath(src));
}

function stampIfChanged<T extends { updatedAt?: string }>(row: T, changed: boolean, now: string): T {
  return changed ? { ...row, updatedAt: now } : row;
}

/** Upload device-only media: photos so the next home push stores storage: paths. */
export async function publishHomePhotos(state: State, now = new Date().toISOString()): Promise<{ state: State; failed: boolean }> {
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
    rooms.push(stampIfChanged({ ...room, photo: photo ?? room.photo, ...(photos ? { photos } : {}) }, changed, now));
  }

  const emergency = [];
  for (const row of state.emergency ?? []) {
    const photo = await publish(row.photo, 'emergency');
    emergency.push(stampIfChanged({ ...row, photo }, photo !== row.photo, now));
  }

  const messages = [];
  for (const message of state.messages) {
    const photoSrc = await publish(message.media?.photoSrc, 'messages');
    if (!message.media || photoSrc === message.media.photoSrc) {
      messages.push(message);
      continue;
    }
    messages.push({
      ...message,
      media: {
        ...message.media,
        photoSrc,
        mediaPath: photoSrc && isStorageSrc(photoSrc) ? storageObjectPath(photoSrc) : message.media.mediaPath,
      },
    });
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
  };
  return { state: next, failed };
}

export function photoSaveFeedback(src: string): string {
  if (isStorageSrc(src)) return PHOTO_SAVED_COPY;
  if (homeBackupId()) return PHOTO_UPLOAD_FAILED;
  return PHOTO_WAITING_BACKUP_COPY;
}

export { mediaSrc };
