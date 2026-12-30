import { noteGroupForItem, providerKinds } from './noteCategories';
import { kindLabel, type KbItem, type Provider, type SpKind } from './types';

type ProviderPresence = Pick<Provider, 'id' | 'removedAt' | 'leftAt' | 'directoryHidden' | 'active'>;

export function isTask(item: Pick<KbItem, 'category' | 'noteGroup'>): boolean {
  return noteGroupForItem(item) === 'tasks';
}

export function providerIsInHome(provider: ProviderPresence | undefined): boolean {
  return Boolean(provider && !provider.removedAt && !provider.leftAt && !provider.directoryHidden && provider.active !== false);
}

export function assignableProviders(providers: Provider[]): Provider[] {
  return providers.filter(providerIsInHome).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
}

/** Matches household.note_visible_to_provider. The stored type is matched exactly, so a house manager gets no extra view. */
export function taskAppliesTo(item: KbItem, provider: Pick<Provider, 'id' | 'kind' | 'kinds'>): boolean {
  if (item.taskSpId) return item.taskSpId === provider.id;
  return Boolean(item.taskSpKind && providerKinds(provider).includes(item.taskSpKind));
}

export function taskWhy(item: Pick<KbItem, 'taskSpId' | 'taskSpKind'>): string {
  if (item.taskSpId) return 'Only owners and the assigned provider can see this task.';
  if (item.taskSpKind) return `Owners and anyone in this home whose type is ${kindLabel(item.taskSpKind)} can see this task.`;
  return 'Only owners can see this task until it is assigned.';
}

export function taskAssigneeLabel(item: Pick<KbItem, 'taskSpId' | 'taskSpKind'>, providers: Pick<Provider, 'id' | 'name'>[], viewerSpId?: string): string {
  if (item.taskSpId) {
    if (viewerSpId && item.taskSpId === viewerSpId) return 'Assigned to you';
    return providers.find((row) => row.id === item.taskSpId)?.name || '';
  }
  return item.taskSpKind ? `Any ${kindLabel(item.taskSpKind)}` : 'Not assigned';
}

/** A phone with a slow clock still has to pass the version it is replacing. */
export function nextStamp(previous: string | undefined, now: string): string {
  const before = Date.parse(previous ?? '');
  const at = Date.parse(now);
  return Number.isFinite(before) && before >= at ? new Date(before + 1).toISOString() : now;
}

function taskShape(item: KbItem, target: { spId?: string; kind?: SpKind; pastSpId?: string; at?: string }): KbItem {
  const { roomId: _roomId, memberId: _memberId, detail: _detail, ...rest } = item;
  return {
    ...rest,
    category: 'tasks',
    noteGroup: 'tasks',
    audienceMode: 'override',
    audience: target.kind ? [target.kind] : [],
    providerIds: [target.spId || 'all'],
    taskSpId: target.spId || undefined,
    taskSpKind: target.kind,
    taskPastSpId: target.spId ? undefined : target.pastSpId,
    taskAssignedAt: target.at,
  };
}

export function assignTask(item: KbItem, provider: Pick<Provider, 'id' | 'kind'>, now = new Date().toISOString()): KbItem {
  if (item.taskSpId === provider.id) return item;
  return taskShape(item, { spId: provider.id, kind: provider.kind, at: nextStamp(item.taskAssignedAt, now) });
}

/** Files a task under its stored type once its provider is out of the home. */
export function settleTask(item: KbItem, providers: ProviderPresence[], now = new Date().toISOString()): KbItem {
  if (!isTask(item) || !item.taskSpId) return item;
  const provider = providers.find((row) => row.id === item.taskSpId);
  if (!provider || providerIsInHome(provider)) return item;
  return taskShape(item, { kind: item.taskSpKind, pastSpId: item.taskSpId, at: nextStamp(item.taskAssignedAt, now) });
}

export function settleTasks(items: KbItem[], providers: ProviderPresence[], now?: string): KbItem[] {
  return items.map((item) => settleTask(item, providers, now));
}

function openFirst(a: KbItem, b: KbItem): number {
  return Number(Boolean(a.taskDoneAt)) - Number(Boolean(b.taskDoneAt)) || b.createdAt.localeCompare(a.createdAt);
}

/** Assigned tasks first, then the ones filed under each type. */
export function groupTasks(items: KbItem[]): { assigned: KbItem[]; byKind: { kind?: SpKind; label: string; items: KbItem[] }[] } {
  const tasks = items.filter(isTask).sort(openFirst);
  const byKind = new Map<string, { kind?: SpKind; label: string; items: KbItem[] }>();
  for (const item of tasks) {
    if (item.taskSpId) continue;
    const key = item.taskSpKind ?? '';
    const row = byKind.get(key) ?? { kind: item.taskSpKind, label: item.taskSpKind ? kindLabel(item.taskSpKind) : 'Not assigned', items: [] };
    row.items.push(item);
    byKind.set(key, row);
  }
  return {
    assigned: tasks.filter((item) => item.taskSpId),
    byKind: [...byKind.values()].sort((a, b) => a.label.localeCompare(b.label)),
  };
}

export function taskCountLabel(items: KbItem[]): string {
  const tasks = items.filter(isTask);
  const done = tasks.filter((item) => item.taskDoneAt).length;
  return `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}${done ? ` · ${done} done` : ''}`;
}

/** What the task form edits. An empty spId keeps a moved task under its type. */
export interface TaskDraft {
  title: string;
  body: string;
  spId: string;
  done: boolean;
}

export function draftFromTask(item: Pick<KbItem, 'title' | 'body' | 'taskSpId' | 'taskDoneAt'>): TaskDraft {
  return { title: item.title, body: item.body, spId: item.taskSpId ?? '', done: Boolean(item.taskDoneAt) };
}

export function taskDraftProblem(draft: TaskDraft, base: Pick<KbItem, 'taskSpId' | 'taskSpKind'> | undefined): string {
  if (!draft.title.trim()) return 'Write what needs doing.';
  if (!draft.spId && (!base || base.taskSpId || !base.taskSpKind)) return 'Choose who the task is for.';
  if (new TextEncoder().encode(`${draft.title}\n${draft.body}`).length > 48_000) return 'This task is too long to save. Shorten the details.';
  return '';
}

/** Puts the form on top of the newest copy. The assignment is only touched when this person changed it. */
export function applyTaskDraft(latest: KbItem, draft: TaskDraft, providers: Pick<Provider, 'id' | 'kind'>[], now = new Date().toISOString()): KbItem {
  const provider = draft.spId && draft.spId !== latest.taskSpId ? providers.find((row) => row.id === draft.spId) : undefined;
  const assigned = provider ? assignTask(latest, provider, now) : latest;
  return {
    ...assigned,
    title: draft.title.trim(),
    body: draft.body.trim(),
    taskDoneAt: draft.done ? latest.taskDoneAt ?? now : undefined,
    updatedAt: nextStamp(latest.updatedAt, now),
  };
}

export function taskDraftIsDirty(draft: TaskDraft, base: TaskDraft): boolean {
  return draft.title !== base.title || draft.body !== base.body || draft.spId !== base.spId || draft.done !== base.done;
}

/**
 * Brings a newer copy into an open form. A field this person changed keeps their value, every other field follows the
 * newer copy. `conflict` means both sides changed the same field to different values. A provider leaving is not one:
 * the choice made here is newer than the empty assignment it left behind.
 */
export function mergeTaskDraft(base: TaskDraft, mine: TaskDraft, theirs: TaskDraft): { draft: TaskDraft; conflict: boolean } {
  const clash = <K extends keyof TaskDraft>(key: K) => mine[key] !== base[key] && theirs[key] !== base[key] && theirs[key] !== mine[key];
  const pick = <K extends keyof TaskDraft>(key: K): TaskDraft[K] => (mine[key] !== base[key] ? mine[key] : theirs[key]);
  return {
    draft: { title: pick('title'), body: pick('body'), spId: pick('spId'), done: pick('done') },
    conflict: clash('title') || clash('body') || (clash('spId') && theirs.spId !== ''),
  };
}
