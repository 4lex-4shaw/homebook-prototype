import { classify, type Classification } from './classify';
import { noteAppliesTo, uniqueNotes } from './homeNotes';
import { isTask, taskWhy } from './tasks';
import { CATEGORIES, type Audience, type CategoryId, type KbItem, type Provider, type SpKind, type Visit, audienceLabel } from './types';

export function itemText(item: KbItem): string {
  return [item.title, item.body, ...(item.images ?? []).map((image) => image.caption)].filter(Boolean).join('\n');
}

export function effective(item: KbItem): Classification & { mode: 'auto' | 'override' } {
  if (item.providerIds && item.providerIds.length === 0) {
    return {
      audience: [],
      why: 'Only you can see this note.',
      signals: ['Override · only you'],
      mode: 'override',
    };
  }
  if (isTask(item)) {
    return { audience: item.taskSpKind ? [item.taskSpKind] : [], why: taskWhy(item), signals: ['Task'], mode: 'override' };
  }
  const auto = classify(item.category, itemText(item));
  if (item.audienceMode === 'override') {
    const audienceList = Array.isArray(item.audience) ? item.audience : [];
    const audience: Audience[] = audienceList.includes('all') || audienceList.length === 0 ? ['all'] : audienceList;
    return {
      audience,
      why: `You set these tags yourself. The guess was ${audienceLabel(auto.audience)}. ${auto.why}`,
      signals: [...auto.signals, 'Override · chosen by hand'],
      mode: 'override',
    };
  }
  return { ...auto, mode: 'auto' };
}

export function isRelevant(item: KbItem, kind: SpKind): boolean {
  return noteAppliesTo(item, { id: '', name: '', kind } as Provider);
}

export function isRelevantToProvider(item: KbItem, provider: Provider): boolean {
  return noteAppliesTo(item, provider);
}

function byCategory(list: KbItem[]): KbItem[] {
  return [...list].sort((a, b) => {
    const ai = CATEGORIES.findIndex((category) => category.id === a.category);
    const bi = CATEGORIES.findIndex((category) => category.id === b.category);
    return ai - bi || (a.title ?? '').localeCompare(b.title ?? '');
  });
}

export function splitPacket(items: KbItem[], kind: SpKind) {
  return splitPacketForProvider(items, { id: '', name: '', kind } as Provider);
}

export function splitPacketForProvider(items: KbItem[], provider: Provider) {
  const relevant = uniqueNotes(items, true).filter((item) => noteAppliesTo(item, provider));
  return {
    specific: byCategory(relevant.filter((item) => !effective(item).audience.includes('all'))),
    universal: byCategory(relevant.filter((item) => effective(item).audience.includes('all'))),
  };
}

export function themesFor(visits: Visit[], spId: string) {
  const map = new Map<string, { theme: string; count: number; visitIds: string[] }>();
  const dated = visits
    .filter((visit) => visit.spId === spId && visit.feedback)
    .sort((a, b) => +new Date(b.start) - +new Date(a.start));
  for (const visit of dated) {
    for (const theme of visit.feedback?.themes ?? []) {
      const row = map.get(theme) ?? { theme, count: 0, visitIds: [] };
      row.count += 1;
      row.visitIds.push(visit.id);
      map.set(theme, row);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.theme.localeCompare(b.theme));
}

export function averageRating(visits: Visit[], spId: string): number | null {
  const ratings = visits.filter((visit) => visit.spId === spId && visit.feedback).map((visit) => visit.feedback!.rating);
  if (!ratings.length) return null;
  return ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length;
}

const THEME_PATTERNS: [RegExp, string][] = [
  [/under the bed|under bed/i, 'Missed under the bed'],
  [/plant|fiddle/i, 'Great with plants'],
  [/espresso|kitchen/i, 'Careful in the kitchen'],
  [/blind/i, 'Left the place as asked'],
  [/came home|pleased|happy/i, 'Miso came back happy'],
  [/pill|apoquel|saucer/i, 'Forgot the evening pill'],
  [/harness/i, 'Used the harness'],
  [/rush/i, 'Felt rushed'],
  [/wrong amount|past one cup|was sick/i, 'Fed the wrong amount'],
  [/bach|invention/i, 'Patient with the Bach'],
  [/minutes over|ran long|ran about/i, 'Ran long'],
];

export function extractThemes(comment: string): string[] {
  return THEME_PATTERNS.filter(([pattern]) => pattern.test(comment)).map(([, theme]) => theme);
}

export function countPhotos(items: KbItem[]): number {
  return items.reduce((sum, item) => sum + item.images.length, 0);
}

export function countHomePhotos(state: { items: KbItem[]; rooms?: { photo: string; photos?: { src: string }[] }[]; emergency?: { photo?: string }[] }): number {
  const notePhotos = countPhotos(state.items);
  const roomPhotos = (state.rooms ?? []).reduce((sum, room) => {
    const seen = new Set<string>();
    if (room.photo) seen.add(room.photo);
    for (const photo of room.photos ?? []) {
      if (photo.src) seen.add(photo.src);
    }
    return sum + seen.size;
  }, 0);
  const emergencyPhotos = (state.emergency ?? []).filter((row) => row.photo).length;
  return notePhotos + roomPhotos + emergencyPhotos;
}

export function itemsInCategory(items: KbItem[], category: CategoryId): KbItem[] {
  return items.filter((item) => item.category === category);
}
