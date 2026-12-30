export const PENDING_PROVIDER_INVITE_KEY = 'homebook.pendingProviderInvite.v1';
export const CAPTURED_PROVIDER_INVITE_KEY = 'homebook.capturedProviderInvite.v1';

export function rememberPendingProviderInvite(
  token: string,
  storage: Pick<Storage, 'setItem'> = localStorage,
): string {
  const next = token.trim().toLowerCase();
  if (!next) return '';
  try {
    storage.setItem(PENDING_PROVIDER_INVITE_KEY, next);
  } catch {
    /* Private mode can refuse storage. */
  }
  return next;
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Provider invite capture is cached locally across reloads and browser handoff. Native app should persist the pending invite with the account session.
export function readPendingProviderInvite(storage: Pick<Storage, 'getItem'> = localStorage): string {
  try {
    return (storage.getItem(PENDING_PROVIDER_INVITE_KEY) ?? '').trim().toLowerCase();
  } catch {
    return '';
  }
}

export function clearPendingProviderInvite(storage: Pick<Storage, 'removeItem'> = localStorage): void {
  try {
    storage.removeItem(PENDING_PROVIDER_INVITE_KEY);
  } catch {
    /* Private mode can refuse storage. */
  }
}

/** Drop the saved QR token only when it is still the token that was checked. */
export function clearPendingProviderInviteIf(
  token: string,
  storage: Pick<Storage, 'getItem' | 'removeItem'> = localStorage,
): boolean {
  const expected = token.trim().toLowerCase();
  if (!expected || readPendingProviderInvite(storage) !== expected) return false;
  clearPendingProviderInvite(storage);
  return true;
}

export function pendingProviderInvitePath(token = readPendingProviderInvite()): string {
  return token ? `/provider-invite/${token}` : '/provider-invite';
}

/** Survives a remount so a just-captured provider QR does not reopen as already used. */
export function rememberCapturedProviderInvite(
  token: string,
  storage: Pick<Storage, 'setItem'> = localStorage,
): string {
  const next = token.trim().toLowerCase();
  if (!next) return '';
  try {
    storage.setItem(CAPTURED_PROVIDER_INVITE_KEY, next);
  } catch {
    /* Private mode can refuse storage. */
  }
  try {
    if (storage !== sessionStorage) sessionStorage.setItem(CAPTURED_PROVIDER_INVITE_KEY, next);
  } catch {
    /* Private mode can refuse storage. */
  }
  return next;
}

export function providerInviteAlreadyCaptured(
  token: string,
  storage: Pick<Storage, 'getItem'> = localStorage,
): boolean {
  const current = token.trim().toLowerCase();
  if (!current) return false;
  try {
    if ((storage.getItem(CAPTURED_PROVIDER_INVITE_KEY) ?? '').trim().toLowerCase() === current) return true;
  } catch {
    /* Private mode can refuse storage. */
  }
  try {
    return (sessionStorage.getItem(CAPTURED_PROVIDER_INVITE_KEY) ?? '').trim().toLowerCase() === current;
  } catch {
    return false;
  }
}

export function providerInviteTokenFromScan(raw: string): string {
  const text = raw.trim();
  if (!text) return '';
  const hash = text.includes('#/provider-invite/')
    ? text.slice(text.indexOf('#/provider-invite/') + '#/provider-invite/'.length)
    : '';
  const path = text.includes('/provider-invite/')
    ? text.slice(text.lastIndexOf('/provider-invite/') + '/provider-invite/'.length)
    : '';
  const prefixed = text.toLowerCase().startsWith('homebook-provider-invite:')
    ? text.slice('homebook-provider-invite:'.length)
    : '';
  const token = (prefixed || hash || path || '').split(/[?#]/)[0]?.trim() ?? '';
  return token.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
}
