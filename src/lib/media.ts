import { supabase } from './supabaseClient';

const DB_NAME = 'homebook.media';
const STORE = 'files';
const memory = new Map<string, string>();

export const MEDIA_BUCKET = 'homebook-media';
export const VAULT_BUCKET = 'homebook-vault';

export function mediaSrc(id: string): string {
  return `media:${id}`;
}

export function isMediaSrc(src: string): boolean {
  return src.startsWith('media:');
}

export function isLocalPhoto(src: string): boolean {
  return src.startsWith('data:') || src.startsWith('blob:') || isMediaSrc(src);
}

/** Never persist a base64 JPEG in localStorage. */
export function persistableSrc(src: string): string {
  if (src.startsWith('data:') || src.startsWith('blob:')) return '';
  return src;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open media cache.'));
  });
}

export async function cacheMedia(id: string, blob: Blob, mimeType: string): Promise<void> {
  const bytes = await blob.arrayBuffer();
  if (bytes.byteLength === 0) throw new Error('The file was empty.');
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ bytes, mimeType: mimeType || blob.type || 'application/octet-stream' }, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not cache the file.'));
  });
  db.close();
  const previous = memory.get(id);
  if (previous) URL.revokeObjectURL(previous);
  memory.set(id, URL.createObjectURL(new Blob([bytes], { type: mimeType || blob.type })));
}

export async function loadCachedMedia(id: string): Promise<Blob | null> {
  const db = await openDb();
  const row = await new Promise<{ bytes?: ArrayBuffer; mimeType?: string } | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result as { bytes?: ArrayBuffer; mimeType?: string } | undefined);
    request.onerror = () => reject(request.error ?? new Error('Could not read the cache.'));
  });
  db.close();
  if (!row?.bytes || row.bytes.byteLength === 0) return null;
  return new Blob([row.bytes], { type: row.mimeType || 'application/octet-stream' });
}

export function cachedObjectUrl(id: string): string | null {
  return memory.get(id) ?? null;
}

export async function resolveMediaSrc(src: string): Promise<string> {
  if (!isMediaSrc(src)) return src;
  const id = src.slice('media:'.length);
  const hit = memory.get(id);
  if (hit) return hit;
  const blob = await loadCachedMedia(id);
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  memory.set(id, url);
  return url;
}

export async function uploadHomeMedia(input: {
  homeId: string;
  path: string;
  blob: Blob;
  contentType: string;
}): Promise<string | null> {
  const objectPath = `${input.homeId}/${input.path}`;
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(objectPath, input.blob, {
    contentType: input.contentType,
    upsert: true,
  });
  if (error) return null;
  return objectPath;
}

export async function downloadHomeMedia(objectPath: string): Promise<Blob | null> {
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(objectPath, 60);
  if (error || !data?.signedUrl) return null;
  try {
    const response = await fetch(data.signedUrl);
    if (!response.ok) return null;
    return await response.blob();
  } catch {
    return null;
  }
}

/** Prefer the offline cache, then a signed Storage URL, then the original src. */
export async function resolveHomeMedia(src: string, objectPath?: string): Promise<string> {
  const cached = await resolveMediaSrc(src);
  if (cached) return cached;
  if (!objectPath) return src.startsWith('media:') ? '' : src;
  const blob = await downloadHomeMedia(objectPath);
  if (!blob) return '';
  const id = objectPath.replace(/[^\w.-]+/g, '_');
  await cacheMedia(id, blob, blob.type || 'application/octet-stream');
  return resolveMediaSrc(mediaSrc(id));
}

export async function clearMediaCache(): Promise<void> {
  for (const url of memory.values()) URL.revokeObjectURL(url);
  memory.clear();
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not clear media cache.'));
  });
  db.close();
}
