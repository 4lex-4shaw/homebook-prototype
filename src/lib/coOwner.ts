import { inviteContactProblem, type InviteChannel } from './inviteContact';

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Demo co-owner invites live in localStorage. Native app should list owners from the server membership tables.
export const CO_OWNER_KEY = 'homebook.coOwners.v1';

export type HouseholdRole = 'owner' | 'co_owner' | 'member' | 'helper';

export interface CoOwnerInvite {
  id: string;
  name: string;
  contact: string;
  delivery?: 'email' | 'sms' | 'whatsapp' | 'qr' | 'link';
  status: 'pending' | 'active';
  createdAt: string;
  email?: string;
  joinedAt?: string;
  userId?: string;
  /** Internal flag for backend RPC compatibility only; never displayed in UI. */
  isFirstOwner?: boolean;
}

export interface HelperInviteRow {
  id: string;
  name: string;
  contact: string;
  role: string;
  createdAt: string;
}

export function householdRole(input: { role?: string | null; isOwner?: boolean; coOwner?: boolean }): HouseholdRole {
  if (input.role === 'provider' || input.role === 'helper') return 'helper';
  if (input.role === 'co_owner' || input.coOwner) return 'co_owner';
  if (input.isOwner === false) return 'member';
  return 'owner';
}

export function canManageHousehold(role: HouseholdRole): boolean {
  return role === 'owner' || role === 'co_owner';
}

export function canTransferOrDelete(role: HouseholdRole): boolean {
  return role === 'owner' || role === 'co_owner';
}

export function isHomeAdminMeta(meta: { key?: string; homeId?: string | null; role?: string; coOwner?: boolean; isOwner?: boolean } | null | undefined): boolean {
  if (!meta || meta.role === 'provider') return false;
  if (meta.key) return true;
  if (meta.homeId && (meta.role === 'co_owner' || meta.coOwner)) return true;
  // Approved address-join members historically cached as customer + isOwner false.
  return Boolean(meta.homeId && meta.role !== 'provider' && meta.isOwner === false && !meta.key);
}

/** A co-owner is joining a home the owner already started, so first-run setup stays with that owner. */
export function joinedExistingHome(meta: { homeId?: string | null; role?: string; coOwner?: boolean; unattached?: boolean } | null | undefined): boolean {
  if (!meta?.homeId || meta.unattached) return false;
  return meta.role === 'co_owner' || meta.coOwner === true;
}

export function helperScope(role: HouseholdRole): 'own-visits' | 'household' {
  return role === 'helper' ? 'own-visits' : 'household';
}

export function coOwnerSeesPrivateNotes(role: HouseholdRole): boolean {
  return role === 'owner' || role === 'co_owner';
}

export function coOwnerSeesVault(role: HouseholdRole): boolean {
  return role === 'owner' || role === 'co_owner';
}

export function readCoOwners(storage: Pick<Storage, 'getItem'> = localStorage): CoOwnerInvite[] {
  try {
    const parsed = JSON.parse(storage.getItem(CO_OWNER_KEY) ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((row): row is CoOwnerInvite => Boolean(row && typeof row === 'object' && typeof (row as CoOwnerInvite).id === 'string')) : [];
  } catch {
    return [];
  }
}

export function writeCoOwners(rows: CoOwnerInvite[], storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(CO_OWNER_KEY, JSON.stringify(rows));
}

export function coOwnerInviteProblem(input: { name: string; contact: string; channel?: InviteChannel }): string | null {
  const name = input.name.trim();
  const contact = input.contact.trim();
  const channel = input.channel ?? (contact.startsWith('qr-') ? 'qr' : contact.startsWith('link-') ? 'link' : contact.includes('@') ? 'email' : 'whatsapp');
  if (channel === 'qr' || channel === 'link') return null;
  if (name.length < 2) return 'Add their name.';
  return inviteContactProblem(channel, contact);
}

export function inviteCoOwner(input: { name: string; contact: string; channel?: InviteChannel }, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): CoOwnerInvite | string {
  const problem = coOwnerInviteProblem(input);
  if (problem) return problem;
  const row: CoOwnerInvite = {
    id: `co-${Date.now().toString(36)}`,
    name: input.name.trim() || 'Owner',
    contact: input.contact.trim(),
    delivery: input.channel === 'qr' || input.channel === 'link' || input.channel === 'email' || input.channel === 'whatsapp' ? input.channel : undefined,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  writeCoOwners([row, ...readCoOwners(storage)], storage);
  return row;
}

export function clearCoOwners(storage: Pick<Storage, 'removeItem'> = localStorage): void {
  storage.removeItem(CO_OWNER_KEY);
}

export function cancelLocalCoOwner(id: string, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): CoOwnerInvite[] {
  const next = readCoOwners(storage).filter((row) => row.id !== id);
  writeCoOwners(next, storage);
  return next;
}

function remoteText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export const SYNTHETIC_INVITE_EMAIL_DOMAIN = 'invite.homebook.local';

export function isSyntheticInviteEmail(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase().endsWith(`@${SYNTHETIC_INVITE_EMAIL_DOMAIN}`);
}

export function visibleCoOwnerEmail(email: string | null | undefined): string {
  const value = (email ?? '').trim();
  if (!value || isSyntheticInviteEmail(value)) return '';
  return value;
}

export function coOwnerDisplayContact(row: { email?: string; contact?: string }): string {
  return visibleCoOwnerEmail(row.email) || (row.contact ?? '').trim();
}

export function coOwnerInviteFromRemote(row: unknown): CoOwnerInvite | null {
  if (!row || typeof row !== 'object') return null;
  const record = row as Record<string, unknown>;
  const id = remoteText(record.id);
  if (!id) return null;
  return {
    id,
    name: remoteText(record.name) || 'Owner',
    contact: remoteText(record.contact),
    delivery: remoteText(record.delivery) === 'qr' || remoteText(record.delivery) === 'link' || remoteText(record.delivery) === 'email' || remoteText(record.delivery) === 'sms' || remoteText(record.delivery) === 'whatsapp'
      ? remoteText(record.delivery) as CoOwnerInvite['delivery']
      : undefined,
    status: 'pending',
    createdAt: remoteText(record.created_at) || new Date().toISOString(),
  };
}

export function pendingCoOwnersFromRemote(data: unknown): CoOwnerInvite[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    const invite = coOwnerInviteFromRemote(row);
    return invite ? [invite] : [];
  });
}

export function coOwnerFromRemote(row: unknown): CoOwnerInvite | null {
  if (!row || typeof row !== 'object') return null;
  const record = row as Record<string, unknown>;
  const userId = remoteText(record.user_id) || remoteText(record.id);
  if (!userId) return null;
  const email = visibleCoOwnerEmail(remoteText(record.email));
  const contact = remoteText(record.contact) || email;
  return {
    id: userId,
    userId,
    name: remoteText(record.name) || email || 'Owner',
    contact,
    email: email || undefined,
    status: 'active',
    createdAt: remoteText(record.joined_at) || remoteText(record.created_at) || new Date().toISOString(),
    joinedAt: remoteText(record.joined_at) || remoteText(record.created_at) || undefined,
  };
}

export function coOwnersFromRemote(data: unknown): CoOwnerInvite[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    const owner = coOwnerFromRemote(row);
    return owner ? [owner] : [];
  });
}

export function helperInviteFromRemote(row: unknown): HelperInviteRow | null {
  if (!row || typeof row !== 'object') return null;
  const record = row as Record<string, unknown>;
  const id = remoteText(record.id);
  if (!id) return null;
  return {
    id,
    name: remoteText(record.name) || 'Helper',
    contact: remoteText(record.contact),
    role: remoteText(record.role_label) || 'Helper',
    createdAt: remoteText(record.created_at) || new Date().toISOString(),
  };
}

export function helperInvitesFromRemote(data: unknown): HelperInviteRow[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    const invite = helperInviteFromRemote(row);
    return invite ? [invite] : [];
  });
}

export function formatJoinedDate(value: string): string {
  const stamp = Date.parse(value);
  if (!Number.isFinite(stamp)) return '';
  return new Date(stamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function demoCoOwners(): CoOwnerInvite[] {
  return [
    { id: 'co-sarah', name: 'Sarah Chen', contact: 'sarah@chen.io', email: 'sarah@chen.io', status: 'active', createdAt: '2026-12-01T00:00:00.000Z' },
  ];
}

export function demoOwners(): CoOwnerInvite[] {
  return [
    { id: 'owner-alex', name: 'Alex Chen', contact: 'alex@chen.io', email: 'alex@chen.io', status: 'active', createdAt: '2026-11-01T00:00:00.000Z' },
    ...demoCoOwners(),
  ];
}

export function mergeAllOwners(
  coOwners: CoOwnerInvite[],
  members: Array<{ user_id: string; email: string; is_owner: boolean; created_at: string }>,
  self?: { userId?: string; name?: string; email?: string; phone?: string },
): CoOwnerInvite[] {
  const byId = new Map<string, CoOwnerInvite>();
  for (const member of members) {
    if (!member.user_id) continue;
    const email = visibleCoOwnerEmail(member.email);
    const isSelf = Boolean(self?.userId && member.user_id === self.userId);
    const fallbackName = (isSelf ? self?.name?.trim() : '') || email || 'Owner';
    byId.set(member.user_id, {
      id: member.user_id,
      userId: member.user_id,
      name: fallbackName,
      contact: email || (isSelf ? self?.phone?.trim() || '' : ''),
      email: email || undefined,
      status: 'active',
      createdAt: member.created_at || new Date().toISOString(),
      joinedAt: member.created_at || undefined,
      isFirstOwner: member.is_owner === true,
    });
  }
  for (const row of coOwners) {
    const key = row.userId || row.id;
    const existing = byId.get(key);
    byId.set(key, existing ? {
      ...existing,
      ...row,
      name: row.name && row.name !== 'Owner' ? row.name : existing.name,
      contact: row.contact || existing.contact,
      email: row.email || existing.email,
      joinedAt: row.joinedAt || existing.joinedAt,
    } : row);
  }
  return [...byId.values()];
}
