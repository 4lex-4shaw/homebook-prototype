import type { PhotoHotspot } from './hotspots';
import type { CategoryId } from './types';

export interface RoomClip {
  id: string;
  mediaId: string;
  durationSec: number;
  caption: string;
}

export interface RoomPhoto {
  id: string;
  src: string;
  caption?: string;
}

export interface RoomGuide {
  id: string;
  label: string;
  category: CategoryId;
  photo: string;
  photoCaption?: string;
  photos?: RoomPhoto[];
  blurb: string;
  hotspots: PhotoHotspot[];
  clip?: RoomClip;
  updatedAt?: string;
}

export const ROOMS_KEY = 'homebook.rooms.v1';

export function demoRooms(): RoomGuide[] {
  return [
    {
      id: 'entry',
      label: 'Entry',
      category: 'apartment_access',
      photo: 'images/lockbox.svg',
      blurb: 'Street door, buzzer, spare key',
      hotspots: [
        { id: 'pin-lockbox', n: 1, x: 62, y: 48, label: 'Lockbox', note: 'Black box on the stairwell railing, just past 4B.' },
        { id: 'pin-buzzer', n: 2, x: 28, y: 36, label: 'Buzzer', note: 'Buzz 4B after the street door code.' },
      ],
    },
    {
      id: 'kitchen',
      label: 'Kitchen',
      category: 'kitchen',
      photo: 'images/espresso.svg',
      blurb: 'Espresso, Dishwasher',
      hotspots: [
        { id: 'pin-espresso', n: 1, x: 48, y: 42, label: 'Espresso', note: 'Wipe with a dry cloth only. The steam wand spots if it is wet.' },
        { id: 'pin-wand', n: 2, x: 70, y: 58, label: 'Steam wand', note: 'Purge, then wipe dry. Do not soak the cloth.' },
      ],
    },
    {
      id: 'pets',
      label: 'Pets',
      category: 'pets',
      photo: 'images/harness.svg',
      blurb: 'Miso, the harness, and the evening pill.',
      hotspots: [
        { id: 'pin-harness', n: 1, x: 50, y: 50, label: 'Harness', note: 'Blue harness on the hook. Collar is for the tag only.' },
      ],
    },
    {
      id: 'plants',
      label: 'Plants',
      category: 'plants',
      photo: 'images/plant.svg',
      blurb: 'Fiddle leaf and the watering can.',
      hotspots: [
        { id: 'pin-soil', n: 1, x: 46, y: 64, label: 'Soil', note: 'Water only when dry an inch down. One cup.' },
      ],
    },
    {
      id: 'piano',
      label: 'Piano',
      category: 'piano',
      photo: 'images/piano.svg',
      blurb: 'The instrument and the bench.',
      hotspots: [
        { id: 'pin-keys', n: 1, x: 52, y: 40, label: 'Keys', note: 'Close the fallboard after lessons.' },
      ],
    },
    {
      id: 'laundry',
      label: 'Laundry',
      category: 'laundry',
      photo: 'images/vacuum.svg',
      blurb: 'Delicate wool cycle',
      hotspots: [
        { id: 'pin-vacuum', n: 1, x: 44, y: 55, label: 'Vacuum', note: 'Hall closet, left side.' },
      ],
    },
  ];
}

export function readRooms(storage: Pick<Storage, 'getItem'> = localStorage, demo = false): RoomGuide[] {
  try {
    const parsed = JSON.parse(storage.getItem(ROOMS_KEY) ?? '') as RoomGuide[];
    if (Array.isArray(parsed) && parsed.length) return parsed;
  } catch {
    /* Fall through to demo or empty. */
  }
  return demo ? demoRooms() : [];
}

export function writeRooms(rooms: RoomGuide[], storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(ROOMS_KEY, JSON.stringify(rooms));
}

export function roomById(rooms: RoomGuide[], id: string): RoomGuide | undefined {
  return rooms.find((room) => room.id === id);
}

/** Book tab groups. Custom rooms belong with Rooms & Appliances, not only the demo ids. */
export const HOMEBOOK_ROOM_GROUPS: Array<{ id: string; label: string; roomIds: string[] }> = [
  { id: 'rooms', label: '🏠 Rooms & Appliances', roomIds: ['kitchen', 'laundry', 'piano', 'plants', 'entry'] },
  { id: 'pets', label: 'Pets', roomIds: ['pets'] },
];

export function roomsInBookGroup(
  rooms: RoomGuide[],
  group: { id: string; roomIds: string[] },
  groups: Array<{ id: string; roomIds: string[] }> = HOMEBOOK_ROOM_GROUPS,
): RoomGuide[] {
  const listed = new Set(groups.flatMap((row) => row.roomIds));
  return rooms.filter((room) => {
    if (group.roomIds.includes(room.id)) return true;
    if (group.id !== 'rooms') return false;
    if (room.id === 'pets' || room.category === 'pets') return false;
    return !listed.has(room.id);
  });
}

export function roomPath(roomId: string): string {
  return `/house?room=${encodeURIComponent(roomId)}`;
}

export function notePath(noteId: string): string {
  return `/note/${encodeURIComponent(noteId)}`;
}

export function stickerHref(path: string, origin = typeof window === 'undefined' ? '' : window.location.origin, base = ''): string {
  const prefix = `${origin}${base}`.replace(/\/$/, '');
  return `${prefix}/#${path.startsWith('/') ? path : `/${path}`}`;
}
