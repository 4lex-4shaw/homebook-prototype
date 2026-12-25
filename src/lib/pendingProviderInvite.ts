export const PENDING_PROVIDER_INVITE_KEY = 'homebook.pendingProviderInvite.v1';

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

export function pendingProviderInvitePath(token = readPendingProviderInvite()): string {
  return token ? `/provider-invite/${token}` : '/provider-invite';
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
