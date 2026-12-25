import { effective } from './packet';
import { providerKinds, providerAllowedForNote, providerMatchesKinds } from './noteCategories';
import type { KbItem, Provider } from './types';

/** Named people win. "All" follows the trade tags. An empty list stays with the owner. Category is a hard gate. */
export function noteAppliesTo(item: KbItem, provider: Provider): boolean {
  if (!providerAllowedForNote(provider, item)) return false;
  const raw = item.providerIds?.filter(Boolean) ?? [];
  const named = raw.filter((id) => id !== 'all');
  if (item.providerIds && item.providerIds.length === 0) return false;
  if (named.length > 0) return named.includes(provider.id);
  const audience = item.audience?.length ? item.audience : effective(item).audience;
  if (audience.includes('all')) return true;
  return providerMatchesKinds(provider, audience);
}

/** Tags follow the people who were chosen, then the saved trade tags, not a fresh guess from the wording. */
export function shareAudience(item: KbItem, providers: Provider[]): KbItem['audience'] {
  const named = (item.providerIds ?? []).filter((id) => id && id !== 'all');
  if (item.providerIds && item.providerIds.length === 0) return [];
  if (named.length > 0) {
    const kinds = [...new Set(providers.filter((provider) => named.includes(provider.id)).flatMap((provider) => providerKinds(provider)))];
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
    const title = (item.title ?? '').trim();
    const body = (item.body ?? '').trim();
    const textKey = `${title.toLowerCase()}\n${body.toLowerCase()}`;
    if (collapseSameText && title && seenText.has(textKey)) continue;
    seenIds.add(item.id);
    if (title) seenText.add(textKey);
    next.push(item);
  }
  return next;
}

export function instructionsFor(items: KbItem[], provider: Provider): KbItem[] {
  return uniqueNotes(items.filter((item) => noteAppliesTo(item, provider)));
}
