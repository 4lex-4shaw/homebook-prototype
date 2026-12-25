import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyHomeState } from '../data/load';
import { applyProviderView, mergeHousehold, recordsFromState } from './household';
import { collectHomePhotos } from './myHome';
import type { Provider } from './types';

const homePush = vi.fn();
const memberPush = vi.fn();
const readMeta = vi.fn();
const readMode = vi.fn();

vi.mock('./householdCache', () => ({
  readMeta: () => readMeta(),
  readMode: () => readMode(),
  usesMemberSync: (meta: { homeId?: string | null; role?: string; isOwner?: boolean; coOwner?: boolean } | null) =>
    Boolean(meta?.homeId && meta.role !== 'provider' && (meta.role === 'co_owner' || meta.coOwner || meta.isOwner === false)),
}));

vi.mock('./householdRemote', () => ({
  homePush: (...args: unknown[]) => homePush(...args),
  memberPush: (...args: unknown[]) => memberPush(...args),
}));

const helper: Provider = {
  id: 'sp-maria',
  name: 'Maria Alvarez',
  kind: 'cleaner',
  service: 'Cleaning',
  bio: '',
  rate: 0,
  durationMin: 60,
  venmo: '',
  zelle: '',
  phone: '',
  active: true,
  bookable: true,
  color: '#0f3d4c',
  slotTemplates: [],
};

describe('shared home photo persistence', () => {
  beforeEach(() => {
    homePush.mockReset();
    memberPush.mockReset();
    readMeta.mockReset();
    readMode.mockReset();
    homePush.mockResolvedValue(undefined);
    memberPush.mockResolvedValue(undefined);
    readMode.mockReturnValue('home');
    readMeta.mockReturnValue({
      key: 'recovery-key-for-photo-sync-test',
      homeId: 'ca2845ea-1d75-475d-984a-f5d1ef8cc5bc',
      name: 'Photo home',
      address: '1 Photo St',
      phone: '',
      profileUpdatedAt: '2026-04-02T00:00:00.000Z',
      tombstones: [],
      role: 'customer',
    });
  });

  it('refuses a local-only media id on a live shared home', async () => {
    const { requireCloudPhotoSrc, PHOTO_SHARE_SYNC_FAILED } = await import('./sharedPhoto');
    expect(() => requireCloudPhotoSrc('media:img-local')).toThrow(PHOTO_SHARE_SYNC_FAILED);
    expect(requireCloudPhotoSrc('storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/rooms/room.jpg')).toMatch(/^storage:/);
  });

  it('pushes a storage photo record through home_push', async () => {
    const { pushSharedHomeNow } = await import('./sharedPhoto');
    const local = emptyHomeState();
    local.rooms = [{
      id: 'my-home',
      label: 'My home',
      category: 'general',
      photo: 'storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/rooms/room-my-home.jpg',
      blurb: '',
      hotspots: [],
      updatedAt: '2026-04-02T00:00:00.000Z',
    }];
    local.items = [{
      id: 'kb-lock',
      title: 'Lockbox',
      body: 'Black box.',
      category: 'general',
      audienceMode: 'override',
      audience: ['all'],
      providerIds: ['all'],
      images: [{ id: 'img-1', src: 'storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/notes/img-1.jpg', caption: 'Lockbox' }],
      createdAt: '2026-04-02T00:00:00.000Z',
      updatedAt: '2026-04-02T00:00:00.000Z',
    }];
    await pushSharedHomeNow(local);
    expect(homePush).toHaveBeenCalled();
    const pushed = homePush.mock.calls[0]?.[1] as Array<{ payload: { photo?: string; images?: Array<{ src: string }> } }>;
    const room = pushed.find((row) => row.payload.photo);
    const note = pushed.find((row) => row.payload.images?.[0]?.src.includes('/notes/'));
    expect(room?.payload.photo).toBe('storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/rooms/room-my-home.jpg');
    expect(note?.payload.images?.[0]?.src).toBe('storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/notes/img-1.jpg');
    expect(JSON.stringify(pushed)).not.toContain('media:');
    const profile = homePush.mock.calls[0]?.[2] as { phone?: string };
    expect(profile.phone).toBeUndefined();
    expect(JSON.stringify(profile)).not.toContain('"phone":""');
  });

  it('lets a co-owner photo push omit a blank phone', async () => {
    readMeta.mockReturnValue({
      homeId: 'ca2845ea-1d75-475d-984a-f5d1ef8cc5bc',
      name: 'Photo home',
      address: '1 Photo St',
      phone: '',
      profileUpdatedAt: '2026-04-02T00:00:00.000Z',
      tombstones: [],
      role: 'co_owner',
      isOwner: false,
    });
    const { pushSharedHomeNow } = await import('./sharedPhoto');
    const local = emptyHomeState();
    local.rooms = [{
      id: 'my-home',
      label: 'My home',
      category: 'general',
      photo: 'storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/rooms/room-my-home.jpg',
      blurb: '',
      hotspots: [],
      updatedAt: '2026-04-02T00:00:00.000Z',
    }];
    await pushSharedHomeNow(local);
    expect(memberPush).toHaveBeenCalled();
    expect(homePush).not.toHaveBeenCalled();
    const profile = memberPush.mock.calls[0]?.[2] as { phone?: string };
    expect(profile.phone).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(profile, 'phone')).toBe(false);
    expect(JSON.stringify(profile)).not.toContain('"phone"');
  });

  it('lets a co-owner photo push send a trimmed saved phone', async () => {
    readMeta.mockReturnValue({
      homeId: 'ca2845ea-1d75-475d-984a-f5d1ef8cc5bc',
      name: 'Photo home',
      address: '1 Photo St',
      phone: '  917-555-0100 ',
      profileUpdatedAt: '2026-04-02T00:00:00.000Z',
      tombstones: [],
      role: 'co_owner',
      isOwner: false,
    });
    const { pushSharedHomeNow } = await import('./sharedPhoto');
    await pushSharedHomeNow(emptyHomeState());
    const profile = memberPush.mock.calls[0]?.[2] as { phone?: string };
    expect(profile.phone).toBe('917-555-0100');
  });

  it('lets a co-owner and a helper keep storage photos from the pulled household file', async () => {
    const local = emptyHomeState();
    local.providers = [helper];
    local.rooms = [{
      id: 'kitchen',
      label: 'Kitchen',
      category: 'kitchen',
      photo: 'storage:home-1/rooms/room-kitchen.jpg',
      blurb: 'Espresso',
      hotspots: [],
      updatedAt: '2026-04-02T00:00:00.000Z',
    }];
    local.items = [{
      id: 'kb-lock',
      title: 'Lockbox',
      body: 'Black box.',
      category: 'general',
      audienceMode: 'override',
      audience: ['all'],
      providerIds: ['all'],
      images: [{ id: 'img-1', src: 'storage:home-1/notes/img-1.jpg', caption: 'Lockbox' }],
      createdAt: '2026-04-02T00:00:00.000Z',
      updatedAt: '2026-04-02T00:00:00.000Z',
    }];
    const packed = recordsFromState(local, [], '2026-04-02T00:00:00.000Z');
    const coOwner = mergeHousehold(emptyHomeState(), packed.records);
    const helperView = applyProviderView({ ...emptyHomeState(), persona: 'provider', activeSpId: helper.id }, packed.records, helper);
    expect(collectHomePhotos(coOwner).map((photo) => photo.src).sort()).toEqual([
      'storage:home-1/notes/img-1.jpg',
      'storage:home-1/rooms/room-kitchen.jpg',
    ]);
    expect(collectHomePhotos(helperView).map((photo) => photo.src).sort()).toEqual([
      'storage:home-1/notes/img-1.jpg',
      'storage:home-1/rooms/room-kitchen.jpg',
    ]);
    expect(helperView.rooms?.[0]?.photo.startsWith('storage:')).toBe(true);
    expect(helperView.items[0]?.images[0]?.src.startsWith('storage:')).toBe(true);
  });
});
