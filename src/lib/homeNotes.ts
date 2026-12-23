import { effective } from './packet';
import type { KbItem, Provider } from './types';

/** Named people win. "All" follows the trade tags. An empty list stays with the owner. */
export function noteAppliesTo(item: KbItem, provider: Provider): boolean {
  const raw = item.providerIds?.filter(Boolean) ?? [];
  const named = raw.filter((id) => id !== 'all');
  if (item.providerIds && item.providerIds.length === 0) return false;
  if (named.length > 0) return named.includes(provider.id);
  const audience = item.audience?.length ? item.audience : effective(item).audience;
  return audience.includes('all') || audience.includes(provider.kind);
}

/** Tags follow the people who were chosen, then the saved trade tags, not a fresh guess from the wording. */
export function shareAudience(item: KbItem, providers: Provider[]): KbItem['audience'] {
  const named = (item.providerIds ?? []).filter((id) => id && id !== 'all');
  if (item.providerIds && item.providerIds.length === 0) return [];
  if (named.length > 0) {
    const kinds = [...new Set(providers.filter((provider) => named.includes(provider.id)).map((provider) => provider.kind))];
    if (kinds.length) return kinds;
  }
  if (item.audience?.length) return item.audience.includes('all') ? ['all'] : item.audience;
  return effective(item).audience;
}

export function handoffBody(item: KbItem): string {
  return item.body;
}

export function uniqueNotes(items: KbItem[], collapseSameText = false): KbItem[] {
  const seenIds = new Set<string>();
  const seenText = new Set<string>();
  const next: KbItem[] = [];
  for (const item of items) {
    if (seenIds.has(item.id)) continue;
    const textKey = `${item.title.trim().toLowerCase()}\n${item.body.trim().toLowerCase()}`;
    if (collapseSameText && item.title.trim() && seenText.has(textKey)) continue;
    seenIds.add(item.id);
    if (item.title.trim()) seenText.add(textKey);
    next.push(item);
  }
  return next;
}

export function instructionsFor(items: KbItem[], provider: Provider): KbItem[] {
  return uniqueNotes(items.filter((item) => noteAppliesTo(item, provider)));
}
