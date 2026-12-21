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
}): boolean {
  return vaultVisibleAt({
    role: 'helper',
    helperId: input.helperId,
    visits: input.visits,
    now: input.now,
  });
}

export function ownerPrivateNotes(items: KbItem[]): KbItem[] {
  return items.filter((item) => item.providerIds && item.providerIds.length === 0);
}
