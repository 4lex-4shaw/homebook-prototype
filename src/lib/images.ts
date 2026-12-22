import { cacheMedia, isLocalPhoto, loadCachedMedia, mediaSrc, persistableSrc, resolveMediaSrc, uploadHomeMedia } from './media';
import { readMeta } from './householdCache';

export const NOT_A_PHOTO_COPY = 'That file is not a photo.';

/** The picker can label a renamed text file as an image. The type is only the first check. */
export function imageTypeProblem(file: { type: string }): string | null {
  const type = file.type.toLowerCase();
  if (!type.startsWith('image/') || type === 'image/svg+xml') return NOT_A_PHOTO_COPY;
  return null;
}

export function photoOnThisDevice(src: string): boolean {
  return Boolean(src) && (isLocalPhoto(src) || src.startsWith('images/') || src.startsWith('/images/') || src.startsWith('http'));
}

export function remotePhotoLine(images: { src: string }[]): string | null {
  const missing = images.filter((image) => !photoOnThisDevice(image.src)).length;
  if (missing === 0) return null;
  return missing === 1 ? '1 photo is still syncing.' : `${missing} photos are still syncing.`;
}

function canvasJpeg(bitmap: ImageBitmap): Promise<Blob> {
  const max = 1280;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error(NOT_A_PHOTO_COPY));
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error(NOT_A_PHOTO_COPY));
      else resolve(blob);
    }, 'image/jpeg', 0.72);
  });
}

/**
 * Resize the photo, cache it in IndexedDB, and return a media: id.
 * The JPEG never lands in localStorage.
 */
export async function fileToStoredImage(file: File, imageId = `img-${Date.now()}`): Promise<string> {
  const typeProblem = imageTypeProblem(file);
  if (typeProblem) throw new Error(typeProblem);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(NOT_A_PHOTO_COPY);
  }
  if (bitmap.width < 1 || bitmap.height < 1) {
    bitmap.close();
    throw new Error(NOT_A_PHOTO_COPY);
  }
  try {
    const blob = file.type === 'image/gif' && file.size < 80_000 ? file : await canvasJpeg(bitmap);
    bitmap.close();
    await cacheMedia(imageId, blob, blob.type || 'image/jpeg');
    await publishHomePhoto(imageId, blob);
    return mediaSrc(imageId);
  } catch (error) {
    bitmap.close();
    if (error instanceof Error && error.message === NOT_A_PHOTO_COPY) throw error;
    throw new Error(NOT_A_PHOTO_COPY);
  }
}

export function previewObjectUrl(file: File): string {
  return URL.createObjectURL(file);
}

/** Upload a cached photo to homebook-media when a real home is open. Demo stays on this device. */
export async function publishHomePhoto(imageId: string, blob?: Blob | null): Promise<string | null> {
  const homeId = readMeta()?.homeId;
  if (!homeId) return null;
  const file = blob ?? await loadCachedMedia(imageId);
  if (!file) return null;
  return uploadHomeMedia({
    homeId,
    path: `${imageId}.jpg`,
    blob: file,
    contentType: file.type || 'image/jpeg',
  });
}

export { persistableSrc, resolveMediaSrc };
