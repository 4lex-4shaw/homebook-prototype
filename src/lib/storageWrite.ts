export const STORAGE_FULL_COPY = 'This phone is out of room. That change was not saved.';

/** True when the value was written. A full origin quota throws and leaves the previous value. */
export function tryStoreJson(storage: { setItem(key: string, value: string): void }, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
