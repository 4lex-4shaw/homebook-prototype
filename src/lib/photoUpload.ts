import { readMeta } from './householdCache';
import { fileToJpegBlob, fileToStoredImage } from './images';
import { cacheIdForPath, cacheMedia, loadCachedMedia, mediaSrc, storageSrc, uploadHomeMedia } from './media';

/** Cache a camera/library file, then upload the JPEG when this home has a backup id. */
export async function storeAndUploadPhoto(file: File, imageId: string): Promise<string> {
  const media = await fileToStoredImage(file, imageId);
  const uploaded = await uploadCachedPhoto(imageId);
  return uploaded ?? media;
}

export async function jpegFileFromBlob(blob: Blob, name = 'photo.jpg'): Promise<File> {
  const jpeg = await fileToJpegBlob(blob);
  return new File([jpeg], name, { type: jpeg.type || 'image/jpeg' });
}

export async function uploadCachedPhoto(imageId: string): Promise<string | null> {
  const homeId = readMeta()?.homeId;
  if (!homeId) return null;
  const blob = await loadCachedMedia(imageId);
  if (!blob) return null;
  const contentType = blob.type && blob.type !== 'application/octet-stream' ? blob.type : 'image/jpeg';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) return null;
  const objectPath = await uploadHomeMedia({
    homeId,
    path: `notes/${imageId}.jpg`,
    blob,
    contentType: 'image/jpeg',
  });
  if (!objectPath) return null;
  await cacheMedia(cacheIdForPath(objectPath), blob, 'image/jpeg');
  return storageSrc(objectPath);
}

export { mediaSrc };
