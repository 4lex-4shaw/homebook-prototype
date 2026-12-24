import type { AccountHome } from './account';
import { listAccountHomes } from './account';
import { friendlyHomeError } from './household';
import { homeDeleteById } from './householdRemote';
import { rememberAccountHomes } from './homeNotice';
import { pickHomeForSide, currentRoleSide, type RoleSide } from './roleView';
import { supabase } from './supabaseClient';
import { readMeta } from './householdCache';

export const HOMES_CHANGED_EVENT = 'homebook:homes-changed';

export type HomeRemovalKind = 'delete' | 'leave';

export function homeRemovalKind(home: Pick<AccountHome, 'role' | 'is_owner'>): HomeRemovalKind {
  if (home.role === 'provider' || home.role === 'co_owner') return 'leave';
  if (home.is_owner === false) return 'leave';
  return 'delete';
}

export function homeRemovalTitle(home: Pick<AccountHome, 'name'>): string {
  return `Remove ${home.name}?`;
}

export function homeRemovalCopy(home: Pick<AccountHome, 'name' | 'role' | 'is_owner'>): string {
  if (homeRemovalKind(home) === 'delete') {
    return `This permanently deletes ${home.name}. Notes, visits, and access for everyone on that home are removed. This cannot be undone.`;
  }
  return `This removes ${home.name} from your profile. You leave that home. The home stays for its owner.`;
}

export function homeRemovalConfirmLabel(home: Pick<AccountHome, 'role' | 'is_owner'>): string {
  return homeRemovalKind(home) === 'delete' ? 'Delete this home' : 'Leave this home';
}

export function notifyHomesChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(HOMES_CHANGED_EVENT));
}

export function nextHomeAfterRemoval(
  remaining: AccountHome[],
  side: RoleSide,
  preferredId?: string | null,
): AccountHome | undefined {
  return pickHomeForSide(remaining, side, preferredId) ?? remaining[0];
}

async function leaveCoOwnerHome(homeId: string): Promise<void> {
  const { error } = await supabase.rpc('leave_co_owner', { p_home_id: homeId });
  if (error) throw new Error(friendlyHomeError(error.message));
}

async function leaveHomeMembership(homeId: string): Promise<void> {
  const { error } = await supabase.rpc('leave_home', { p_home_id: homeId });
  if (error) throw new Error(friendlyHomeError(error.message));
}

/** Owner deletes their home. A co-owner, member, or provider leaves instead of deleting someone else's home. */
export async function removeHomeFromAccount(home: AccountHome): Promise<void> {
  if (homeRemovalKind(home) === 'delete') {
    await homeDeleteById(home.id);
    return;
  }
  if (home.role === 'co_owner') {
    await leaveCoOwnerHome(home.id);
    return;
  }
  await leaveHomeMembership(home.id);
}

export async function remainingAccountHomes(): Promise<AccountHome[]> {
  const homes = await listAccountHomes();
  rememberAccountHomes(homes.map((home) => home.id));
  notifyHomesChanged();
  return homes;
}

export function roleSideForOpenHome(): RoleSide {
  return currentRoleSide({ meta: readMeta() });
}
