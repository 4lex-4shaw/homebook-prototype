import { supabase } from './supabaseClient';
import { asset } from './links';
import { isSigningOut } from './signOutFlag';

const DB_NAME = 'homebook.media';
const STORE = 'files';
const memory = new Map<string, string>();
const localFiles = new Map<string, { bytes: ArrayBuffer; mimeType: string }>();
const blobBytes = new Map<string, ArrayBuffer>();
const inflight = new Map<string, Promise<string>>();
const REVOKE_GRACE_MS = 30_000;

export const MEDIA_BUCKET = 'homebook-media';
export const VAULT_BUCKET = 'homebook-vault';

export function mediaSrc(id: string): string {
  return `media:${id}`;
}

export function isMediaSrc(src: string): boolean {
  return src.startsWith('media:');
}

export function storageSrc(objectPath: string): string {
  return objectPath.startsWith('storage:') ? objectPath : `storage:${objectPath}`;
}

export function isStorageSrc(src: string): boolean {
  return src.startsWith('storage:');
}

export function storageObjectPath(src: string): string {
  return isStorageSrc(src) ? src.slice('storage:'.length) : src;
}

export function cacheIdForPath(objectPath: string): string {
  return objectPath.replace(/[^\w.-]+/g, '_');
}

export function isLocalPhoto(src: string): boolean {
  return src.startsWith('data:') || src.startsWith('blob:') || isMediaSrc(src) || isStorageSrc(src);
}

/** Paths that can be written to localStorage and synced with a note. */
export function isDurablePhotoSrc(src: string): boolean {
  return Boolean(src) && (
    isMediaSrc(src)
    || isStorageSrc(src)
    || src.startsWith('images/')
    || src.startsWith('/images/')
    || src.startsWith('http')
  );
}

/** Never persist a base64 JPEG in localStorage. */
export function persistableSrc(src: string): string {
  if (src.startsWith('data:') || src.startsWith('blob:')) return '';
  return src;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Could not open media cache.'));
      return;
    }
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Photo bytes are cached in IndexedDB and only durable storage paths go to localStorage. Native app should use filesystem storage plus server media IDs.
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open media cache.'));
  });
}

function bytesEqual(left: ArrayBuffer, right: ArrayBuffer): boolean {
  if (left.byteLength !== right.byteLength) return false;
  const a = new Uint8Array(left);
  const b = new Uint8Array(right);
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function scheduleRevoke(url: string): void {
  setTimeout(() => {
    if ([...memory.values()].includes(url)) return;
    URL.revokeObjectURL(url);
  }, REVOKE_GRACE_MS);
}

function once(key: string, work: () => Promise<string>): Promise<string> {
  const pending = inflight.get(key);
  if (pending) return pending;
  const next = work().finally(() => {
    if (inflight.get(key) === next) inflight.delete(key);
  });
  inflight.set(key, next);
  return next;
}

async function writeIdb(id: string, bytes: ArrayBuffer, mimeType: string): Promise<void> {
  if (isSigningOut()) return;
  const db = await openDb();
  if (isSigningOut()) {
    db.close();
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ bytes, mimeType }, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not cache the file.'));
  });
  db.close();
}

async function readIdb(id: string): Promise<{ bytes?: ArrayBuffer; mimeType?: string } | undefined> {
  const db = await openDb();
  const row = await new Promise<{ bytes?: ArrayBuffer; mimeType?: string } | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result as { bytes?: ArrayBuffer; mimeType?: string } | undefined);
    request.onerror = () => reject(request.error ?? new Error('Could not read the cache.'));
  });
  db.close();
  return row;
}

export async function cacheMedia(id: string, blob: Blob, mimeType: string): Promise<void> {
  const bytes = await blob.arrayBuffer();
  if (bytes.byteLength === 0) throw new Error('The file was empty.');
  const type = mimeType || blob.type || 'application/octet-stream';
  localFiles.set(id, { bytes, mimeType: type });
  try {
    await writeIdb(id, bytes, type);
  } catch {
    /* The in-memory copy still lets this session show the photo. */
  }
  rememberBlob(id, new Blob([bytes], { type }), bytes);
}

export async function loadCachedMedia(id: string): Promise<Blob | null> {
  const local = localFiles.get(id);
  if (local?.bytes && local.bytes.byteLength > 0) {
    return new Blob([local.bytes], { type: local.mimeType || 'application/octet-stream' });
  }
  try {
    const row = await readIdb(id);
    if (!row?.bytes || row.bytes.byteLength === 0) return null;
    localFiles.set(id, { bytes: row.bytes, mimeType: row.mimeType || 'application/octet-stream' });
    return new Blob([row.bytes], { type: row.mimeType || 'application/octet-stream' });
  } catch {
    return null;
  }
}

export function cachedObjectUrl(id: string): string | null {
  return memory.get(id) ?? null;
}

/** Drop in-memory blob: URLs without deleting cached bytes, so resolve can race again. */
export function resetMediaMemory(): void {
  memory.clear();
  blobBytes.clear();
  inflight.clear();
}

/** Reuse the live blob: URL for this media key unless the bytes actually changed. */
export function rememberBlob(id: string, blob: Blob, bytes?: ArrayBuffer): string {
  const previous = memory.get(id);
  const previousBytes = blobBytes.get(id);
  if (previous) {
    if (!bytes || !previousBytes || bytesEqual(previousBytes, bytes)) {
      if (bytes && !previousBytes) blobBytes.set(id, bytes);
      return previous;
    }
  }
  const url = URL.createObjectURL(blob);
  memory.set(id, url);
  if (bytes) blobBytes.set(id, bytes);
  if (previous && previous !== url) scheduleRevoke(previous);
  return url;
}

export async function resolveMediaSrc(src: string): Promise<string> {
  if (!isMediaSrc(src)) return src;
  const id = src.slice('media:'.length);
  const hit = memory.get(id);
  if (hit) return hit;
  return once(`media:${id}`, async () => {
    const cached = memory.get(id);
    if (cached) return cached;
    try {
      const blob = await loadCachedMedia(id);
      if (!blob) return '';
      const bytes = await blob.arrayBuffer();
      return rememberBlob(id, blob, bytes);
    } catch {
      return '';
    }
  });
}

export const PHOTO_UPLOAD_FAILED =
  'Could not save that photo for this home. Other people cannot see it until the upload succeeds.';

export async function uploadHomeMedia(input: {
  homeId: string;
  path: string;
  blob: Blob;
  contentType: string;
}): Promise<string> {
  const objectPath = `${input.homeId}/${input.path}`;
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(objectPath, input.blob, {
    contentType: input.contentType,
    upsert: true,
  });
  if (error) throw new Error(error.message || PHOTO_UPLOAD_FAILED);
  return objectPath;
}

export async function deleteHomeMedia(objectPath: string): Promise<void> {
  const path = storageObjectPath(objectPath);
  if (!path) return;
  const { error } = await supabase.storage.from(MEDIA_BUCKET).remove([path]);
  if (error) throw new Error(error.message || 'Could not delete that photo from the home backup.');
}

export async function downloadHomeMedia(objectPath: string): Promise<Blob | null> {
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(objectPath, 60 * 60);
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
  if (src) {
    const cached = await resolveMediaSrc(src);
    if (cached && cached !== src) return cached;
    if (cached && !isMediaSrc(src) && !isStorageSrc(src)) return cached;
  }
  const path = objectPath || (isStorageSrc(src) ? storageObjectPath(src) : '');
  if (!path) return isMediaSrc(src) || isStorageSrc(src) ? '' : src;
  const cacheId = cacheIdForPath(path);
  const hit = memory.get(cacheId);
  if (hit) return hit;
  return once(`home:${cacheId}`, async () => {
    const cached = memory.get(cacheId);
    if (cached) return cached;
    const local = await loadCachedMedia(cacheId).catch(() => null);
    if (local) {
      const bytes = await local.arrayBuffer();
      return rememberBlob(cacheId, local, bytes);
    }
    const blob = await downloadHomeMedia(path);
    if (!blob) return '';
    try {
      await cacheMedia(cacheId, blob, blob.type || 'application/octet-stream');
      return cachedObjectUrl(cacheId) || resolveMediaSrc(mediaSrc(cacheId));
    } catch {
      const bytes = await blob.arrayBuffer();
      return rememberBlob(cacheId, blob, bytes);
    }
  });
}

/**
 * Turn a stored photo id into a URL an <img> can load.
 * Never returns a raw media: or storage: value.
 */
export async function resolveDisplaySrc(src: string): Promise<string> {
  if (!src) return '';
  if (src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('http')) return src;
  if (isMediaSrc(src)) return resolveMediaSrc(src);
  if (isStorageSrc(src)) return resolveHomeMedia(src, storageObjectPath(src));
  return asset(src);
}

/** Synchronous URL if the bytes are already in memory or the src is already displayable. */
export function immediateDisplaySrc(src: string): string {
  if (!src) return '';
  if (src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('http')) return src;
  if (isMediaSrc(src)) return cachedObjectUrl(src.slice('media:'.length)) ?? '';
  if (isStorageSrc(src)) return cachedObjectUrl(cacheIdForPath(storageObjectPath(src))) ?? '';
  return asset(src);
}

export async function clearMediaCache(): Promise<void> {
  for (const url of memory.values()) URL.revokeObjectURL(url);
  memory.clear();
  localFiles.clear();
  blobBytes.clear();
  inflight.clear();
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not clear media cache.'));
    });
    db.close();
  } catch {
    /* Tests and private mode can run without IndexedDB. */
  }
}
