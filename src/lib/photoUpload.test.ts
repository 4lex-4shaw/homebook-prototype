import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyHomeState } from '../data/load';
import { recordsFromState } from './household';
import type { KbItem } from './types';

const upload = vi.fn();
const createSignedUrl = vi.fn();
const remove = vi.fn();
const readMeta = vi.fn();
const rpc = vi.fn();
const cache = new Map<string, Blob>();

vi.mock('./householdCache', () => ({
  readMeta: () => readMeta(),
  readMode: () => 'demo',
}));

vi.mock('./supabaseClient', () => ({
  supabase: {
    storage: {
      from: () => ({
        upload: (...args: unknown[]) => upload(...args),
        createSignedUrl: (...args: unknown[]) => createSignedUrl(...args),
        remove: (...args: unknown[]) => remove(...args),
      }),
    },
    rpc: (...args: unknown[]) => rpc(...args),
  },
}));

vi.mock('./images', () => ({
  fileToStoredImage: async (_file: File, imageId: string) => {
    cache.set(imageId, new Blob(['jpeg-bytes'], { type: 'image/jpeg' }));
    return `media:${imageId}`;
  },
  fileToJpegBlob: async (blob: Blob) => blob,
}));

vi.mock('./media', async () => {
  const actual = await vi.importActual<typeof import('./media')>('./media');
  return {
    ...actual,
    loadCachedMedia: async (id: string) => cache.get(id) ?? null,
    cacheMedia: async (id: string, blob: Blob) => {
      cache.set(id, blob);
    },
  };
});

vi.mock('./audioStore', () => ({
  loadClip: async (id: string) => {
    const blob = cache.get(id);
    return blob ? { blob, mimeType: blob.type || 'audio/webm' } : null;
  },
}));

describe('home photo upload and sync', () => {
  beforeEach(() => {
    cache.clear();
    upload.mockReset();
    createSignedUrl.mockReset();
    remove.mockReset();
    readMeta.mockReset();
    rpc.mockReset();
    readMeta.mockReturnValue({ homeId: 'ca2845ea-1d75-475d-984a-f5d1ef8cc5bc' });
    upload.mockResolvedValue({ error: null });
    remove.mockResolvedValue({ error: null });
    rpc.mockResolvedValue({ data: null, error: null });
  });

  it('uploads a note JPEG to homebook-media and returns a storage path', async () => {
    const { storeAndUploadPhoto } = await import('./photoUpload');
    const src = await storeAndUploadPhoto(new File(['x'], 'lock.jpg', { type: 'image/jpeg' }), 'img-1');
    expect(upload).toHaveBeenCalledWith(
      'ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/notes/img-1.jpg',
      expect.any(Blob),
      expect.objectContaining({ contentType: 'image/jpeg', upsert: true }),
    );
    expect(src).toBe('storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/notes/img-1.jpg');

    const local = emptyHomeState();
    const note: KbItem = {
      id: 'kb-lock',
      title: 'Lockbox',
      body: 'Black box.',
      category: 'apartment_access',
      audienceMode: 'auto',
      audience: ['all'],
      images: [{ id: 'img-1', src, caption: 'Lockbox' }],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    local.items = [note];
    const packed = recordsFromState(local, [], '2026-01-01T00:00:00.000Z');
    expect(packed.records[0]?.payload.images).toEqual([
      { id: 'img-1', src: 'storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/notes/img-1.jpg', caption: 'Lockbox' },
    ]);
  });

  it('does not pretend a photo is saved when the storage upload fails', async () => {
    upload.mockResolvedValue({ error: { message: 'new row violates row-level security policy' } });
    const { storeAndUploadPhoto } = await import('./photoUpload');
    await expect(storeAndUploadPhoto(new File(['x'], 'lock.jpg', { type: 'image/jpeg' }), 'img-fail')).rejects.toThrow(
      /row-level security|Could not save that photo/,
    );
  });

  it('backfills a device-only media photo onto the home backup', async () => {
    cache.set('img-old', new Blob(['jpeg-bytes'], { type: 'image/jpeg' }));
    const { publishHomePhotos } = await import('./photoUpload');
    const local = emptyHomeState();
    local.items = [{
      id: 'kb-lock',
      title: 'Lockbox',
      body: 'Black box.',
      category: 'apartment_access',
      audienceMode: 'auto',
      audience: ['all'],
      images: [{ id: 'img-old', src: 'media:img-old', caption: 'Lockbox' }],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }];
    const published = await publishHomePhotos(local, '2026-01-03T00:00:00.000Z');
    expect(published.failed).toBe(false);
    expect(published.state.items[0]?.images[0]?.src).toBe('storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/notes/img-old.jpg');
    expect(published.state.items[0]?.updatedAt).toBe('2026-01-03T00:00:00.000Z');
  });

  it('adds a photo on My home from emptyHomeState rooms and writes the household record', async () => {
    const { saveHomePhoto } = await import('./photoUpload');
    const local = emptyHomeState();
    expect(local.rooms).toEqual([]);
    const saved = await saveHomePhoto({
      rooms: local.rooms ?? [],
      file: new File(['jpeg-bytes'], 'IMG_1001.jpg', { type: 'image/jpeg' }),
      now: '2026-04-02T00:00:00.000Z',
    });
    expect(saved.rooms).toHaveLength(1);
    expect(saved.rooms[0]?.id).toBe('my-home');
    expect(saved.rooms[0]?.label).toBe('My home');
    expect(saved.src.startsWith('storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/rooms/')).toBe(true);
    expect(saved.rooms[0]?.photo).toBe(saved.src);
    expect(upload).toHaveBeenCalled();
    local.rooms = saved.rooms;
    const packed = recordsFromState(local, [], '2026-04-02T00:00:00.000Z');
    const roomRecord = packed.records.find((row) => row.payload.recordType === 'room');
    expect(roomRecord?.payload.photo).toBe(saved.src);
    expect(roomRecord?.payload.images).toEqual([
      { id: 'room-photo-my-home', src: saved.src, caption: 'My home' },
    ]);
  });

  it('does not write a household photo until saveHomePhoto is called', async () => {
    const { saveHomePhoto } = await import('./photoUpload');
    const local = emptyHomeState();
    expect(local.rooms).toEqual([]);
    expect(upload).not.toHaveBeenCalled();
    const saved = await saveHomePhoto({
      rooms: local.rooms ?? [],
      file: new File(['jpeg-bytes'], 'IMG_1001.jpg', { type: 'image/jpeg' }),
      caption: 'Hall closet',
      now: '2026-04-02T00:00:00.000Z',
    });
    expect(upload).toHaveBeenCalled();
    expect(saved.rooms[0]?.photoCaption).toBe('Hall closet');
    local.rooms = saved.rooms;
    const packed = recordsFromState(local, [], '2026-04-02T00:00:00.000Z');
    const roomRecord = packed.records.find((row) => row.payload.recordType === 'room');
    expect(roomRecord?.payload.photo).toBe(saved.src);
    expect(roomRecord?.payload.images).toEqual([
      { id: 'room-photo-my-home', src: saved.src, caption: 'Hall closet' },
    ]);
  });

  it('uploads a voice note that was stored only in the clip database', async () => {
    cache.set('aud-1', new Blob(['voice-bytes'], { type: 'audio/wav' }));
    const { publishHomePhotos } = await import('./photoUpload');
    const local = emptyHomeState();
    local.voiceNotes = [{
      id: 'voice-1',
      kind: 'voice',
      spId: 'sp-pat',
      createdAt: '2026-12-22T12:00:00.000Z',
      transcript: 'The sink drips.',
      audioId: 'aud-1',
      mimeType: 'audio/wav',
      source: 'upload',
    }];
    const published = await publishHomePhotos(local, '2026-12-22T12:01:00.000Z');
    expect(published.failed).toBe(false);
    expect(published.state.voiceNotes?.[0]?.audioId).toBe('storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/voice/aud-1');
    expect(upload).toHaveBeenCalled();
  });

  it('uploads a chat voice memo and records the storage path', async () => {
    cache.set('voice-1', new Blob(['memo-bytes'], { type: 'audio/webm' }));
    const { publishHomePhotos } = await import('./photoUpload');
    const local = emptyHomeState();
    local.messages = [{
      id: 'msg-voice',
      threadId: 'thread-pat',
      from: 'customer',
      body: 'Voice memo',
      createdAt: '2026-12-22T12:00:00.000Z',
      kind: 'voice',
      media: { mediaId: 'voice-1', mimeType: 'audio/webm', transcript: 'Voice memo' },
    }];
    const published = await publishHomePhotos(local, '2026-12-22T12:01:00.000Z');
    expect(published.state.messages[0]?.media?.mediaPath).toBe('ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/messages/voice-1');
  });

  it('surfaces a refused chat media update', async () => {
    const { publishHomePhotos } = await import('./photoUpload');
    rpc.mockResolvedValue({ data: null, error: { message: 'provider does not have access' } });
    const local = emptyHomeState();
    local.messages = [{
      id: 'msg-photo',
      threadId: 'thread-pat',
      from: 'customer',
      body: 'Photo',
      createdAt: '2026-12-22T12:00:00.000Z',
      kind: 'photo',
      media: { mediaId: 'img-chat', photoSrc: 'media:img-chat', mimeType: 'image/jpeg' },
    }];
    cache.set('img-chat', new Blob(['jpeg-bytes'], { type: 'image/jpeg' }));
    const published = await publishHomePhotos(local, '2026-12-22T12:03:00.000Z');
    expect(rpc).toHaveBeenCalledWith('update_home_message_media', expect.objectContaining({ p_message_id: 'msg-photo' }));
    expect(published.failed).toBe(true);
  });

  it('does not rewrite chat media that already has a storage path', async () => {
    const { publishHomePhotos } = await import('./photoUpload');
    const local = emptyHomeState();
    local.messages = [{
      id: 'msg-voice',
      threadId: 'thread-pat',
      from: 'customer',
      body: 'Voice memo',
      createdAt: '2026-12-22T12:00:00.000Z',
      kind: 'voice',
      media: {
        mediaId: 'voice-1',
        mimeType: 'audio/webm',
        mediaPath: 'ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/messages/voice-1',
      },
    }];
    await publishHomePhotos(local, '2026-12-22T12:02:00.000Z');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('uploads a household member photo that is still only on this phone', async () => {
    cache.set('member-mem-pepper', new Blob(['jpeg-bytes'], { type: 'image/jpeg' }));
    const { publishHomePhotos } = await import('./photoUpload');
    const local = emptyHomeState();
    local.householdMembers = [{
      id: 'mem-pepper',
      kind: 'pet',
      name: 'Pepper',
      detail: 'Beagle',
      photo: 'media:member-mem-pepper',
      updatedAt: '2026-12-24T12:00:00.000Z',
    }];
    const published = await publishHomePhotos(local, '2026-12-24T12:01:00.000Z');
    expect(published.failed).toBe(false);
    expect(published.state.householdMembers?.[0]?.photo).toBe('storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/members/member-mem-pepper.jpg');
  });

  it('uploads a room clip that still has a device-only media id', async () => {
    cache.set('clip-kitchen', new Blob(['clip-bytes'], { type: 'video/mp4' }));
    const { publishHomePhotos } = await import('./photoUpload');
    const local = emptyHomeState();
    local.rooms = [{
      id: 'kitchen',
      label: 'Kitchen',
      category: 'kitchen',
      photo: '',
      blurb: '',
      hotspots: [],
      clip: { id: 'clip-kitchen', mediaId: 'media:clip-kitchen', durationSec: 8, caption: 'Sink' },
      updatedAt: '2026-12-22T11:00:00.000Z',
    }];
    const published = await publishHomePhotos(local, '2026-12-22T12:01:00.000Z');
    expect(published.state.rooms?.[0]?.clip?.mediaId).toBe('storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/clips/clip-kitchen');
  });

  it('lets a co-owner or helper resolve a storage photo through a signed URL', async () => {
    createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://example.test/signed-photo' }, error: null });
    const blob = new Blob(['jpeg-bytes'], { type: 'image/jpeg' });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => blob })));
    vi.stubGlobal('URL', {
      createObjectURL: () => 'blob:resolved-photo',
      revokeObjectURL: () => undefined,
    });
    const { resolveDisplaySrc } = await import('./media');
    await expect(resolveDisplaySrc('storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/notes/img-1.jpg')).resolves.toBe('blob:resolved-photo');
    expect(createSignedUrl).toHaveBeenCalledWith('ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/notes/img-1.jpg', 3600);
    vi.unstubAllGlobals();
  });
});
