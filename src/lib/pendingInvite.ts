export const PENDING_INVITE_KEY = 'homebook.pendingInvite.v1';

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

/** The invite in the address always wins over an older one saved on this phone. */
export function isInvitePath(pathname: string): boolean {
  return /^\/(?:invite|i)(?:\/|$)/.test(pathname);
}

/** The token in a pasted invite link, or an empty string when the text is not an invite link. */
export function inviteTokenFromText(raw: string): string {
  return raw.match(/\/(?:invite|i)\/([A-Za-z0-9_-]{8,})/)?.[1] ?? '';
}
