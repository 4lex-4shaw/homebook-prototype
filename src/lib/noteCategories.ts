import { CATEGORIES, type Audience, type CategoryId, type KbItem, type Provider, type SpKind } from './types';

export const NOTE_GROUPS = [
  { id: 'rooms_large_items', label: 'Rooms/Large Items' },
  { id: 'family', label: 'Family' },
  { id: 'pets', label: 'Pets' },
  { id: 'tasks', label: 'Tasks' },
] as const;

export type NoteGroupId = (typeof NOTE_GROUPS)[number]['id'];

export const NOTE_GROUP_KINDS: Record<NoteGroupId, SpKind[]> = {
  rooms_large_items: ['cleaner', 'plumber', 'electrician', 'hvac', 'handyman'],
  pets: ['dog_walker', 'pet_sitter', 'babysitter'],
  family: ['teacher', 'piano_teacher', 'music_teacher', 'tutor', 'language_tutor', 'babysitter', 'nurse'],
  // No type can read every task. Each task names its provider or its type. See tasks.ts.
  tasks: [],
};

const TEACHER_KINDS = new Set<SpKind>(['teacher', 'piano_teacher', 'music_teacher']);
const TUTOR_KINDS = new Set<SpKind>(['tutor', 'language_tutor']);

/** House managers are cleaners who also cover errands, family, and pets. They are not senior to other providers. */
export const HOUSE_MANAGER_DOMAIN_KINDS: SpKind[] = [
  'house_manager',
  'cleaner',
  'dog_walker',
  'pet_sitter',
  'babysitter',
  'teacher',
  'nurse',
];

export function isNoteGroupId(value: unknown): value is NoteGroupId {
  return value === 'rooms_large_items' || value === 'family' || value === 'pets' || value === 'tasks';
}

export function noteGroupMeta(id: NoteGroupId) {
  return NOTE_GROUPS.find((group) => group.id === id) ?? NOTE_GROUPS[0];
}

/** Pets and Family stay themselves. Rooms, furniture, and every older room category merge into Rooms/Large Items. */
export function noteGroupForCategory(category: CategoryId | string | undefined): NoteGroupId {
  if (category === 'pets') return 'pets';
  if (category === 'family') return 'family';
  if (category === 'tasks') return 'tasks';
  return 'rooms_large_items';
}

export function noteGroupForItem(item: Pick<KbItem, 'category' | 'noteGroup'>): NoteGroupId {
  if (isNoteGroupId(item.noteGroup)) return item.noteGroup;
  return noteGroupForCategory(item.category);
}

export function categoryForNoteGroup(group: NoteGroupId, current?: CategoryId): CategoryId {
  if (group === 'pets') return 'pets';
  if (group === 'family') return 'family';
  if (group === 'tasks') return 'tasks';
  if (current && noteGroupForCategory(current) === 'rooms_large_items' && current !== 'pets' && current !== 'family') {
    return current === 'general' ? 'rooms_large_items' : current;
  }
  return 'rooms_large_items';
}

export function allowedKindsForGroup(group: NoteGroupId): SpKind[] {
  return [...NOTE_GROUP_KINDS[group]];
}

export function allowedAudienceForGroup(group: NoteGroupId): Audience[] {
  return allowedKindsForGroup(group);
}

export function kindAllowedForGroup(kind: SpKind | string | undefined, group: NoteGroupId): boolean {
  if (!kind) return false;
  if (kind === 'house_manager') return group === 'rooms_large_items' || group === 'family' || group === 'pets';
  return NOTE_GROUP_KINDS[group].includes(kind as SpKind);
}

export function houseManagerAudienceMatches(audience: readonly string[] | undefined): boolean {
  const tags = (audience ?? []).filter(Boolean);
  if (tags.includes('all')) return true;
  return tags.some((kind) => HOUSE_MANAGER_DOMAIN_KINDS.includes(kind as SpKind));
}

export function houseManagerSeesSharedNote(item: Pick<KbItem, 'audience' | 'category' | 'noteGroup'>): boolean {
  const audience = item.audience?.length ? item.audience : [];
  if (!audience.length) return kindAllowedForGroup('house_manager', noteGroupForItem(item));
  return houseManagerAudienceMatches(audience);
}

export function providerKinds(provider: Pick<Provider, 'kind' | 'kinds'>): SpKind[] {
  const listed = Array.isArray(provider.kinds) ? provider.kinds.filter((kind): kind is SpKind => Boolean(kind)) : [];
  const kinds = listed.length ? listed : provider.kind ? [provider.kind] : [];
  if (provider.kind && !kinds.includes(provider.kind)) kinds.unshift(provider.kind);
  return [...new Set(kinds)];
}

export function providerMatchesKinds(provider: Pick<Provider, 'kind' | 'kinds'>, kinds: readonly string[]): boolean {
  const mine = providerKinds(provider);
  if (mine.some((kind) => kinds.includes(kind))) return true;
  if (mine.includes('house_manager') && houseManagerAudienceMatches(kinds)) return true;
  return false;
}

export function providerAllowedForGroup(provider: Pick<Provider, 'kind' | 'kinds'>, group: NoteGroupId): boolean {
  return providerKinds(provider).some((kind) => kindAllowedForGroup(kind, group));
}

export function providerAllowedForNote(provider: Pick<Provider, 'kind' | 'kinds'>, item: Pick<KbItem, 'category' | 'noteGroup'>): boolean {
  return providerAllowedForGroup(provider, noteGroupForItem(item));
}

export function noteDetailForItem(item: Pick<KbItem, 'category' | 'detail' | 'noteGroup'>): string {
  const typed = item.detail?.trim();
  if (typed) return typed;
  if (isNoteGroupId(item.noteGroup)) return '';
  const category = CATEGORIES.find((row) => row.id === item.category);
  if (!category) return '';
  if (category.id === 'pets' || category.id === 'family' || category.id === 'general' || category.id === 'rooms_large_items' || category.id === 'tasks') return '';
  return category.label;
}

export function notePathLabel(item: Pick<KbItem, 'category' | 'detail' | 'noteGroup'>): string {
  const group = noteGroupMeta(noteGroupForItem(item)).label;
  const detail = noteDetailForItem(item);
  return detail ? `${group} › ${detail}` : group;
}

export function applyNoteCategory(
  item: KbItem,
  group: NoteGroupId,
  detail: string,
): KbItem {
  const trimmed = detail.trim();
  return {
    ...item,
    noteGroup: group,
    detail: trimmed || undefined,
    category: categoryForNoteGroup(group, item.category),
  };
}

export function groupWhy(group: NoteGroupId): string {
  if (group === 'pets') {
    return 'Pets notes go to the dog walker, pet sitter, and babysitter.';
  }
  if (group === 'family') {
    return 'Family notes go to teachers, tutors, the babysitter, and the nurse.';
  }
  if (group === 'tasks') {
    return 'A task goes to the provider it is assigned to.';
  }
  return 'Rooms/Large Items notes go to the cleaner, plumber, electrician, HVAC tech, and handyman.';
}

export function isTeacherKind(kind: SpKind): boolean {
  return TEACHER_KINDS.has(kind);
}

export function isTutorKind(kind: SpKind): boolean {
  return TUTOR_KINDS.has(kind);
}
