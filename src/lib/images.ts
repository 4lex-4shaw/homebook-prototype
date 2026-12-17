export const NOT_A_PHOTO_COPY = 'That file is not a photo.';

/** The picker can label a renamed text file as an image. The type is only the first check. */
export function imageTypeProblem(file: { type: string }): string | null {
  const type = file.type.toLowerCase();
  if (!type.startsWith('image/') || type === 'image/svg+xml') return NOT_A_PHOTO_COPY;
  return null;
}

export function photoOnThisDevice(src: string): boolean {
  return src.startsWith('data:') || src.startsWith('blob:');
}

/** Photos are not copied to other devices. Empty sources must not become broken image tiles. */
export function remotePhotoLine(images: { src: string }[]): string | null {
  const missing = images.filter((image) => !photoOnThisDevice(image.src)).length;
  if (missing === 0) return null;
  return missing === 1 ? '1 photo is on another device.' : `${missing} photos are on another device.`;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads are shown immediately with an object URL by the caller, then
 * stored as a resized JPEG data URL so a refresh doesn’t lose them.
 */
export async function fileToStoredImage(file: File): Promise<string> {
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
  if (file.type === 'image/gif' && file.size < 80_000) {
    bitmap.close();
    return readAsDataUrl(file);
  }
  try {
    const max = 1280;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(NOT_A_PHOTO_COPY);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const stored = canvas.toDataURL('image/jpeg', 0.72);
    if (!stored.startsWith('data:image/')) throw new Error(NOT_A_PHOTO_COPY);
    return stored;
  } catch (error) {
    bitmap.close();
    if (error instanceof Error && error.message === NOT_A_PHOTO_COPY) throw error;
    throw new Error(NOT_A_PHOTO_COPY);
  }
}

export function previewObjectUrl(file: File): string {
  return URL.createObjectURL(file);
}
