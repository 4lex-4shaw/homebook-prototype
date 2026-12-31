import { isSigningOut } from './signOutFlag';

const DB_NAME = 'homebook.audio';
const STORE = 'clips';

export interface StoredClip {
  blob: Blob;
  mimeType: string;
}

interface ClipRecord {
  bytes?: ArrayBuffer;
  blob?: Blob;
  mimeType?: string;
}

export function clipFromRecord(row: unknown): StoredClip | null {
  if (!row || typeof row !== 'object') return null;
  const record = row as ClipRecord;
  const mimeType = record.mimeType || (record.blob instanceof Blob ? record.blob.type : '') || 'audio/mp4';
  if (record.bytes instanceof ArrayBuffer && record.bytes.byteLength > 0) {
    return { blob: new Blob([record.bytes], { type: mimeType }), mimeType };
  }
  if (record.blob instanceof Blob && record.blob.size > 0) return { blob: record.blob, mimeType };
  return null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Voice clips live in IndexedDB as a device-only cache until upload. Native app should write recordings to app storage and upload from a durable queue.
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open audio storage.'));
  });
}

export async function saveClip(id: string, blob: Blob, mimeType: string): Promise<void> {
  if (isSigningOut()) return;
  const bytes = await blob.arrayBuffer();
  if (bytes.byteLength === 0) throw new Error('The recording was empty.');
  if (isSigningOut()) return;
  const db = await openDb();
  if (isSigningOut()) {
    db.close();
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ bytes, mimeType: mimeType || blob.type || 'audio/mp4' }, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not save the recording.'));
    tx.onabort = () => reject(tx.error ?? new Error('Could not save the recording.'));
  });
  db.close();
}

export async function loadClip(id: string): Promise<StoredClip | null> {
  const db = await openDb();
  const clip = await new Promise<StoredClip | null>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(id);
    request.onsuccess = () => resolve(clipFromRecord(request.result));
    request.onerror = () => reject(request.error ?? new Error('Could not read the recording.'));
  });
  db.close();
  return clip;
}

export async function clearClips(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not clear recordings.'));
  });
  db.close();
}
