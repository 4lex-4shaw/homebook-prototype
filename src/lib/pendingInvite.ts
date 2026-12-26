// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Invite tokens are cached in localStorage/sessionStorage so a remount or Safari handoff can finish join. Native app should keep the pending invite on the server session.
export const PENDING_INVITE_KEY = 'homebook.pendingInvite.v1';
export const JOINED_INVITE_KEY = 'homebook.joinedInvite.v1';

export function rememberPendingInvite(
  token: string,
  storage: Pick<Storage, 'setItem'> = localStorage,
): string {
  const next = token.trim();
  if (!next) return '';
  storage.setItem(PENDING_INVITE_KEY, next);
  return next;
}

export function readPendingInvite(storage: Pick<Storage, 'getItem'> = localStorage): string {
  try {
    return (storage.getItem(PENDING_INVITE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function clearPendingInvite(storage: Pick<Storage, 'removeItem'> = localStorage): void {
  try {
    storage.removeItem(PENDING_INVITE_KEY);
  } catch {
    /* Private mode can refuse storage. */
  }
}

/** Survives the home-open remount so a finished invite is not accepted again. */
export function rememberJoinedInvite(
  token: string,
  storage: Pick<Storage, 'setItem'> = localStorage,
): string {
  const next = token.trim();
  if (!next) return '';
  try {
    storage.setItem(JOINED_INVITE_KEY, next);
  } catch {
    /* Private mode can refuse storage. */
  }
  try {
    if (storage !== sessionStorage) sessionStorage.setItem(JOINED_INVITE_KEY, next);
  } catch {
    /* Private mode can refuse storage. */
  }
  return next;
}

export function clearJoinedInvite(storage: Pick<Storage, 'removeItem'> = localStorage): void {
  try {
    storage.removeItem(JOINED_INVITE_KEY);
  } catch {
    /* Private mode can refuse storage. */
  }
  try {
    sessionStorage.removeItem(JOINED_INVITE_KEY);
  } catch {
    /* Private mode can refuse storage. */
  }
}

export function readJoinedInvite(storage: Pick<Storage, 'getItem'> = localStorage): string {
  try {
    const local = (storage.getItem(JOINED_INVITE_KEY) ?? '').trim();
    if (local) return local;
  } catch {
    /* Private mode can refuse storage. */
  }
  try {
    return (sessionStorage.getItem(JOINED_INVITE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function inviteAlreadyJoined(token: string, storage: Pick<Storage, 'getItem'> = localStorage): boolean {
  const current = token.trim();
  return Boolean(current) && readJoinedInvite(storage) === current;
}

export function pendingInvitePath(token = readPendingInvite()): string {
  return token ? `/invite/${token}` : '/invite';
}

export function inviteAuthRedirect(token: string, origin = typeof window === 'undefined' ? 'https://4lex-4shaw.github.io/homebook-prototype/' : `${window.location.origin}${window.location.pathname}`): string {
  const base = origin.endsWith('/') ? origin : `${origin}/`;
  const next = token.trim();
  return next ? `${base}#/invite/${next}` : base;
}

export function inviteTokenFromHash(hash: string): string {
  const path = hash.replace(/^#/, '').split('?')[0] ?? '';
  const match = path.match(/^\/(?:invite|i)\/([^/]+)$/);
  return match?.[1] ? decodeURIComponent(match[1]) : '';
}
