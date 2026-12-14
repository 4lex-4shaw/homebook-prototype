import { effective } from './packet';
import type { KbItem, Provider } from './types';

export function noteAppliesTo(item: KbItem, provider: Provider): boolean {
  const ids = item.providerIds?.filter(Boolean) ?? [];
  if (ids.includes('all')) return true;
  if (ids.length > 0) return ids.includes(provider.id);
  const audience = effective(item).audience;
  return audience.includes('all') || audience.includes(provider.kind);
}

export function instructionsFor(items: KbItem[], provider: Provider): KbItem[] {
  return items.filter((item) => noteAppliesTo(item, provider));
}
