// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Provider payout handles are cached locally so a redacted pull does not blank the helper's own fields. Native app should return the helper's own payout from the server.
const KEY = 'homebook.ownPayout';

export interface OwnPayout {
  venmo: string;
  zelle: string;
}

function cacheKey(homeId: string, spId: string): string {
  return `${homeId}:${spId}`;
}

function readAll(): Record<string, OwnPayout> {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, OwnPayout>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function rememberOwnPayout(homeId: string, spId: string, payout: OwnPayout): void {
  if (!homeId || !spId) return;
  try {
    const all = readAll();
    all[cacheKey(homeId, spId)] = {
      venmo: payout.venmo.trim(),
      zelle: payout.zelle.trim(),
    };
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* Private mode can refuse storage. The live save still went to the server. */
  }
}

export function readOwnPayout(homeId: string, spId: string): OwnPayout | null {
  if (!homeId || !spId) return null;
  const row = readAll()[cacheKey(homeId, spId)];
  if (!row || typeof row !== 'object') return null;
  return {
    venmo: typeof row.venmo === 'string' ? row.venmo : '',
    zelle: typeof row.zelle === 'string' ? row.zelle : '',
  };
}

/** Live provider_pull currently omits venmo/zelle. Keep the last saved values on this device. */
export function withOwnPayout<T extends { id: string; venmo?: string; zelle?: string }>(
  providers: T[],
  homeId: string,
  spId: string,
): T[] {
  const cached = readOwnPayout(homeId, spId);
  if (!cached) return providers;
  return providers.map((provider) => {
    if (provider.id !== spId) return provider;
    return {
      ...provider,
      venmo: provider.venmo || cached.venmo,
      zelle: provider.zelle || cached.zelle,
    };
  });
}
