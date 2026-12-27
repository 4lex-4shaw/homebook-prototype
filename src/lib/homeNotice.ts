import { LOST_ACCESS_COPY } from './syncFailure';

const NOTICE_KEY = 'homebook.homeNotice.v1';
const SEEN_KEY = 'homebook.seenAccountHomes.v1';

export const TRANSFERRED_COPY = 'You transferred this home.';

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Lost-access and seen-home notices are cached in localStorage. Native app should derive access from the server home list.
export function rememberHomeNotice(message: string) {
  localStorage.setItem(NOTICE_KEY, message);
}

export function readHomeNotice(): string | null {
  try {
    const value = localStorage.getItem(NOTICE_KEY);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

export function dismissHomeNotice() {
  localStorage.removeItem(NOTICE_KEY);
}

/** A lost-access notice is stale once every home this device had listed is on the account again. */
export function lostAccessRestored(currentIds: string[], seenIds: string[], notice: string | null = readHomeNotice()): boolean {
  if (notice !== LOST_ACCESS_COPY) return false;
  if (seenIds.length === 0) return currentIds.length > 0;
  return seenIds.every((id) => currentIds.includes(id));
}

export function clearLostAccessIfRestored(currentIds: string[], seenIds: string[] = readSeenAccountHomes()): boolean {
  if (!lostAccessRestored(currentIds, seenIds)) return false;
  dismissHomeNotice();
  return true;
}

/** Opening a home this account still belongs to ends a leftover lost-access notice. */
export function clearLostAccessNotice() {
  if (readHomeNotice() === LOST_ACCESS_COPY) dismissHomeNotice();
}

export function readSeenAccountHomes(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberAccountHomes(ids: string[]) {
  localStorage.setItem(SEEN_KEY, JSON.stringify(ids));
}

export function clearSeenAccountHomes() {
  localStorage.removeItem(SEEN_KEY);
  localStorage.removeItem(NOTICE_KEY);
}

/** True when this device had listed the cached home on the account and the account no longer has it. */
export function droppedCachedHome(input: { cachedHomeId: string | null; seenIds: string[]; currentIds: string[] }): boolean {
  if (!input.cachedHomeId) return false;
  return input.seenIds.includes(input.cachedHomeId) && !input.currentIds.includes(input.cachedHomeId);
}

export function noticeAfterAccountList(input: {
  cachedHomeId: string | null;
  seenIds: string[];
  currentIds: string[];
  existingNotice: string | null;
}): string | null {
  if (input.existingNotice && input.existingNotice !== LOST_ACCESS_COPY) return input.existingNotice;
  if (lostAccessRestored(input.currentIds, input.seenIds, input.existingNotice)) return null;
  if (input.existingNotice === LOST_ACCESS_COPY) return LOST_ACCESS_COPY;
  if (droppedCachedHome(input)) return LOST_ACCESS_COPY;
  return null;
}
