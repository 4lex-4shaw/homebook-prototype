import { effective } from './packet';
import { houseManagerSeesSharedNote, providerKinds, providerAllowedForNote, providerMatchesKinds } from './noteCategories';
import type { KbItem, Provider } from './types';
import type { RoomGuide } from './rooms';
import type { HouseholdMember } from './v3State';
import { isUserHomeNote } from './myHome';
import { isTask, taskAppliesTo } from './tasks';

/** Named people win. "All" follows the trade tags. An empty list stays with the owner. Category is a hard gate. A house manager is a cleaner who also covers family and pets, not a senior viewer. */
export function noteAppliesTo(item: KbItem, provider: Provider): boolean {
  if (isTask(item)) return taskAppliesTo(item, provider);
  if (item.providerIds && item.providerIds.length === 0) return false;
  const raw = item.providerIds?.filter(Boolean) ?? [];
  const named = raw.filter((id) => id !== 'all');
  const manager = providerKinds(provider).includes('house_manager');
  if (named.length > 0) {
    if (!named.includes(provider.id)) return false;
    if (manager) return true;
    return providerAllowedForNote(provider, item);
  }
  if (manager) {
    const shared = { ...item, audience: item.audience?.length ? item.audience : effective(item).audience };
    if (houseManagerSeesSharedNote(shared)) return true;
  }
  if (!providerAllowedForNote(provider, item)) return false;
  const audience = item.audience?.length ? item.audience : effective(item).audience;
  if (audience.includes('all')) return true;
  return providerMatchesKinds(provider, audience);
}

/** Auto notes stay on trade tags so a provider added later still sees them. */
export function noteForFutureProviders(item: KbItem): KbItem {
  if (item.providerIds && item.providerIds.length === 0) return item;
  if (item.audienceMode === 'override') return item;
  return { ...item, providerIds: ['all'] };
}

export function userHomeNotes(items: KbItem[]): KbItem[] {
  return items.filter((item) => isUserHomeNote(item));
}

export function noteBelongsToRoom(item: Pick<KbItem, 'id' | 'detail' | 'roomId' | 'memberId'>, room: Pick<RoomGuide, 'id' | 'label'>): boolean {
  if (!isUserHomeNote(item)) return false;
  if (item.memberId) return false;
  if (item.roomId) return item.roomId === room.id;
  const detail = item.detail?.trim().toLowerCase();
  return Boolean(detail && detail === room.label.trim().toLowerCase());
}

export function notesForRoom(items: KbItem[], room: Pick<RoomGuide, 'id' | 'label'>): KbItem[] {
  return userHomeNotes(items).filter((item) => noteBelongsToRoom(item, room));
}

export function notesForMember(items: KbItem[], member: Pick<HouseholdMember, 'id' | 'name'>): KbItem[] {
  return userHomeNotes(items).filter((item) => noteBelongsToMember(item, member));
}

export function noteBelongsToMember(
  item: Pick<KbItem, 'id' | 'detail' | 'roomId' | 'memberId'>,
  member: Pick<HouseholdMember, 'id' | 'name'>,
): boolean {
  if (!isUserHomeNote(item)) return false;
  if (item.roomId) return false;
  if (item.memberId) return item.memberId === member.id;
  const detail = item.detail?.trim().toLowerCase();
  if (!detail) return false;
  const name = member.name.trim().toLowerCase();
  const first = name.split(/\s+/)[0] ?? '';
  return detail === name || detail === first;
}

export function tagNoteScope(
  item: KbItem,
  rooms: Array<Pick<RoomGuide, 'id' | 'label'>>,
  members: Array<Pick<HouseholdMember, 'id' | 'name'>>,
): KbItem {
  if (item.roomId && rooms.some((room) => room.id === item.roomId)) {
    const room = rooms.find((row) => row.id === item.roomId);
    return { ...item, memberId: undefined, detail: item.detail?.trim() || room?.label };
  }
  if (item.memberId && members.some((member) => member.id === item.memberId)) {
    const member = members.find((row) => row.id === item.memberId);
    return { ...item, roomId: undefined, detail: item.detail?.trim() || member?.name };
  }
  const detail = item.detail?.trim().toLowerCase() ?? '';
  if (!detail) return { ...item, roomId: undefined, memberId: undefined };
  const room = rooms.find((row) => row.label.trim().toLowerCase() === detail);
  if (room) return { ...item, roomId: room.id, memberId: undefined };
  const member = members.find((row) => {
    const name = row.name.trim().toLowerCase();
    return name === detail || name.split(/\s+/)[0] === detail;
  });
  if (member) return { ...item, memberId: member.id, roomId: undefined };
  return { ...item, roomId: undefined, memberId: undefined };
}

/** Tags follow the people who were chosen, then the saved trade tags, not a fresh guess from the wording. */
export function shareAudience(item: KbItem, providers: Provider[]): KbItem['audience'] {
  if (isTask(item)) return item.taskSpKind ? [item.taskSpKind] : [];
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
    // Two tasks can share a title and still be two jobs.
    const collapses = collapseSameText && Boolean(title) && !isTask(item);
    if (collapses && seenText.has(textKey)) continue;
    seenIds.add(item.id);
    if (collapses) seenText.add(textKey);
    next.push(item);
  }
  return next;
}

export function instructionsFor(items: KbItem[], provider: Provider): KbItem[] {
  return uniqueNotes(items.filter((item) => noteAppliesTo(item, provider)));
}
