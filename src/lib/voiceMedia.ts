import { loadClip } from './audioStore';
import {
  cacheIdForPath,
  cacheMedia,
  downloadHomeMedia,
  isStorageSrc,
  loadCachedMedia,
  storageObjectPath,
} from './media';

/** Bytes for a voice note: media cache first, then the older IndexedDB clip store. */
export async function loadVoiceBlob(audioId: string): Promise<Blob | null> {
  if (!audioId) return null;
  if (isStorageSrc(audioId)) {
    const path = storageObjectPath(audioId);
    const cacheId = cacheIdForPath(path);
    const cached = await loadCachedMedia(cacheId).catch(() => null);
    if (cached) return cached;
    const downloaded = await downloadHomeMedia(path);
    if (!downloaded) return null;
    await cacheMedia(cacheId, downloaded, downloaded.type || 'audio/webm').catch(() => undefined);
    return downloaded;
  }
  const cached = await loadCachedMedia(audioId).catch(() => null);
  if (cached) return cached;
  const clip = await loadClip(audioId).catch(() => null);
  return clip?.blob ?? null;
}

export async function rememberVoiceBlob(audioId: string, blob: Blob, mimeType: string): Promise<void> {
  await cacheMedia(audioId, blob, mimeType || blob.type || 'audio/webm');
}
