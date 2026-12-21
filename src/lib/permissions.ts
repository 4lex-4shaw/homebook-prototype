import { canManageHousehold, coOwnerSeesPrivateNotes, coOwnerSeesVault, helperScope, type HouseholdRole } from './coOwner';
import { noteAppliesTo } from './homeNotes';
import { vaultVisibleAt } from './vault';
import type { KbItem, Provider, Visit } from './types';

export function helperSeesNote(item: KbItem, helper: Provider): boolean {
  if (item.providerIds && item.providerIds.length === 0) return false;
  return noteAppliesTo(item, helper);
}

export function helperSeesPay(viewerId: string, visit: Pick<Visit, 'spId'>): boolean {
  return visit.spId === viewerId;
}

export function helperSeesVault(input: {
  helperId: string;
  visits: Visit[];
  now?: number;
  clientId?: string;
  visitWindowLock?: boolean;
}): boolean {
  return vaultVisibleAt({
    role: 'helper',
    helperId: input.helperId,
    visits: input.visits,
    now: input.now,
    clientId: input.clientId,
    visitWindowLock: input.visitWindowLock,
  });
}

export function ownerPrivateNotes(items: KbItem[]): KbItem[] {
  return items.filter((item) => item.providerIds && item.providerIds.length === 0);
}

export function roleSeesPrivateNotes(role: HouseholdRole, item: KbItem, helper?: Provider): boolean {
  if (coOwnerSeesPrivateNotes(role)) return true;
  if (role === 'helper' && helper) return helperSeesNote(item, helper);
  return false;
}

export function roleSeesVault(
  role: HouseholdRole,
  helperId: string,
  visits: Visit[],
  now?: number,
  clientId?: string,
  visitWindowLock?: boolean,
): boolean {
  if (coOwnerSeesVault(role)) return true;
  if (role === 'helper') return helperSeesVault({ helperId, visits, now, clientId, visitWindowLock });
  return false;
}

export function roleManagesHome(role: HouseholdRole): boolean {
  return canManageHousehold(role);
}

export function roleHelperScope(role: HouseholdRole): 'own-visits' | 'household' {
  return helperScope(role);
}

export function helperCanCheckIn(helperId: string, visit: Pick<Visit, 'spId'>): boolean {
  return visit.spId === helperId;
}

export function helperCanSeeIssue(helperId: string, issue: { spId: string }): boolean {
  return issue.spId === helperId;
}

export function roleCanResolveIssue(role: HouseholdRole): boolean {
  return canManageHousehold(role);
}

export function roleCanReviewReimbursement(role: HouseholdRole): boolean {
  return canManageHousehold(role);
}

export function helperSeesReimbursementPay(helperId: string, row: { spId: string }): boolean {
  return row.spId === helperId;
}
