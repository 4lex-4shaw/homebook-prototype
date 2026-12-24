import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyHomeState, freshState } from '../data/load';
import { recordsFromState, mergeHousehold } from './household';
import {
  addNamedRoom,
  collectHomePhotos,
  ensureHomeRepo,
  homeRepoFingerprint,
  isMyHomeAlias,
  MY_HOME_PATH,
  myHomePath,
  roomRecordId,
  roomsForPhoto,
} from './myHome';
import {
  bookGroupIdForCategory,
  demoRooms,
  HOMEBOOK_ROOM_GROUPS,
  noteLocationChoices,
  roomsInBookGroup,
} from './rooms';
import { primaryNav } from '../shells/nav';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return path.endsWith('.ts') || path.endsWith('.tsx') ? [path] : [];
  });
}

describe('canonical My home destination', () => {
  it('uses /house as the one My home route and treats list aliases as redirects', () => {
    expect(MY_HOME_PATH).toBe('/house');
    expect(myHomePath('category=kitchen')).toBe('/house?category=kitchen');
    expect(isMyHomeAlias('/knowledge')).toBe(true);
    expect(isMyHomeAlias('/home')).toBe(true);
    expect(isMyHomeAlias('/packet')).toBe(true);
    expect(isMyHomeAlias('/house')).toBe(false);
    expect(primaryNav('customer', 'phone').find((item) => item.label === 'Homebook')?.to).toBe(MY_HOME_PATH);
    expect(primaryNav('customer', 'phone').filter((item) => /home|house|homebook/i.test(item.label)).map((item) => item.label)).toEqual(['Homebook']);
  });

  it('sends every My home and Open my home control to the same route', () => {
    const files = walk(new URL('..', import.meta.url).pathname);
    const hits: string[] = [];
    for (const file of files) {
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue;
      const source = readFileSync(file, 'utf8');
      const labels = [...source.matchAll(/>(Open my home|Open My home|My home)</g)];
      if (!labels.length && !source.includes('OPEN_MY_HOME_LABEL') && !source.includes('MY_HOME_PATH') && !source.includes('data-testid="open-my-home"')) continue;
      if (source.includes('to="/knowledge"') && (source.includes('Open my home') || source.includes('Open My home') || source.includes('>My home<'))) {
        hits.push(`${file} still sends My home to /knowledge`);
      }
      if ((source.includes('Open my home') || source.includes('Open My home') || source.includes('OPEN_MY_HOME_LABEL'))
        && !source.includes('MY_HOME_PATH')
        && !source.includes('to="/house"')
        && !source.includes("navigate('/house')")
        && !source.includes('navigate(MY_HOME_PATH)')) {
        hits.push(`${file} has an Open my home control that does not use the canonical route`);
      }
    }
    expect(hits).toEqual([]);
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
    expect(app).toContain('path="/house"');
    expect(app).toContain('path="/knowledge" element={<MyHomeRedirect />}');
    expect(app).toContain('path="/home" element={<MyHomeRedirect />}');
    expect(app).toContain('path="/my-home" element={<MyHomeRedirect />}');
    expect(app).toContain('path="/packet" element={<MyHomeRedirect />}');
  });
});

describe('unified home photo and information repository', () => {
  it('collects note photos and room photos from the same household file', () => {
    const demo = freshState();
    const photos = collectHomePhotos(demo);
    expect(demo.rooms?.length).toBe(demoRooms().length);
    expect(photos.some((photo) => photo.source === 'note')).toBe(true);
    expect(photos.some((photo) => photo.source === 'room')).toBe(true);
    expect(photos.some((photo) => photo.src.includes('lockbox'))).toBe(true);
    expect(homeRepoFingerprint(demo)).toContain('rooms:entry');
    const again = collectHomePhotos(ensureHomeRepo(demo, true, null));
    expect(again.map((photo) => photo.id).sort()).toEqual(photos.map((photo) => photo.id).sort());
  });

  it('syncs rooms and emergency rows through household.records notes', () => {
    const local = emptyHomeState();
    local.rooms = [{
      id: 'kitchen',
      label: 'Kitchen',
      category: 'kitchen',
      photo: 'storage:home-1/rooms/room-kitchen.jpg',
      blurb: 'Espresso',
      hotspots: [],
      updatedAt: '2026-04-01T00:00:00.000Z',
    }];
    local.emergency = [{
      id: 'em-water',
      kind: 'water',
      title: 'Main water shutoff',
      location: 'Hall closet',
      detail: 'Blue valve',
      photo: 'storage:home-1/emergency/em-water.jpg',
      updatedAt: '2026-04-01T00:00:00.000Z',
    }];
    const packed = recordsFromState(local, [], '2026-04-01T00:00:00.000Z');
    expect(packed.records.some((row) => row.id === roomRecordId('kitchen') && row.payload.recordType === 'room')).toBe(true);
    expect(packed.records.some((row) => row.id === 'em-water' && row.payload.recordType === 'emergency')).toBe(true);
    const pulled = mergeHousehold(emptyHomeState(), packed.records);
    expect(pulled.items).toEqual([]);
    expect(pulled.rooms?.[0]?.photo).toBe('storage:home-1/rooms/room-kitchen.jpg');
    expect(pulled.emergency?.[0]?.title).toBe('Main water shutoff');
    expect(collectHomePhotos(pulled).map((photo) => photo.src).sort()).toEqual(['storage:home-1/emergency/em-water.jpg', 'storage:home-1/rooms/room-kitchen.jpg']);
  });

  it('creates a default My home room when a photo is added to an empty home', () => {
    const prepared = roomsForPhoto([], undefined, '2026-04-02T00:00:00.000Z');
    expect(prepared.rooms).toHaveLength(1);
    expect(prepared.room.label).toBe('My home');
    const named = addNamedRoom(prepared.rooms, 'Kitchen', '2026-04-02T00:00:00.000Z');
    expect(named.map((room) => room.label)).toEqual(['My home', 'Kitchen']);
  });

  it('lists a newly added custom room on the Homebook book tab', () => {
    const rooms = addNamedRoom([], 'Office Nook', '2026-12-24T00:00:00.000Z');
    const book = HOMEBOOK_ROOM_GROUPS.find((group) => group.id === 'rooms');
    const pets = HOMEBOOK_ROOM_GROUPS.find((group) => group.id === 'pets');
    expect(book && roomsInBookGroup(rooms, book).map((room) => room.label)).toEqual(['Office Nook']);
    expect(pets && roomsInBookGroup(rooms, pets)).toEqual([]);
    const source = readFileSync(new URL('../pages/houseHome.tsx', import.meta.url), 'utf8');
    expect(source).toContain('roomsInBookGroup(rooms, group)');
    expect(source).toContain('addNamedRoom(next, label)');
    expect(source).not.toContain('? false : group.roomIds.includes(room.id)');
    expect(HOMEBOOK_ROOM_GROUPS.map((group) => group.label)).toEqual(['Rooms', 'Family', 'Pets', 'Furniture/Items']);
  });

  it('keeps existing demo rooms and notes under the matching new book groups', () => {
    const rooms = demoRooms();
    const roomsGroup = HOMEBOOK_ROOM_GROUPS.find((group) => group.id === 'rooms');
    const furniture = HOMEBOOK_ROOM_GROUPS.find((group) => group.id === 'furniture');
    const pets = HOMEBOOK_ROOM_GROUPS.find((group) => group.id === 'pets');
    expect(roomsGroup && roomsInBookGroup(rooms, roomsGroup).map((room) => room.id)).toEqual(['entry', 'kitchen', 'plants', 'laundry']);
    expect(furniture && roomsInBookGroup(rooms, furniture).map((room) => room.id)).toEqual(['piano']);
    expect(pets && roomsInBookGroup(rooms, pets).map((room) => room.id)).toEqual(['pets']);
    expect(bookGroupIdForCategory('kitchen')).toBe('rooms');
    expect(bookGroupIdForCategory('piano')).toBe('furniture');
    expect(bookGroupIdForCategory('pets')).toBe('pets');
    expect(bookGroupIdForCategory('supplies')).toBe('pets');
    const couch = addNamedRoom(rooms, 'Couch', '2026-12-24T00:00:00.000Z');
    const bed = addNamedRoom(couch, 'Bed', '2026-12-24T00:00:00.000Z');
    expect(furniture && roomsInBookGroup(bed, furniture).map((room) => room.label)).toEqual(['Piano', 'Couch', 'Bed']);
  });

  it('offers add-note locations in the same Rooms, Family, Pets, Furniture/Items hierarchy', () => {
    const rooms = addNamedRoom(addNamedRoom(demoRooms(), 'Couch'), 'Bed');
    const labels = noteLocationChoices(rooms, [
      { id: 'mem-leo', kind: 'child', name: 'Leo Chen' },
      { id: 'mem-miso', kind: 'pet', name: 'Miso' },
    ]).map((choice) => choice.label);
    expect(labels).toContain('Rooms › Kitchen');
    expect(labels).toContain('Family › Leo Chen');
    expect(labels).toContain('Pets › Supplies location');
    expect(labels).toContain('Furniture/Items › Piano');
    expect(labels).toContain('Furniture/Items › Couch');
    expect(labels).toContain('Furniture/Items › Bed');
    const source = readFileSync(new URL('../pages/knowledge.tsx', import.meta.url), 'utf8');
    expect(source).toContain('noteLocationChoices(state.rooms ?? [], state.householdMembers ?? [])');
    expect(source).not.toContain('Rooms › ${row?.label');
  });
});
