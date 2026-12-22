import { describe, expect, it, vi } from 'vitest';
import {
  cacheIdForPath,
  cacheMedia,
  immediateDisplaySrc,
  isDurablePhotoSrc,
  isStorageSrc,
  rememberBlob,
  resetMediaMemory,
  resolveDisplaySrc,
  resolveHomeMedia,
  storageObjectPath,
  storageSrc,
} from './media';
import { asset } from './links';

vi.mock('./supabaseClient', () => ({
  supabase: {
    storage: {
      from: () => ({
        createSignedUrl: async () => ({ data: null, error: { message: 'offline' } }),
        upload: async () => ({ error: { message: 'offline' } }),
        remove: async () => ({ error: null }),
      }),
    },
  },
}));

describe('photo src kinds', () => {
  it('treats storage paths as durable note photos', () => {
    expect(storageSrc('home-1/notes/img-1.jpg')).toBe('storage:home-1/notes/img-1.jpg');
    expect(isStorageSrc('storage:home-1/notes/img-1.jpg')).toBe(true);
    expect(storageObjectPath('storage:home-1/notes/img-1.jpg')).toBe('home-1/notes/img-1.jpg');
    expect(cacheIdForPath('home-1/notes/img-1.jpg')).toBe('home-1_notes_img-1.jpg');
    expect(isDurablePhotoSrc('storage:home-1/notes/img-1.jpg')).toBe(true);
    expect(isDurablePhotoSrc('media:img-1')).toBe(true);
  });

  it('never hands a raw media: or storage: id to an img tag', async () => {
    expect(asset('media:img-1')).toBe('');
    expect(asset('storage:home-1/notes/img-1.jpg')).toBe('');
    expect(immediateDisplaySrc('media:img-missing')).toBe('');
    expect(immediateDisplaySrc('storage:home-1/notes/missing.jpg')).toBe('');
    expect(await resolveDisplaySrc('media:img-missing')).toBe('');
    expect(await resolveDisplaySrc('storage:home-1/notes/missing.jpg')).toBe('');
  });

  it('resolves data URLs and bundled images without a storage round trip', async () => {
    expect(immediateDisplaySrc('data:image/jpeg;base64,abc')).toBe('data:image/jpeg;base64,abc');
    expect(await resolveDisplaySrc('data:image/jpeg;base64,abc')).toBe('data:image/jpeg;base64,abc');
    expect(immediateDisplaySrc('images/lockbox.svg')).toBe(asset('images/lockbox.svg'));
    expect(await resolveDisplaySrc('images/lockbox.svg')).toBe(asset('images/lockbox.svg'));
  });
});

describe('blob URL reuse', () => {
  it('reuses the same blob: URL for concurrent resolveHomeMedia and rememberBlob calls', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 1, 2, 3, 4]);
    const blob = new Blob([bytes], { type: 'image/jpeg' });
    const path = 'home-1/rooms/room-my-home.jpg';
    const cacheId = cacheIdForPath(path);
    await cacheMedia(cacheId, blob, 'image/jpeg');
    resetMediaMemory();

    const [first, second, third] = await Promise.all([
      resolveHomeMedia(`storage:${path}`, path),
      resolveHomeMedia(`storage:${path}`, path),
      resolveDisplaySrc(`storage:${path}`),
    ]);
    expect(first).toMatch(/^blob:/);
    expect(second).toBe(first);
    expect(third).toBe(first);

    const again = rememberBlob(cacheId, blob, await blob.arrayBuffer());
    expect(again).toBe(first);
    expect(revoke).not.toHaveBeenCalled();
    revoke.mockRestore();
  });
});

