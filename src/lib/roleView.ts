import type { AccountHome } from './account';
import { householdRole } from './coOwner';
import type { HomeMeta } from './householdCache';
import { isSigningOut } from './signOutFlag';

export type HeaderRoleLabel = 'Owner' | 'Provider' | 'Member';
export type RoleSide = 'owner' | 'provider';

const LAST_ROLE_HOME_KEY = 'homebook.lastRoleHome.v1';

export function headerRoleLabel(input: {
  demo?: boolean;
  persona?: string;
  meta?: Pick<HomeMeta, 'role' | 'isOwner' | 'coOwner'> | null;
}): HeaderRoleLabel {
  if (input.persona === 'provider' || input.meta?.role === 'provider') return 'Provider';
  if (input.demo) return 'Owner';
  const role = householdRole({
    role: input.meta?.role,
    isOwner: input.meta?.isOwner,
    coOwner: input.meta?.coOwner,
  });
  if (role === 'co_owner') return 'Owner';
  if (role === 'helper') return 'Provider';
  if (role === 'member') return 'Member';
  return 'Owner';
}

export function accountHomeSide(home: Pick<AccountHome, 'role'>): RoleSide {
  return home.role === 'provider' ? 'provider' : 'owner';
}

export function accountHomeLabel(home: Pick<AccountHome, 'role' | 'is_owner'>): HeaderRoleLabel {
  if (home.role === 'provider') return 'Provider';
  if (home.role === 'co_owner') return 'Owner';
  if (home.is_owner === false) return 'Member';
  return 'Owner';
}

export function homesForSide(homes: AccountHome[], side: RoleSide): AccountHome[] {
  return homes.filter((home) => accountHomeSide(home) === side);
}

export function accountHomeKey(home: Pick<AccountHome, 'id' | 'role'>): string {
  return `${home.id}:${home.role}`;
}

/** Prefer the membership that matches both home and role. Dual-role accounts list the same home twice. */
export function findAccountHome(
  homes: AccountHome[],
  match: { id?: string | null; role?: AccountHome['role'] | null },
): AccountHome | undefined {
  if (match.id && match.role) {
    const exact = homes.find((home) => home.id === match.id && home.role === match.role);
    if (exact) return exact;
  }
  if (match.id) {
    const sameHome = homes.filter((home) => home.id === match.id);
    if (match.role) return sameHome.find((home) => home.role === match.role) ?? sameHome[0];
    return sameHome.find((home) => home.role !== 'provider') ?? sameHome[0];
  }
  if (match.role) return homes.find((home) => home.role === match.role);
  return homes[0];
}

export function currentMembershipRole(meta: Pick<HomeMeta, 'role' | 'coOwner'> | null | undefined): AccountHome['role'] | null {
  if (!meta) return null;
  if (meta.role === 'provider') return 'provider';
  if (meta.role === 'co_owner' || meta.coOwner) return 'co_owner';
  if (meta.role === 'customer') return 'customer';
  return null;
}

export function canToggleRoleSides(homes: AccountHome[]): boolean {
  return homesForSide(homes, 'owner').length > 0 && homesForSide(homes, 'provider').length > 0;
}

/** The header toggle is available on every signed-in or demo home, including a single-role account. */
export function canShowRoleToggle(): boolean {
  return true;
}

/** Owner and co-owner manage providers for their own homes. A provider cannot change another owner's provider relationships. */
export function canManageHomeProviders(input: {
  demo?: boolean;
  persona?: string;
  unattached?: boolean;
}): boolean {
  if (input.persona === 'provider') return Boolean(input.demo);
  if (input.unattached) return false;
  return true;
}

export function roleSwitchPlan(
  homes: AccountHome[],
  nextSide: RoleSide,
): { kind: 'open'; homes: AccountHome[] } | { kind: 'unattached'; side: RoleSide } {
  const targets = homesForSide(homes, nextSide);
  if (targets.length > 0) return { kind: 'open', homes: targets };
  return { kind: 'unattached', side: nextSide };
}

export function pickHomeForSide(
  homes: AccountHome[],
  side: RoleSide,
  preferredId?: string | null,
): AccountHome | undefined {
  const rows = homesForSide(homes, side);
  return rows.find((home) => home.id === preferredId) ?? rows[0];
}

export function currentRoleSide(input: { persona?: string; meta?: Pick<HomeMeta, 'role'> | null }): RoleSide {
  return input.persona === 'provider' || input.meta?.role === 'provider' ? 'provider' : 'owner';
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Owner/provider side choice is remembered in localStorage. Native app should store the active persona with the account session.
export function rememberRoleHome(
  side: RoleSide,
  homeId: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
): void {
  try {
    if (isSigningOut()) return;
    const current = readLastRoleHomes(storage);
    storage.setItem(LAST_ROLE_HOME_KEY, JSON.stringify({ ...current, [side]: homeId }));
  } catch {
    /* Private mode can refuse storage. */
  }
}

export function readLastRoleHome(
  side: RoleSide,
  storage: Pick<Storage, 'getItem'> = localStorage,
): string | null {
  return readLastRoleHomes(storage)[side] ?? null;
}

function readLastRoleHomes(storage: Pick<Storage, 'getItem'>): Partial<Record<RoleSide, string>> {
  try {
    const raw = storage.getItem(LAST_ROLE_HOME_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Record<RoleSide, string>>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}
