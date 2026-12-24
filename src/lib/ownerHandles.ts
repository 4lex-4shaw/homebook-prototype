import type { State } from './types';
import type { OwnerProfile } from './v3State';

export function emptyOwnerProfile(): OwnerProfile {
  return { name: '', phone: '', email: '', venmo: '', zelle: '', nickname: '', entryNote: '' };
}

/** Venmo handles are stored without a leading @. Display adds it back. */
export function normalizeVenmoHandle(value: string): string {
  return value.trim().replace(/^@+/, '');
}

export function normalizeZelleHandle(value: string): string {
  return value.trim();
}

export function ownerHandleSummary(profile?: Pick<OwnerProfile, 'venmo' | 'zelle'> | null): {
  venmo: string;
  zelle: string;
  venmoLabel: string;
  zelleLabel: string;
} {
  const venmo = normalizeVenmoHandle(profile?.venmo ?? '');
  const zelle = normalizeZelleHandle(profile?.zelle ?? '');
  return {
    venmo,
    zelle,
    venmoLabel: venmo ? `@${venmo}` : '—',
    zelleLabel: zelle || '—',
  };
}

export function withOwnerHandles(
  state: State,
  handles: { venmo: string; zelle: string },
  now = new Date().toISOString(),
): State {
  const profile = state.ownerProfile ?? emptyOwnerProfile();
  return {
    ...state,
    ownerProfile: {
      ...profile,
      venmo: normalizeVenmoHandle(handles.venmo),
      zelle: normalizeZelleHandle(handles.zelle),
      updatedAt: now,
    },
  };
}

/** Keep the newer owner profile when a stale household pull arrives after a local save. */
export function preferOwnerProfile(current: OwnerProfile | undefined, incoming: OwnerProfile): OwnerProfile {
  if (!current) return incoming;
  const currentAt = Date.parse(current.updatedAt || '') || 0;
  const incomingAt = Date.parse(incoming.updatedAt || '') || 0;
  return incomingAt >= currentAt ? incoming : current;
}
