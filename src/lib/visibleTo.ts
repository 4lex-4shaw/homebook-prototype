import { classify } from './classify';
import { itemText } from './packet';
import { allowedAudienceForGroup, noteGroupForItem, providerKinds, providerMatchesKinds } from './noteCategories';
import type { Audience, KbItem, Provider } from './types';
import { noteAppliesTo } from './homeNotes';

export type VisibleToMode = 'everyone' | 'only-me' | 'named';

export interface VisibleToValue {
  mode: VisibleToMode;
  providerIds: string[];
  audience: Audience[];
  audienceMode: 'auto' | 'override';
}

export function suggestVisibleTo(item: Pick<KbItem, 'category' | 'title' | 'body' | 'images' | 'noteGroup'>, providers: Provider[]): VisibleToValue {
  const group = noteGroupForItem(item);
  const guessed = classify(item.category, itemText(item as KbItem));
  const audience = guessed.audience.length ? guessed.audience : allowedAudienceForGroup(group);
  const named = providers
    .filter((provider) => !provider.removedAt && providerMatchesKinds(provider, audience))
    .map((provider) => provider.id);
  return {
    mode: named.length ? 'named' : 'everyone',
    providerIds: named.length ? named : ['all'],
    audience,
    audienceMode: 'auto',
  };
}

export function visibleToFromItem(item: KbItem, providers: Provider[]): VisibleToValue {
  const ids = item.providerIds?.filter(Boolean) ?? [];
  if (item.providerIds && ids.length === 0) {
    return { mode: 'only-me', providerIds: [], audience: [], audienceMode: item.audienceMode };
  }
  if (!item.providerIds || ids.includes('all')) {
    if (item.audienceMode === 'auto') return suggestVisibleTo(item, providers);
    if (item.audience.includes('all') || item.audience.length === 0) {
      return { mode: 'everyone', providerIds: ['all'], audience: ['all'], audienceMode: item.audienceMode };
    }
    const named = providers.filter((provider) => !provider.removedAt && providerMatchesKinds(provider, item.audience)).map((provider) => provider.id);
    return { mode: named.length ? 'named' : 'everyone', providerIds: named.length ? named : ['all'], audience: item.audience, audienceMode: 'override' };
  }
  const named = ids.filter((id) => id !== 'all');
  const kinds = [...new Set(providers.filter((provider) => named.includes(provider.id)).flatMap((provider) => providerKinds(provider)))];
  return { mode: 'named', providerIds: named, audience: kinds.length ? kinds : item.audience, audienceMode: 'override' };
}

export function applyVisibleTo(item: KbItem, value: VisibleToValue): KbItem {
  return {
    ...item,
    providerIds: value.mode === 'only-me' ? [] : value.mode === 'everyone' ? ['all'] : value.providerIds,
    audience: value.mode === 'only-me' ? [] : value.audience,
    audienceMode: value.audienceMode,
  };
}

export function previewNotesFor(items: KbItem[], helper: Provider): KbItem[] {
  return items.filter((item) => noteAppliesTo(item, helper));
}
