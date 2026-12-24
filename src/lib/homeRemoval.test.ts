import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { collectTombstones, mergeHousehold, recordsFromState } from './household';
import { canRemoveHomeEntries, roomRemovalSummary, roomWithoutPhoto } from './homeRemoval';
import { ensureHomeRepo, roomRecordId } from './myHome';
import { ensureV3State } from './v3State';
import type { RoomGuide } from './rooms';

const kitchen: RoomGuide = {
  id: 'office-nook',
  label: 'Office Nook',
  category: 'general',
  photo: 'storage:home/rooms/office.jpg',
  photos: [
    { id: 'room-photo-office-nook', src: 'storage:home/rooms/office.jpg', caption: 'Desk' },
    { id: 'room-photo-office-nook-2', src: 'storage:home/rooms/shelf.jpg', caption: 'Shelf' },
  ],
  blurb: 'New room',
  hotspots: [{ id: 'pin-1', n: 1, x: 40, y: 40, label: 'Lamp', note: 'Leave it on.' }],
  updatedAt: '2026-12-24T10:00:00.000Z',
};

describe('home entry removal', () => {
  it('lets owners and co-owners remove entries and hides that from providers', () => {
    expect(canRemoveHomeEntries('customer')).toBe(true);
    expect(canRemoveHomeEntries('provider')).toBe(false);
  });

  it('describes nested room photos and pins in the confirmation copy', () => {
    expect(roomRemovalSummary(kitchen)).toContain('2 photos');
    expect(roomRemovalSummary(kitchen)).toContain('1 pin');
    expect(roomRemovalSummary(kitchen)).toContain('Notes filed under this category stay');
  });

  it('drops a room photo and keeps the remaining cover image', () => {
    const next = roomWithoutPhoto(kitchen, 'room-photo-office-nook-2', '2026-12-24T11:00:00.000Z');
    expect(next.photos).toHaveLength(1);
    expect(next.photo).toBe('storage:home/rooms/office.jpg');
  });

  it('keeps an emptied room list after reload instead of reseeding demo rooms', () => {
    const emptied = ensureHomeRepo({ ...emptyHomeState(), rooms: [], emergency: [], voiceNotes: [] }, true, null);
    expect(emptied.rooms).toEqual([]);
    expect(emptied.emergency).toEqual([]);
    expect(emptied.voiceNotes).toEqual([]);
  });

  it('keeps emptied household members and 1-time notes instead of reseeding the demo', () => {
    const emptied = ensureV3State({ ...emptyHomeState(), householdMembers: [], oneTimeNotes: [] }, true);
    expect(emptied.householdMembers).toEqual([]);
    expect(emptied.oneTimeNotes).toEqual([]);
  });

  it('records room and member deletes as backup tombstones and honors them on merge', () => {
    const prev = emptyHomeState();
    prev.rooms = [kitchen];
    prev.householdMembers = [{ id: 'mem-pepper', kind: 'pet', name: 'Pepper', detail: 'Cat', updatedAt: '2026-12-24T10:00:00.000Z' }];
    prev.oneTimeNotes = [{
      id: 'otn-keys',
      visitId: 'visit-1',
      body: 'Keys with the doorman',
      expiresAt: '2026-12-24T18:00:00.000Z',
      requireReceipt: false,
      createdAt: '2026-12-24T10:00:00.000Z',
      updatedAt: '2026-12-24T10:00:00.000Z',
    }];
    const next = { ...prev, rooms: [], householdMembers: [], oneTimeNotes: [] };
    const tombs = collectTombstones(prev, next, '2026-12-24T12:00:00.000Z');
    expect(tombs).toEqual(expect.arrayContaining([
      { kind: 'note', id: roomRecordId('office-nook'), updatedAt: '2026-12-24T12:00:00.000Z' },
      { kind: 'note', id: 'mem-pepper', updatedAt: '2026-12-24T12:00:00.000Z' },
      { kind: 'note', id: 'otn-keys', updatedAt: '2026-12-24T12:00:00.000Z' },
    ]));

    const remote = recordsFromState(prev, [], '2026-12-24T10:00:00.000Z').records;
    const merged = mergeHousehold(next, remote, tombs);
    expect(merged.rooms).toEqual([]);
    expect(merged.householdMembers).toEqual([]);
    expect(merged.oneTimeNotes).toEqual([]);
  });
});
