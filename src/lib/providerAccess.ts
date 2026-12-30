import { readMeta, readMode } from './householdCache';
import { supabase } from './supabaseClient';
import { watchHomeTables, homeIdFilter } from './homeRealtime';

export type ProviderAccessStatus = 'active' | 'invited' | 'left' | 'no_access' | 'pending_email';

export const PENDING_EMAIL_LABEL = 'Pending · waiting for email';

export interface ProviderAccessRow {
  sp_id: string;
  status: ProviderAccessStatus;
  bookable: boolean;
}

export function providerAccessLabel(status: ProviderAccessStatus | undefined, fallback = 'Active'): string {
  if (status === 'active') return 'Active';
  if (status === 'invited') return 'Invited';
  if (status === 'left') return 'Left';
  if (status === 'no_access') return 'No access';
  if (status === 'pending_email') return PENDING_EMAIL_LABEL;
  return fallback;
}

/** True only when the server status says this provider is waiting on email. */
export function providerWaitingForEmail(status: ProviderAccessStatus | undefined): boolean {
  return status === 'pending_email';
}

export function providerHasHomeAccess(status: ProviderAccessStatus | undefined): boolean {
  return status === 'active';
}

export function providerNeedsReinvite(status: ProviderAccessStatus | undefined): boolean {
  return status === 'left' || status === 'no_access';
}

export async function loadHomeProviderAccess(homeId?: string | null): Promise<ProviderAccessRow[]> {
  const id = homeId ?? readMeta()?.homeId;
  if (!id || readMode() !== 'home') return [];
  const { data, error } = await supabase.rpc('home_provider_access', { p_home_id: id });
  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as { sp_id?: unknown; status?: unknown; bookable?: unknown };
    if (typeof item.sp_id !== 'string') return [];
    const status = item.status;
    if (status !== 'active' && status !== 'invited' && status !== 'left' && status !== 'no_access' && status !== 'pending_email') return [];
    return [{ sp_id: item.sp_id, status, bookable: item.bookable === true }];
  });
}

export function accessByProvider(rows: ProviderAccessRow[]): Record<string, ProviderAccessRow> {
  return Object.fromEntries(rows.map((row) => [row.sp_id, row]));
}

export function watchHomeProviderAccess(homeId: string, onChange: () => void): () => void {
  const handle = watchHomeTables(
    `home-provider-access-${homeId}`,
    [
      { table: 'records', filter: homeIdFilter(homeId) },
      { table: 'memberships', filter: homeIdFilter(homeId) },
      { table: 'provider_memberships', filter: homeIdFilter(homeId) },
      { table: 'invites', filter: homeIdFilter(homeId) },
      { table: 'magic_invites', filter: homeIdFilter(homeId) },
      { table: 'provider_access_revocations', filter: homeIdFilter(homeId) },
      { table: 'provider_pending_email', filter: homeIdFilter(homeId) },
    ],
    onChange,
  );
  return handle.unsubscribe;
}
