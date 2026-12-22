import { describe, expect, it, vi } from 'vitest';
import {
  IOS_CANVAS_MAX_AREA,
  NOT_A_PHOTO_COPY,
  PHOTO_MAX_EDGE,
  canvasExceedsIosLimit,
  fileToStoredImage,
  fitPhotoSize,
  imageTypeProblem,
  photoOnThisDevice,
  remotePhotoLine,
  stepDownSize,
} from './images';
import { STORAGE_FULL_COPY, tryStoreJson } from './storageWrite';

describe('stored photos', () => {
  it('refuses a file that is not a picture, including a renamed text file', async () => {
    expect(imageTypeProblem({ type: 'text/plain' })).toBe(NOT_A_PHOTO_COPY);
    expect(imageTypeProblem({ type: 'image/svg+xml' })).toBe(NOT_A_PHOTO_COPY);
    await expect(fileToStoredImage(new File(['hello'], 'notes.txt', { type: 'text/plain' }))).rejects.toThrow(NOT_A_PHOTO_COPY);
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('decode')));
    await expect(fileToStoredImage(new File(['not a png'], 'not-an-image.png', { type: 'image/png' }))).rejects.toThrow(NOT_A_PHOTO_COPY);
    vi.unstubAllGlobals();
  });

  it('accepts iPhone camera types, including HEIC and an empty MIME type', () => {
    expect(imageTypeProblem({ type: 'image/jpeg' })).toBeNull();
    expect(imageTypeProblem({ type: 'image/heic' })).toBeNull();
    expect(imageTypeProblem({ type: 'image/heif' })).toBeNull();
    expect(imageTypeProblem({ type: '', name: 'IMG_1234.HEIC' })).toBeNull();
    expect(imageTypeProblem({ type: '' })).toBeNull();
  });

  it('counts photos that live on another device instead of rendering an empty source', () => {
    const images = Array.from({ length: 6 }, (_, index) => ({ src: index === 0 ? 'data:image/jpeg;base64,abc' : '' }));
    expect(remotePhotoLine(images)).toBe('5 photos are still syncing.');
    expect(remotePhotoLine([{ src: '' }])).toBe('1 photo is still syncing.');
    expect(remotePhotoLine([{ src: 'media:img-1' }])).toBeNull();
    expect(remotePhotoLine([{ src: 'storage:home-1/notes/img-1.jpg' }])).toBeNull();
    expect(photoOnThisDevice('storage:home-1/notes/img-1.jpg')).toBe(true);
  });
});

describe('iOS-safe downscaling', () => {
  it('fits a 12MP iPhone frame under the note max edge', () => {
    expect(fitPhotoSize(4032, 3024)).toEqual({ width: PHOTO_MAX_EDGE, height: 960 });
    expect(fitPhotoSize(3024, 4032)).toEqual({ width: 960, height: PHOTO_MAX_EDGE });
  });

  it('flags a 48MP camera frame as too large for an iOS canvas', () => {
    expect(canvasExceedsIosLimit(8064, 6048)).toBe(true);
    expect(8064 * 6048).toBeGreaterThan(IOS_CANVAS_MAX_AREA);
    expect(canvasExceedsIosLimit(1280, 960)).toBe(false);
  });

  it('steps a 48MP frame down until it fits the iOS canvas budget', () => {
    const stepped = stepDownSize(8064, 6048);
    expect(canvasExceedsIosLimit(stepped.width, stepped.height)).toBe(false);
    expect(stepped.width).toBeLessThan(8064);
    expect(stepped.height).toBeLessThan(6048);
    const fitted = fitPhotoSize(stepped.width, stepped.height);
    expect(Math.max(fitted.width, fitted.height)).toBe(PHOTO_MAX_EDGE);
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
