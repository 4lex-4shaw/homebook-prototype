import type { PhotoHotspot } from './hotspots';
import { CATEGORIES, type CategoryId } from './types';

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

export type HomebookGroupId = 'rooms' | 'family' | 'pets' | 'furniture';

export interface HomebookRoomGroup {
  id: HomebookGroupId;
  label: string;
  roomIds: string[];
}

/** Book tab groups. Custom rooms stay with Rooms unless the name or category is family, pets, or furniture. */
export const HOMEBOOK_ROOM_GROUPS: HomebookRoomGroup[] = [
  { id: 'rooms', label: 'Rooms', roomIds: ['kitchen', 'laundry', 'plants', 'entry'] },
  { id: 'family', label: 'Family', roomIds: [] },
  { id: 'pets', label: 'Pets', roomIds: ['pets'] },
  { id: 'furniture', label: 'Furniture/Items', roomIds: ['piano'] },
];

const FURNITURE_LABEL = /\b(piano|couch|sofa|bed|mattress|dresser|nightstand|ottoman|crib|furniture)\b/i;
const FAMILY_LABEL = /\b(family|kids?|child|children|nursery)\b/i;
const PETS_LABEL = /\b(pets?|dog|cat|puppy)\b/i;

export function bookGroupIdForRoom(room: Pick<RoomGuide, 'id' | 'label' | 'category'>): HomebookGroupId {
  if (room.id === 'pets' || room.category === 'pets' || PETS_LABEL.test(room.label)) return 'pets';
  if (room.category === 'family' || FAMILY_LABEL.test(room.label)) return 'family';
  if (room.id === 'piano' || room.category === 'piano' || room.category === 'furniture' || FURNITURE_LABEL.test(room.label)) {
    return 'furniture';
  }
  return 'rooms';
}

export function bookGroupIdForCategory(category: CategoryId): HomebookGroupId {
  if (category === 'pets' || category === 'supplies') return 'pets';
  if (category === 'family') return 'family';
  if (category === 'piano' || category === 'furniture') return 'furniture';
  return 'rooms';
}

export function bookGroupForRoom(room: Pick<RoomGuide, 'id' | 'label' | 'category'>): HomebookRoomGroup {
  const id = bookGroupIdForRoom(room);
  return HOMEBOOK_ROOM_GROUPS.find((group) => group.id === id) ?? HOMEBOOK_ROOM_GROUPS[0];
}

export function bookGroupForCategory(category: CategoryId): HomebookRoomGroup {
  const id = bookGroupIdForCategory(category);
  return HOMEBOOK_ROOM_GROUPS.find((group) => group.id === id) ?? HOMEBOOK_ROOM_GROUPS[0];
}

export function categoryForRoomLabel(label: string): CategoryId {
  const text = label.trim();
  if (/\bkitchen\b/i.test(text)) return 'kitchen';
  if (/\blaundry\b/i.test(text)) return 'laundry';
  if (/\bplants?\b/i.test(text)) return 'plants';
  if (/\b(entry|door|lockbox)\b/i.test(text)) return 'apartment_access';
  if (PETS_LABEL.test(text)) return 'pets';
  if (FAMILY_LABEL.test(text)) return 'family';
  if (/\bpiano\b/i.test(text)) return 'piano';
  if (FURNITURE_LABEL.test(text)) return 'furniture';
  return 'general';
}

export function noteLocationLabel(category: CategoryId, detail?: string): string {
  const group = bookGroupForCategory(category);
  const leaf = detail?.trim() || CATEGORIES.find((row) => row.id === category)?.label || 'Home';
  return `${group.label} › ${leaf}`;
}

export interface NoteLocationChoice {
  key: string;
  category: CategoryId;
  label: string;
}

export function noteLocationChoices(
  rooms: RoomGuide[],
  members: Array<{ id: string; kind: string; name: string }> = [],
): NoteLocationChoice[] {
  const choices: NoteLocationChoice[] = [];
  const seen = new Set<string>();
  const add = (choice: NoteLocationChoice) => {
    const labelKey = `label:${choice.label.toLowerCase()}`;
    if (seen.has(choice.key) || seen.has(labelKey)) return;
    seen.add(choice.key);
    seen.add(labelKey);
    choices.push(choice);
  };

  for (const group of HOMEBOOK_ROOM_GROUPS) {
    for (const room of roomsInBookGroup(rooms, group)) {
      add({
        key: `room:${room.id}`,
        category: room.category,
        label: `${group.label} › ${room.label}`,
      });
    }
    if (group.id === 'family') {
      for (const member of members.filter((row) => row.kind !== 'pet')) {
        add({
          key: `member:${member.id}`,
          category: 'family',
          label: `Family › ${member.name}`,
        });
      }
    }
    if (group.id === 'pets') {
      for (const member of members.filter((row) => row.kind === 'pet')) {
        add({
          key: `member:${member.id}`,
          category: 'pets',
          label: `Pets › ${member.name}`,
        });
      }
    }
    for (const category of CATEGORIES) {
      if (bookGroupIdForCategory(category.id) !== group.id) continue;
      add({
        key: `category:${category.id}`,
        category: category.id,
        label: noteLocationLabel(category.id),
      });
    }
  }
  return choices;
}

export function roomsInBookGroup(
  rooms: RoomGuide[],
  group: { id: string; roomIds?: string[] },
): RoomGuide[] {
  return rooms.filter((room) => bookGroupIdForRoom(room) === group.id);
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
