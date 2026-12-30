import { isTask } from './tasks';
import type { KbItem, SpKind } from './types';

export const NOTE_CONFLICT_COPY = 'This note changed on another device. Review the newer text, then save again.';
export const NOTE_REMOTE_WHILE_TYPING_COPY = 'This note changed on another device. Your typing is still here. Save again after you review the newer text.';

export function noteStamp(item: Pick<KbItem, 'updatedAt' | 'createdAt'> | undefined): string {
  return item?.updatedAt || item?.createdAt || '';
}

export function noteRemoteIsNewer(remoteStamp: string, loadedStamp: string): boolean {
  return Boolean(remoteStamp && loadedStamp && remoteStamp > loadedStamp);
}

export function noteDraftIsDirty(
  draft: Pick<KbItem, 'title' | 'body' | 'images'>,
  baseline: Pick<KbItem, 'title' | 'body' | 'images'> | undefined,
): boolean {
  if (!baseline) return Boolean(draft.title.trim() || draft.body.trim() || draft.images.length);
  if (draft.title !== baseline.title || draft.body !== baseline.body) return true;
  if (draft.images.length !== baseline.images.length) return true;
  return draft.images.some((image, index) => {
    const other = baseline.images[index];
    return !other || image.id !== other.id || image.src !== other.src || image.caption !== other.caption;
  });
}

export function noteFromRemotePayload(payload: Record<string, unknown>, id: string, updatedAt: string): KbItem | null {
  if (typeof payload.title !== 'string' && typeof payload.body !== 'string') return null;
  const text = (key: string) => (typeof payload[key] === 'string' && payload[key] ? payload[key] as string : undefined);
  const note: KbItem = {
    id,
    title: typeof payload.title === 'string' ? payload.title : '',
    body: typeof payload.body === 'string' ? payload.body : '',
    category: (typeof payload.category === 'string' ? payload.category : 'general') as KbItem['category'],
    audienceMode: payload.audienceMode === 'override' ? 'override' : 'auto',
    audience: Array.isArray(payload.audience) ? payload.audience as KbItem['audience'] : ['all'],
    providerIds: Array.isArray(payload.providerIds) ? payload.providerIds as string[] : ['all'],
    images: Array.isArray(payload.images) ? payload.images as KbItem['images'] : [],
    createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : updatedAt,
    updatedAt,
  };
  const noteGroup = payload.noteGroup as KbItem['noteGroup'];
  if (!isTask({ category: note.category, noteGroup })) return note;
  return {
    ...note,
    noteGroup: 'tasks',
    contributedBy: payload.contributedBy as KbItem['contributedBy'],
    source: payload.source as KbItem['source'],
    taskSpId: text('taskSpId'),
    taskSpKind: text('taskSpKind') as SpKind | undefined,
    taskAssignedAt: text('taskAssignedAt'),
    taskPastSpId: text('taskPastSpId'),
    taskDoneAt: text('taskDoneAt'),
  };
}
