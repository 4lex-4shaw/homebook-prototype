import { cacheMedia, isDurablePhotoSrc, isLocalPhoto, mediaSrc, persistableSrc, resolveDisplaySrc, resolveMediaSrc } from './media';

export const NOT_A_PHOTO_COPY = 'That file is not a photo.';

/** Longest edge after downscale. Keeps note photos sharp without filling local storage. */
export const PHOTO_MAX_EDGE = 1280;

/**
 * iOS Safari refuses canvases larger than about 16.7 megapixels (and 4096px on a side).
 * Drawing a 12–48MP camera frame onto an oversized canvas yields a blank bitmap
 * that still encodes as a "valid" JPEG.
 */
export const IOS_CANVAS_MAX_AREA = 16_777_216;
export const IOS_CANVAS_MAX_EDGE = 4096;

const JPEG_QUALITY = 0.72;
const SENTINEL = { r: 255, g: 0, b: 255 };

/** The picker can label a renamed text file as an image. The type is only the first check. */
export function imageTypeProblem(file: { type: string; name?: string }): string | null {
  const type = file.type.toLowerCase();
  if (type === 'image/svg+xml') return NOT_A_PHOTO_COPY;
  if (!type) return null;
  if (type.startsWith('image/')) return null;
  const name = (file.name ?? '').toLowerCase();
  if (/\.(jpe?g|png|webp|gif|heic|heif|bmp)$/.test(name)) return null;
  return NOT_A_PHOTO_COPY;
}

export function photoOnThisDevice(src: string): boolean {
  return Boolean(src) && (isLocalPhoto(src) || isDurablePhotoSrc(src));
}

export function remotePhotoLine(images: { src: string }[]): string | null {
  const missing = images.filter((image) => !photoOnThisDevice(image.src)).length;
  if (missing === 0) return null;
  return missing === 1 ? '1 photo is still syncing.' : `${missing} photos are still syncing.`;
}

export function fitPhotoSize(width: number, height: number, maxEdge = PHOTO_MAX_EDGE): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

export function canvasExceedsIosLimit(width: number, height: number): boolean {
  return width > IOS_CANVAS_MAX_EDGE || height > IOS_CANVAS_MAX_EDGE || width * height > IOS_CANVAS_MAX_AREA;
}

/** Next intermediate size that stays inside the iOS canvas budget. */
export function stepDownSize(width: number, height: number): { width: number; height: number } {
  let w = Math.max(1, Math.round(width));
  let h = Math.max(1, Math.round(height));
  while (canvasExceedsIosLimit(w, h) && (w > 1 || h > 1)) {
    w = Math.max(1, Math.floor(w / 2));
    h = Math.max(1, Math.floor(h / 2));
  }
  return { width: w, height: h };
}

function canvasJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const finish = (blob: Blob | null) => {
      if (blob && blob.size > 0) {
        resolve(blob);
        return;
      }
      try {
        const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
        const comma = dataUrl.indexOf(',');
        if (comma < 0) {
          reject(new Error(NOT_A_PHOTO_COPY));
          return;
        }
        const binary = atob(dataUrl.slice(comma + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        resolve(new Blob([bytes], { type: 'image/jpeg' }));
      } catch {
        reject(new Error(NOT_A_PHOTO_COPY));
      }
    };
    if (typeof canvas.toBlob === 'function') canvas.toBlob(finish, 'image/jpeg', JPEG_QUALITY);
    else finish(null);
  });
}

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(NOT_A_PHOTO_COPY);
  return { canvas, ctx };
}

function fillSentinel(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.fillStyle = `rgb(${SENTINEL.r}, ${SENTINEL.g}, ${SENTINEL.b})`;
  ctx.fillRect(0, 0, width, height);
}

function canvasStillSentinel(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  const sampleW = Math.max(1, Math.min(width, 24));
  const sampleH = Math.max(1, Math.min(height, 24));
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, sampleW, sampleH).data;
  } catch {
    return false;
  }
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] !== SENTINEL.r || data[i + 1] !== SENTINEL.g || data[i + 2] !== SENTINEL.b) return false;
  }
  return data.length > 0;
}

function drawImageSafe(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  destWidth: number,
  destHeight: number,
): HTMLCanvasElement {
  let current: CanvasImageSource = source;
  let currentW = Math.max(1, sourceWidth);
  let currentH = Math.max(1, sourceHeight);

  while (canvasExceedsIosLimit(currentW, currentH)) {
    const next = stepDownSize(currentW, currentH);
    const step = makeCanvas(next.width, next.height);
    fillSentinel(step.ctx, next.width, next.height);
    step.ctx.drawImage(current, 0, 0, next.width, next.height);
    if (canvasStillSentinel(step.ctx, next.width, next.height)) throw new Error(NOT_A_PHOTO_COPY);
    current = step.canvas;
    currentW = next.width;
    currentH = next.height;
  }

  const dest = makeCanvas(destWidth, destHeight);
  fillSentinel(dest.ctx, destWidth, destHeight);
  dest.ctx.drawImage(current, 0, 0, destWidth, destHeight);
  if (canvasStillSentinel(dest.ctx, destWidth, destHeight)) throw new Error(NOT_A_PHOTO_COPY);
  return dest.canvas;
}

async function bitmapFromFile(file: Blob, target?: { width: number; height: number }): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== 'function') return null;
  const options: ImageBitmapOptions = { imageOrientation: 'from-image' };
  try {
    if (target) {
      return await createImageBitmap(file, {
        ...options,
        resizeWidth: target.width,
        resizeHeight: target.height,
        resizeQuality: 'high',
      });
    }
    return await createImageBitmap(file, options);
  } catch {
    try {
      return target ? await createImageBitmap(file, options) : await createImageBitmap(file);
    } catch {
      try {
        return await createImageBitmap(file);
      } catch {
        return null;
      }
    }
  }
}

async function imageFromFile(file: Blob): Promise<{ image: HTMLImageElement; revoke: () => void }> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  try {
    if (typeof image.decode === 'function') await image.decode();
    else {
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error(NOT_A_PHOTO_COPY));
      });
    }
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(NOT_A_PHOTO_COPY);
  }
  if (image.naturalWidth < 1 || image.naturalHeight < 1) {
    URL.revokeObjectURL(url);
    throw new Error(NOT_A_PHOTO_COPY);
  }
  return { image, revoke: () => URL.revokeObjectURL(url) };
}

async function rasterizePhoto(file: Blob): Promise<Blob> {
  const probe = await bitmapFromFile(file);
  let sourceWidth = probe?.width ?? 0;
  let sourceHeight = probe?.height ?? 0;
  probe?.close();

  let revoke: (() => void) | undefined;
  try {
    if (sourceWidth < 1 || sourceHeight < 1) {
      const loaded = await imageFromFile(file);
      sourceWidth = loaded.image.naturalWidth;
      sourceHeight = loaded.image.naturalHeight;
      revoke = loaded.revoke;
      const fitted = fitPhotoSize(sourceWidth, sourceHeight);
      const canvas = drawImageSafe(loaded.image, sourceWidth, sourceHeight, fitted.width, fitted.height);
      return canvasJpeg(canvas);
    }

    const fitted = fitPhotoSize(sourceWidth, sourceHeight);
    const resized = await bitmapFromFile(file, fitted);
    if (resized && resized.width > 0 && resized.height > 0 && !canvasExceedsIosLimit(resized.width, resized.height)) {
      try {
        const canvas = drawImageSafe(resized, resized.width, resized.height, fitted.width, fitted.height);
        resized.close();
        return canvasJpeg(canvas);
      } catch {
        resized.close();
      }
    } else {
      resized?.close();
    }

    const full = await bitmapFromFile(file);
    if (full && full.width > 0 && full.height > 0) {
      try {
        const canvas = drawImageSafe(full, full.width, full.height, fitted.width, fitted.height);
        full.close();
        return canvasJpeg(canvas);
      } catch {
        full.close();
      }
    } else {
      full?.close();
    }

    const loaded = await imageFromFile(file);
    revoke = loaded.revoke;
    const canvas = drawImageSafe(loaded.image, loaded.image.naturalWidth, loaded.image.naturalHeight, fitted.width, fitted.height);
    return canvasJpeg(canvas);
  } finally {
    revoke?.();
  }
}

/** Decode, downscale within iOS canvas limits, and return a JPEG blob. */
export async function fileToJpegBlob(file: Blob): Promise<Blob> {
  const typeProblem = imageTypeProblem({ type: file.type, name: file instanceof File ? file.name : undefined });
  if (typeProblem) throw new Error(typeProblem);
  if (file.type === 'image/gif' && file.size < 80_000) return file;
  try {
    const blob = await rasterizePhoto(file);
    if (!blob.size) throw new Error(NOT_A_PHOTO_COPY);
    return blob;
  } catch (error) {
    if (error instanceof Error && error.message === NOT_A_PHOTO_COPY) throw error;
    throw new Error(NOT_A_PHOTO_COPY);
  }
}

/**
 * Resize the photo, cache it in IndexedDB, and return a media: id.
 * The JPEG never lands in localStorage.
 */
export async function fileToStoredImage(file: File, imageId = `img-${Date.now()}`): Promise<string> {
  const blob = await fileToJpegBlob(file);
  await cacheMedia(imageId, blob, blob.type || 'image/jpeg');
  return mediaSrc(imageId);
}

export function previewObjectUrl(file: File): string {
  return URL.createObjectURL(file);
}

export { persistableSrc, resolveMediaSrc, resolveDisplaySrc };
