import { describe, expect, it, vi } from 'vitest';
import { NOT_A_PHOTO_COPY, fileToStoredImage, imageTypeProblem, remotePhotoLine } from './images';
import { STORAGE_FULL_COPY, tryStoreJson } from './storageWrite';

describe('stored photos', () => {
  it('refuses a file that is not a picture, including a renamed text file', async () => {
    expect(imageTypeProblem({ type: 'text/plain' })).toBe(NOT_A_PHOTO_COPY);
    expect(imageTypeProblem({ type: 'image/svg+xml' })).toBe(NOT_A_PHOTO_COPY);
    await expect(fileToStoredImage(new File(['hello'], 'notes.txt', { type: 'text/plain' }))).rejects.toThrow(NOT_A_PHOTO_COPY);
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('decode')));
    await expect(fileToStoredImage(new File(['not a png'], 'not-an-image.png', { type: 'image/png' }))).rejects.toThrow(NOT_A_PHOTO_COPY);
    vi.stubGlobal('createImageBitmap', async () => ({ width: 0, height: 0, close() {} }));
    await expect(fileToStoredImage(new File(['x'], 'empty.png', { type: 'image/png' }))).rejects.toThrow(NOT_A_PHOTO_COPY);
    vi.unstubAllGlobals();
  });

  it('counts photos that live on another device instead of rendering an empty source', () => {
    const images = Array.from({ length: 6 }, (_, index) => ({ src: index === 0 ? 'data:image/jpeg;base64,abc' : '' }));
    expect(remotePhotoLine(images)).toBe('5 photos are on another device.');
    expect(remotePhotoLine([{ src: '' }])).toBe('1 photo is on another device.');
    expect(remotePhotoLine([{ src: 'data:image/jpeg;base64,abc' }])).toBeNull();
  });
});

describe('browser storage', () => {
  it('reports a full quota without replacing the saved value', () => {
    const saved = new Map<string, string>([['home', 'kept']]);
    const storage = {
      setItem(key: string, value: string) {
        if (value.length > 5) throw new Error('quota');
        saved.set(key, value);
      },
    };
    expect(tryStoreJson(storage, 'home', { ok: true })).toBe(false);
    expect(saved.get('home')).toBe('kept');
    expect(tryStoreJson(storage, 'home', 'hi')).toBe(true);
    expect(STORAGE_FULL_COPY).toMatch(/out of room/);
    expect(STORAGE_FULL_COPY).not.toMatch(/Note saved/);
  });
});
