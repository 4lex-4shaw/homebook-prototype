import { describe, expect, it } from 'vitest';
import { mergeRemoteMessages } from './homeMessages';
import { attachPhotoToRooms, collectHomePhotos, mergeRepoRows, roomFromPayload, roomRecordPayload } from './myHome';
import { countHomePhotos } from './packet';
import { payHandoffs } from './pay';
import type { RoomGuide } from './rooms';
import type { Message } from './types';

describe('QA Batch 2: multi-photo room gallery & tombstones', () => {
  it('appends multiple photos to the same room instead of overwriting, and counts them accurately', () => {
    const base: RoomGuide[] = [
      { id: 'room-kitchen', label: 'Kitchen', category: 'kitchen', photo: '', photos: [], blurb: '', hotspots: [] },
    ];
    const afterFirst = attachPhotoToRooms(
      base,
      'room-kitchen',
      'storage:home/photo-1.jpg',
      '2026-01-01T10:00:00.000Z',
      'Espresso machine',
    );
    const afterSecond = attachPhotoToRooms(
      afterFirst,
      'room-kitchen',
      'storage:home/photo-2.jpg',
      '2026-01-01T10:05:00.000Z',
      'Under-sink valve',
    );

    const kitchen = afterSecond[0]!;
    expect(kitchen.photo).toBe('storage:home/photo-2.jpg');
    expect(kitchen.photos).toHaveLength(2);
    expect(kitchen.photos?.map((p) => p.src)).toEqual([
      'storage:home/photo-1.jpg',
      'storage:home/photo-2.jpg',
    ]);

    const gallery = collectHomePhotos({ items: [], rooms: afterSecond, emergency: [] });
    expect(gallery).toHaveLength(2);
    expect(gallery.map((g) => g.caption)).toEqual(['Espresso machine', 'Under-sink valve']);
    expect(countHomePhotos({ items: [], rooms: afterSecond, emergency: [] })).toBe(2);

    const roundTripped = roomFromPayload(roomRecordPayload(kitchen), 'room-kitchen');
    expect(roundTripped.photos).toHaveLength(2);
    expect(roundTripped.photos?.[1]?.caption).toBe('Under-sink valve');
  });

  it('honors deletion tombstones in mergeRepoRows unless remote is newer', () => {
    const remote = [
      { id: 'em-1', title: 'Old water shutoff', updatedAt: '2026-01-01T10:00:00.000Z' },
      { id: 'em-2', title: 'Re-created shutoff', updatedAt: '2026-01-01T12:00:00.000Z' },
    ];
    const deletedIds = new Map<string, number>([
      ['em-1', Date.parse('2026-01-01T11:00:00.000Z')],
      ['em-2', Date.parse('2026-01-01T11:00:00.000Z')],
    ]);

    const merged = mergeRepoRows([], remote, deletedIds);
    expect(merged.map((row) => row.id)).toEqual(['em-2']);
  });
});

describe('QA Batch 2: chat media preservation & payment handoffs', () => {
  it('preserves local rich message fields when remote sync returns plain-text rows', () => {
    const local: Message[] = [
      {
        id: 'msg-photo-1',
        threadId: 'thread-sp-1',
        from: 'customer',
        body: 'Marked-up photo',
        createdAt: '2026-01-01T10:00:00.000Z',
        pending: true,
        kind: 'photo',
        media: { mediaId: 'mark-1', mimeType: 'image/jpeg', photoSrc: 'storage:home/mark-1.jpg', markup: true },
        reactions: [{ emoji: '👍', by: 'provider', at: '2026-01-01T10:01:00.000Z' }],
        savedAsKbItemId: 'kb-1',
      },
    ];
    const remote: Message[] = [
      {
        id: 'msg-photo-1',
        threadId: 'thread-sp-1',
        from: 'customer',
        body: 'Marked-up photo',
        createdAt: '2026-01-01T10:00:00.000Z',
      },
    ];

    const merged = mergeRemoteMessages(local, remote);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.pending).toBe(false);
    expect(merged[0]?.kind).toBe('photo');
    expect(merged[0]?.media?.photoSrc).toBe('storage:home/mark-1.jpg');
    expect(merged[0]?.reactions).toHaveLength(1);
    expect(merged[0]?.savedAsKbItemId).toBe('kb-1');
  });

  it('disables Apple Cash handoff when no handle or phone is set', () => {
    const empty = payHandoffs({ venmo: '', zelle: '', appleCash: '' }, 25, 'Test');
    expect(empty.every((row) => row.href === null && row.copy === '')).toBe(true);

    const populated = payHandoffs({ venmo: '', zelle: '', appleCash: '212-555-0199' }, 25, 'Test');
    const apple = populated.find((row) => row.method === 'apple_cash');
    expect(apple?.href).toContain('wallet.apple.com');
    expect(apple?.copy).toContain('212-555-0199');
  });
});
