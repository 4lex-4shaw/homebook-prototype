import type { EmergencyRecord } from './emergency';
import { demoEmergency } from './emergency';
import { persistableSrc } from './media';
import { categoryForRoomLabel, demoRooms, readRooms, ROOMS_KEY, type RoomGuide, type RoomPhoto } from './rooms';
import type { KbItem, State } from './types';
import { absorbV3Record, ensureV3State, isV3Record } from './v3State';

/** Canonical destination for every “My home” / “Open my home” control. */
export const MY_HOME_PATH = '/house';
export const MY_HOME_LABEL = 'My home';
export const OPEN_MY_HOME_LABEL = 'Open my home';

/** Legacy list and alias routes that must land on the same My home page. */
export const MY_HOME_ALIAS_PATHS = ['/knowledge', '/home', '/my-home', '/packet'] as const;

export const ROOM_RECORD_PREFIX = 'room-';

export interface HomePhoto {
  id: string;
  src: string;
  caption: string;
  source: 'note' | 'room' | 'emergency';
  ownerId: string;
}

export function myHomePath(search = ''): string {
  if (!search) return MY_HOME_PATH;
  return `${MY_HOME_PATH}${search.startsWith('?') ? search : `?${search}`}`;
}

export function isMyHomeAlias(path: string): boolean {
  const clean = path.split('?')[0] ?? path;
  return (MY_HOME_ALIAS_PATHS as readonly string[]).includes(clean);
}

export function roomRecordId(roomId: string): string {
  return roomId.startsWith(ROOM_RECORD_PREFIX) ? roomId : `${ROOM_RECORD_PREFIX}${roomId}`;
}

export function isRoomRecord(payload: { recordType?: unknown }): boolean {
  return payload.recordType === 'room';
}

export function isVoiceRecord(payload: { recordType?: unknown }): boolean {
  return payload.recordType === 'voice';
}

export function isEmergencyRecord(payload: { recordType?: unknown }): boolean {
  return payload.recordType === 'emergency';
}

export function isHomeRepoRecord(payload: { recordType?: unknown }): boolean {
  return isRoomRecord(payload) || isEmergencyRecord(payload) || isV3Record(payload);
}

const SYSTEM_NOTE_IDS = new Set(['owner-profile', 'notify-prefs', 'referrals']);

/** Household file rows that travel as kind=note but are not user Homebook notes. */
export function isSystemNoteRecord(payload: { id?: unknown; recordType?: unknown }): boolean {
  const id = typeof payload.id === 'string' ? payload.id : '';
  if (SYSTEM_NOTE_IDS.has(id)) return true;
  if (id.startsWith(ROOM_RECORD_PREFIX) || id.startsWith('mem-') || id.startsWith('otn-') || id.startsWith('voice-')) return true;
  return isHomeRepoRecord(payload) || isVoiceRecord(payload);
}

export function isUserHomeNote(payload: { id?: unknown; recordType?: unknown }): boolean {
  return !isSystemNoteRecord(payload);
}

export function roomFromPayload(payload: Record<string, unknown>, fallbackId: string): RoomGuide {
  const rawId = typeof payload.roomId === 'string' && payload.roomId
    ? payload.roomId
    : fallbackId.startsWith(ROOM_RECORD_PREFIX)
      ? fallbackId.slice(ROOM_RECORD_PREFIX.length)
      : fallbackId;
  const photo = typeof payload.photo === 'string' ? persistablePhoto(payload.photo) : '';
  const hotspots = Array.isArray(payload.hotspots) ? payload.hotspots as RoomGuide['hotspots'] : [];
  const clip = payload.clip && typeof payload.clip === 'object' ? payload.clip as RoomGuide['clip'] : undefined;
  const photoCaption = typeof payload.photoCaption === 'string' ? payload.photoCaption : undefined;
  const rawPhotos = Array.isArray(payload.photos) ? payload.photos : [];
  const photos: RoomPhoto[] = rawPhotos
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry, index) => ({
      id: typeof entry.id === 'string' && entry.id ? entry.id : `room-photo-${rawId}-${index + 1}`,
      src: typeof entry.src === 'string' ? persistablePhoto(entry.src) : '',
      caption: typeof entry.caption === 'string' ? entry.caption : undefined,
    }))
    .filter((entry) => Boolean(entry.src));
  return {
    id: rawId,
    label: typeof payload.label === 'string' ? payload.label : typeof payload.title === 'string' ? payload.title : rawId,
    category: (typeof payload.category === 'string' ? payload.category : 'general') as RoomGuide['category'],
    photo,
    photoCaption,
    ...(photos.length ? { photos } : {}),
    blurb: typeof payload.blurb === 'string' ? payload.blurb : typeof payload.body === 'string' ? payload.body : '',
    hotspots,
    clip,
    updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : undefined,
  };
}

export function emergencyFromPayload(payload: Record<string, unknown>, fallbackId: string): EmergencyRecord {
  return {
    id: typeof payload.id === 'string' ? payload.id : fallbackId,
    kind: (typeof payload.kind === 'string' ? payload.kind : 'emergency') as EmergencyRecord['kind'],
    title: typeof payload.title === 'string' ? payload.title : 'Emergency',
    location: typeof payload.location === 'string' ? payload.location : '',
    detail: typeof payload.detail === 'string' ? payload.detail : '',
    phone: typeof payload.phone === 'string' ? payload.phone : undefined,
    photo: typeof payload.photo === 'string' ? persistablePhoto(payload.photo) : undefined,
    updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : undefined,
  };
}

export function roomRecordPayload(room: RoomGuide): Record<string, unknown> {
  const photo = persistablePhoto(room.photo);
  const photos = (room.photos ?? [])
    .map((entry) => ({ ...entry, src: persistablePhoto(entry.src) }))
    .filter((entry) => Boolean(entry.src));
  const images = photos.length
    ? photos.map((entry) => ({ id: entry.id, src: entry.src, caption: entry.caption || room.label }))
    : photo
      ? [{ id: `room-photo-${room.id}`, src: photo, caption: room.photoCaption || room.label }]
      : [];
  return {
    recordType: 'room',
    roomId: room.id,
    id: roomRecordId(room.id),
    title: room.label,
    body: room.blurb,
    label: room.label,
    category: room.category,
    photo,
    photoCaption: room.photoCaption,
    ...(photos.length ? { photos } : {}),
    blurb: room.blurb,
    hotspots: room.hotspots,
    clip: room.clip,
    audienceMode: 'override',
    audience: ['all'],
    providerIds: ['all'],
    images,
    createdAt: room.updatedAt ?? new Date().toISOString(),
    updatedAt: room.updatedAt,
  };
}

export function emergencyRecordPayload(row: EmergencyRecord): Record<string, unknown> {
  const photo = row.photo ? persistablePhoto(row.photo) : '';
  return {
    recordType: 'emergency',
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.detail,
    location: row.location,
    detail: row.detail,
    phone: row.phone,
    photo,
    category: 'emergency',
    audienceMode: 'override',
    audience: ['all'],
    providerIds: ['all'],
    images: photo ? [{ id: `em-photo-${row.id}`, src: photo, caption: row.title }] : [],
    createdAt: row.updatedAt ?? new Date().toISOString(),
    updatedAt: row.updatedAt,
  };
}

function persistablePhoto(src: string): string {
  if (!src) return '';
  if (src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('media:')) return '';
  const kept = persistableSrc(src);
  if (kept) return kept;
  if (src.startsWith('images/') || src.startsWith('storage:') || src.startsWith('http')) return src;
  return '';
}

/** Keep a device-only media: photo on this phone until the home backup upload finishes. */
export function localPhotoSrc(src: string): string {
  if (!src) return '';
  if (src.startsWith('data:') || src.startsWith('blob:')) return '';
  if (src.startsWith('media:')) return src;
  return persistablePhoto(src);
}

export const DEFAULT_HOME_ROOM_ID = 'my-home';
export const DEFAULT_HOME_ROOM_LABEL = 'My home';

export function defaultHomeRoom(now = new Date().toISOString()): RoomGuide {
  return {
    id: DEFAULT_HOME_ROOM_ID,
    label: DEFAULT_HOME_ROOM_LABEL,
    category: 'general',
    photo: '',
    blurb: '',
    hotspots: [],
    updatedAt: now,
  };
}

export function roomIdFromLabel(label: string, existing: RoomGuide[]): string {
  const base = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'room';
  let id = base;
  let n = 2;
  while (existing.some((room) => room.id === id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  return id;
}

export function addNamedRoom(rooms: RoomGuide[], label: string, now = new Date().toISOString()): RoomGuide[] {
  const trimmed = label.replace(/\s+/g, ' ').trim();
  if (!trimmed) return rooms;
  return [...rooms, {
    id: roomIdFromLabel(trimmed, rooms),
    label: trimmed,
    category: categoryForRoomLabel(trimmed),
    photo: '',
    blurb: '',
    hotspots: [],
    updatedAt: now,
  }];
}

/** Pick the selected room, or create a default home room so a photo is never dropped. */
export function roomsForPhoto(
  rooms: RoomGuide[],
  selectedRoomId?: string,
  now = new Date().toISOString(),
): { rooms: RoomGuide[]; room: RoomGuide } {
  const selected = selectedRoomId ? rooms.find((room) => room.id === selectedRoomId) : undefined;
  if (selected) return { rooms, room: selected };
  if (rooms[0]) return { rooms, room: rooms[0] };
  const room = defaultHomeRoom(now);
  return { rooms: [room], room };
}

export function attachPhotoToRooms(
  rooms: RoomGuide[],
  roomId: string,
  src: string,
  now = new Date().toISOString(),
  caption?: string,
  photoId?: string,
): RoomGuide[] {
  const photoCaption = caption?.replace(/\s+/g, ' ').trim() || undefined;
  return rooms.map((room) => {
    if (room.id !== roomId) return room;
    const existingPhotos: RoomPhoto[] = room.photos?.length
      ? [...room.photos]
      : room.photo
        ? [{ id: `room-photo-${room.id}`, src: room.photo, caption: room.photoCaption }]
        : [];
    const nextId = photoId || (existingPhotos.length === 0 ? `room-photo-${room.id}` : `room-photo-${room.id}-${existingPhotos.length + 1}`);
    const already = existingPhotos.some((entry) => entry.src === src);
    const photos = already ? existingPhotos : [...existingPhotos, { id: nextId, src, caption: photoCaption }];
    return { ...room, photo: src, photoCaption, photos, updatedAt: now };
  });
}

/** One gallery of every home photo: notes, rooms, and emergency shutoffs. */
export function collectHomePhotos(state: Pick<State, 'items' | 'rooms' | 'emergency'>): HomePhoto[] {
  const photos: HomePhoto[] = [];
  const seen = new Set<string>();
  const take = (photo: HomePhoto) => {
    const key = `${photo.src}|${photo.id}`;
    if (!photo.src || seen.has(key)) return;
    seen.add(key);
    photos.push(photo);
  };
  for (const item of state.items ?? []) {
    for (const image of item.images ?? []) {
      take({
        id: image.id,
        src: image.src,
        caption: image.caption || item.title,
        source: 'note',
        ownerId: item.id,
      });
    }
  }
  for (const room of state.rooms ?? []) {
    const entries: RoomPhoto[] = room.photos?.length
      ? room.photos
      : room.photo
        ? [{ id: `room-photo-${room.id}`, src: room.photo, caption: room.photoCaption }]
        : [];
    for (const entry of entries) {
      if (!entry.src) continue;
      take({
        id: entry.id,
        src: entry.src,
        caption: entry.caption || room.label,
        source: 'room',
        ownerId: room.id,
      });
    }
  }
  for (const row of state.emergency ?? []) {
    if (!row.photo) continue;
    take({
      id: `em-photo-${row.id}`,
      src: row.photo,
      caption: row.title,
      source: 'emergency',
      ownerId: row.id,
    });
  }
  return photos;
}

export function homeRepoFingerprint(state: Pick<State, 'items' | 'rooms' | 'emergency'>): string {
  const photos = collectHomePhotos(state).map((photo) => photo.id).sort().join(',');
  const notes = (state.items ?? []).map((item) => item.id).sort().join(',');
  const rooms = (state.rooms ?? []).map((room) => room.id).sort().join(',');
  const emergency = (state.emergency ?? []).map((row) => row.id).sort().join(',');
  return `photos:${photos}|notes:${notes}|rooms:${rooms}|emergency:${emergency}`;
}

export function splitHomeRepoItems(items: Array<KbItem & { recordType?: string }>): {
  items: KbItem[];
  rooms: RoomGuide[];
  emergency: EmergencyRecord[];
  voiceNotes: import('./types').VoiceFeedback[];
} {
  const notes: KbItem[] = [];
  const rooms: RoomGuide[] = [];
  const emergency: EmergencyRecord[] = [];
  const voiceNotes: import('./types').VoiceFeedback[] = [];
  for (const item of items) {
    const payload = item as unknown as Record<string, unknown>;
    if (isRoomRecord(payload)) {
      rooms.push(roomFromPayload(payload, item.id));
      continue;
    }
    if (isEmergencyRecord(payload)) {
      emergency.push(emergencyFromPayload(payload, item.id));
      continue;
    }
    if (isV3Record(payload)) {
      continue;
    }
    if (isVoiceRecord(payload)) {
      voiceNotes.push({
        id: item.id,
        kind: 'voice',
        spId: typeof payload.spId === 'string' ? payload.spId : '',
        visitId: typeof payload.visitId === 'string' ? payload.visitId : undefined,
        createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : item.createdAt,
        transcript: typeof payload.transcript === 'string' ? payload.transcript : item.body,
        rating: typeof payload.rating === 'number' ? payload.rating : undefined,
        audioId: typeof payload.audioId === 'string' ? payload.audioId : '',
        mimeType: typeof payload.mimeType === 'string' ? payload.mimeType : 'audio/webm',
        durationSec: typeof payload.durationSec === 'number' ? payload.durationSec : undefined,
        source: payload.source === 'upload' ? 'upload' : 'recording',
        updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : undefined,
      });
      continue;
    }
    if (!isUserHomeNote({ ...payload, id: item.id })) continue;
    notes.push(item);
  }
  return { items: notes, rooms, emergency, voiceNotes };
}

export function mergeRepoRows<T extends { id: string; updatedAt?: string }>(
  local: T[],
  incoming: T[],
  deletedIds?: Map<string, number>,
): T[] {
  const map = new Map(local.map((row) => [row.id, row]));
  if (deletedIds) {
    for (const [id, deletedAt] of deletedIds) {
      const current = map.get(id);
      if (!current) continue;
      const localTime = Date.parse(current.updatedAt ?? '') || 0;
      if (localTime <= deletedAt) map.delete(id);
    }
  }
  for (const row of incoming) {
    const remoteTime = Date.parse(row.updatedAt ?? '') || 0;
    const deletedAt = deletedIds?.get(row.id);
    if (deletedAt != null && remoteTime <= deletedAt) continue;
    const current = map.get(row.id);
    const localTime = Date.parse(current?.updatedAt ?? '') || 0;
    if (!current || remoteTime >= localTime) map.set(row.id, row);
  }
  return [...map.values()];
}

/** Fill rooms and emergency from the household file, then leftover device caches. */
export function ensureHomeRepo(
  state: State,
  demo: boolean,
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined' ? null : localStorage,
): State {
  const split = splitHomeRepoItems(state.items as Array<KbItem & { recordType?: string }>);
  const roomsWereStored = Array.isArray(state.rooms);
  const emergencyWereStored = Array.isArray(state.emergency);
  const voiceWereStored = Array.isArray(state.voiceNotes);
  let rooms = roomsWereStored ? state.rooms ?? [] : split.rooms;
  let emergency = emergencyWereStored ? state.emergency ?? [] : split.emergency;
  if (!roomsWereStored && !rooms.length && storage) {
    rooms = readRooms(storage, demo);
    if (rooms.length && !demo) {
      try {
        (storage as Storage).removeItem?.(ROOMS_KEY);
      } catch {
        /* Keep the adopted rooms even if the old key stays. */
      }
    }
  }
  if (!roomsWereStored && !rooms.length && demo) rooms = demoRooms();
  if (!emergencyWereStored && !emergency.length && demo) emergency = demoEmergency();
  const voiceNotes = voiceWereStored ? state.voiceNotes ?? [] : split.voiceNotes;
  const withRepo = {
    ...state,
    items: split.items,
    voiceNotes,
    rooms: rooms.map((room) => ({
      ...room,
      photo: localPhotoSrc(room.photo),
      ...(room.photos?.length
        ? { photos: room.photos.map((entry) => ({ ...entry, src: localPhotoSrc(entry.src) })).filter((entry) => Boolean(entry.src)) }
        : {}),
    })),
    emergency,
  };
  let next = ensureV3State(withRepo, demo);
  for (const item of state.items as Array<KbItem & { recordType?: string }>) {
    const payload = item as unknown as Record<string, unknown>;
    if (isV3Record(payload)) next = absorbV3Record(next, payload);
  }
  return next;
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Legacy room rows are adopted from localStorage into home state. Native app should migrate once on the server-backed store.
export function adoptLegacyRooms(storage: Pick<Storage, 'getItem' | 'removeItem'> = localStorage): RoomGuide[] {
  const rooms = readRooms(storage, false);
  if (rooms.length) {
    try {
      storage.removeItem(ROOMS_KEY);
    } catch {
      /* Keep going if storage is locked. */
    }
  }
  return rooms;
}
