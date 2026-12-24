import type { AccountHome } from './account';
import { householdRole } from './coOwner';
import type { HomeMeta } from './householdCache';

export type HeaderRoleLabel = 'Owner' | 'Co-Owner' | 'Provider' | 'Member';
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
  if (role === 'co_owner') return 'Co-Owner';
  if (role === 'helper') return 'Provider';
  if (role === 'member') return 'Member';
  return 'Owner';
}

export function accountHomeSide(home: Pick<AccountHome, 'role'>): RoleSide {
  return home.role === 'provider' ? 'provider' : 'owner';
}

export function accountHomeLabel(home: Pick<AccountHome, 'role' | 'is_owner'>): HeaderRoleLabel {
  if (home.role === 'provider') return 'Provider';
  if (home.role === 'co_owner') return 'Co-Owner';
  if (home.is_owner === false) return 'Member';
  return 'Owner';
}

export function homesForSide(homes: AccountHome[], side: RoleSide): AccountHome[] {
  return homes.filter((home) => accountHomeSide(home) === side);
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

export function rememberRoleHome(
  side: RoleSide,
  homeId: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
): void {
  try {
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
