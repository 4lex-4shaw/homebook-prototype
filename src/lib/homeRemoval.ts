import type { RoomGuide, RoomPhoto } from './rooms';
import type { Persona } from './types';

/** Owners and co-owners manage household entries. Providers never see destructive remove controls. */
export function canRemoveHomeEntries(persona: Persona): boolean {
  return persona !== 'provider';
}

export function roomPhotos(room: Pick<RoomGuide, 'id' | 'photo' | 'photoCaption' | 'photos' | 'label'>): RoomPhoto[] {
  if (room.photos?.length) return room.photos.filter((entry) => Boolean(entry.src));
  if (!room.photo) return [];
  return [{ id: `room-photo-${room.id}`, src: room.photo, caption: room.photoCaption || room.label }];
}

export function roomWithoutPhoto(room: RoomGuide, photoId: string, now = new Date().toISOString()): RoomGuide {
  const photos = roomPhotos(room).filter((entry) => entry.id !== photoId);
  const cover = photos[photos.length - 1];
  return {
    ...room,
    photos,
    photo: cover?.src ?? '',
    photoCaption: cover?.caption,
    updatedAt: now,
  };
}

export function roomWithoutClip(room: RoomGuide, now = new Date().toISOString()): RoomGuide {
  const { clip: _clip, ...rest } = room;
  return { ...rest, updatedAt: now };
}

export function roomRemovalSummary(room: RoomGuide): string {
  const nested: string[] = [];
  const photos = roomPhotos(room);
  if (photos.length) nested.push(photos.length === 1 ? 'its photo' : `${photos.length} photos`);
  if (room.hotspots.length) nested.push(room.hotspots.length === 1 ? '1 pin' : `${room.hotspots.length} pins`);
  if (room.clip) nested.push('the video clip');
  const nestedCopy = nested.length
    ? ` This also removes ${nested.join(', ')}.`
    : '';
  return `Remove ${room.label} from this Homebook?${nestedCopy} Notes filed under this category stay in the book.`;
}

export function memberRemovalSummary(name: string): string {
  return `Remove ${name} from Household Members? Their card leaves this home on every phone.`;
}

export function oneTimeRemovalSummary(): string {
  return 'Remove this 1-time note? Providers will no longer see it on the visit.';
}

export function restockRemovalSummary(title: string): string {
  return `Remove “${title}” from the restock and fix queue?`;
}

export function voiceRemovalSummary(): string {
  return 'Remove this voice note? The clip and transcript leave this home.';
}
