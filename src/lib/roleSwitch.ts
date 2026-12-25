import { listAccountHomes, sessionSignedIn, type AccountHome } from './account';
import type { HomeMeta } from './householdCache';
import { roleSwitchPlan, type RoleSide } from './roleView';

/** A suspended phone can leave a request hanging. A tap should not wait on it for longer than this. */
export const ROLE_LOOKUP_MS = 4_000;

export interface RoleHomesLookup {
  status: 'ok' | 'signed-out' | 'unavailable';
  homes: AccountHome[];
}

/** The account's homes for a role switch. Never throws, and never waits past the limit. */
export async function lookupRoleHomes(known: AccountHome[], limitMs = ROLE_LOOKUP_MS): Promise<RoleHomesLookup> {
  const unavailable: RoleHomesLookup = { status: 'unavailable', homes: known };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<RoleHomesLookup>((resolve) => {
    timer = setTimeout(() => resolve(unavailable), limitMs);
  });
  const lookup = (async (): Promise<RoleHomesLookup> => {
    if (!(await sessionSignedIn())) return { status: 'signed-out', homes: known };
    return { status: 'ok', homes: await listAccountHomes() };
  })().catch(() => unavailable);
  try {
    return await Promise.race([lookup, limit]);
  } finally {
    clearTimeout(timer);
  }
}

export type RoleSwitchStep =
  | { kind: 'open'; home: AccountHome }
  | { kind: 'choose'; homes: AccountHome[] }
  | { kind: 'resume' }
  | { kind: 'empty' };

/** Every tap resolves to a visible step. A side with no homes opens that side's empty view. */
export function roleSwitchStep(lookup: RoleHomesLookup, side: RoleSide, saved: Pick<HomeMeta, 'homeId' | 'key'> | null): RoleSwitchStep {
  if (lookup.status !== 'ok' && saved) return { kind: 'resume' };
  const plan = roleSwitchPlan(lookup.homes, side);
  if (plan.kind === 'open') {
    return plan.homes.length === 1 ? { kind: 'open', home: plan.homes[0] } : { kind: 'choose', homes: plan.homes };
  }
  // A home that lives only on this device, or opens with its own key, is not in the account list.
  if (saved && (!saved.homeId || saved.key)) return { kind: 'resume' };
  return { kind: 'empty' };
}
