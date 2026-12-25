import { busySlotProblem, type ProviderBusySlot } from './providerIdentity';

const cache = new Map<string, ProviderBusySlot[]>();

export function rememberProviderBusySlots(spId: string, slots: ProviderBusySlot[]): void {
  cache.set(spId, slots);
}

export function providerBusySlotsFor(spId: string): ProviderBusySlot[] {
  return cache.get(spId) ?? [];
}

export function clearProviderBusySlots(spId?: string): void {
  if (spId) cache.delete(spId);
  else cache.clear();
}

export function cachedBusySlotProblem(spId: string, start: string, end: string): string | null {
  return busySlotProblem(providerBusySlotsFor(spId), start, end);
}
