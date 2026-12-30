import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { noteAppliesTo, uniqueNotes } from './homeNotes';
import { normalizeHomeState } from './homeStateGuard';
import { applyProviderView, recordsFromState, stampList } from './household';
import { NOTE_GROUP_KINDS, kindAllowedForGroup } from './noteCategories';
import { noteFromRemotePayload } from './noteConflict';
import { effective, splitPacket } from './packet';
import {
  applyTaskDraft,
  assignTask,
  draftFromTask,
  groupTasks,
  mergeTaskDraft,
  settleTask,
  taskAssigneeLabel,
  taskCountLabel,
  taskDraftProblem,
} from './tasks';
import { NOTE_CATEGORIES, type KbItem, type Provider, type SpKind } from './types';
import { homeTasksFromUnknown } from './useProviderTasks';

const NOW = '2026-12-30T12:00:00.000Z';
const LATER = '2026-12-30T13:00:00.000Z';

function provider(id: string, kind: SpKind, extra: Partial<Provider> = {}): Provider {
  return {
    id, name: id, kind, service: kind, bio: '', rate: 0, durationMin: 60, venmo: '', zelle: '', phone: '',
    active: true, bookable: true, color: '#165B33', slotTemplates: [], ...extra,
  };
}

const blank: KbItem = {
  id: 'task-1', title: 'Dry cleaning', body: '', category: 'tasks', noteGroup: 'tasks', audienceMode: 'override',
  audience: [], providerIds: ['all'], images: [], createdAt: NOW, updatedAt: NOW,
};
const ana = provider('ana', 'cleaner');
const ben = provider('ben', 'piano_teacher');
const task = assignTask(blank, ana, NOW);

describe('who can see a task', () => {
  it('stores the provider, their type, and the matching sharing fields', () => {
    expect(task).toMatchObject({
      taskSpId: 'ana', taskSpKind: 'cleaner', taskAssignedAt: NOW, providerIds: ['ana'], audience: ['cleaner'], audienceMode: 'override',
    });
  });

  it('shows an assigned task to that provider only, whatever their type or anyone else’s', () => {
    expect(noteAppliesTo(task, ana)).toBe(true);
    expect(noteAppliesTo(task, provider('other', 'cleaner'))).toBe(false);
    expect(noteAppliesTo(task, provider('manager', 'house_manager'))).toBe(false);
    expect(noteAppliesTo(assignTask(blank, ben, NOW), ben)).toBe(true);
  });

  it('moves under the stored type when the provider is removed, for current and future providers of it', () => {
    const moved = settleTask(task, [provider('ana', 'babysitter', { removedAt: LATER, active: false })], LATER);
    expect(moved).toMatchObject({ taskSpKind: 'cleaner', taskPastSpId: 'ana', taskAssignedAt: LATER, providerIds: ['all'], audience: ['cleaner'] });
    expect(moved.taskSpId).toBeUndefined();
    expect(noteAppliesTo(moved, provider('new', 'cleaner'))).toBe(true);
    expect(noteAppliesTo(moved, provider('two', 'babysitter', { kinds: ['babysitter', 'cleaner'] }))).toBe(true);
    expect(noteAppliesTo(moved, ben)).toBe(false);
    expect(noteAppliesTo(moved, provider('manager', 'house_manager'))).toBe(false);
  });

  it('leaves a task alone while its provider is active or not loaded', () => {
    expect(settleTask(task, [ana], LATER)).toBe(task);
    expect(settleTask(task, [], LATER)).toBe(task);
  });

  it('opens Tasks to no type as a whole', () => {
    expect(NOTE_GROUP_KINDS.tasks).toEqual([]);
    expect(kindAllowedForGroup('house_manager', 'tasks')).toBe(false);
    expect(NOTE_CATEGORIES.some((row) => (row.id as string) === 'tasks')).toBe(false);
  });

  it('keeps an assigned task out of the packet for its type until it moves', () => {
    expect(splitPacket([task], 'cleaner').specific).toEqual([]);
    const moved = settleTask(task, [provider('ana', 'cleaner', { removedAt: LATER })], LATER);
    expect(splitPacket([moved], 'cleaner').specific.map((row) => row.id)).toEqual(['task-1']);
    expect(effective(moved).audience).toEqual(['cleaner']);
  });

  it('keeps two tasks with the same words', () => {
    expect(uniqueNotes([task, { ...task, id: 'task-2' }], true)).toHaveLength(2);
  });
});

describe('sync', () => {
  it('keeps every task field through a push and a pull', () => {
    const state = { ...emptyHomeState(), items: [{ ...task, taskDoneAt: LATER }] };
    const row = recordsFromState(state, [], NOW).records.find((record) => record.id === 'task-1')!;
    expect(row.payload).toMatchObject({ taskSpId: 'ana', taskSpKind: 'cleaner', taskAssignedAt: NOW, taskDoneAt: LATER });
    expect(noteFromRemotePayload(row.payload, row.id, row.updated_at)).toMatchObject({ taskSpId: 'ana', taskDoneAt: LATER, noteGroup: 'tasks' });
    const local = { ...emptyHomeState(), persona: 'provider' as const, activeSpId: 'ana' };
    expect(applyProviderView(local, [row], ana).items[0]).toMatchObject({ taskSpId: 'ana', taskDoneAt: LATER });
    expect(applyProviderView({ ...local, activeSpId: 'ben' }, [row], ben).items).toEqual([]);
    expect(normalizeHomeState(state).items[0]).toMatchObject({ taskSpId: 'ana', taskSpKind: 'cleaner', taskDoneAt: LATER });
  });

  it('passes the stored version even when this phone’s clock is slow', () => {
    const stored = { ...task, updatedAt: LATER, taskAssignedAt: LATER };
    const next = applyTaskDraft(stored, { ...draftFromTask(stored), title: 'New', spId: 'ben' }, [ana, ben], NOW);
    expect(next.updatedAt! > LATER).toBe(true);
    expect(next.taskAssignedAt! > LATER).toBe(true);
    expect(stampList([stored], [next], NOW)[0].updatedAt).toBe(next.updatedAt);
  });

  it('does not touch the assignment when only the text changed', () => {
    const next = applyTaskDraft(task, { ...draftFromTask(task), title: 'New' }, [ana, ben], LATER);
    expect(next).toMatchObject({ title: 'New', taskSpId: 'ana', taskAssignedAt: NOW });
  });
});

describe('two people editing one task', () => {
  const base = draftFromTask(task);

  it('joins edits to different fields', () => {
    const merged = mergeTaskDraft(base, { ...base, body: 'Ticket 14' }, { ...base, title: 'Coats', done: true });
    expect(merged).toEqual({ draft: { title: 'Coats', body: 'Ticket 14', spId: 'ana', done: true }, conflict: false });
  });

  it('asks when both changed the same field', () => {
    expect(mergeTaskDraft(base, { ...base, title: 'A' }, { ...base, title: 'B' })).toMatchObject({ draft: { title: 'A' }, conflict: true });
    expect(mergeTaskDraft(base, { ...base, title: 'A' }, { ...base, title: 'A' }).conflict).toBe(false);
  });

  it('keeps the text typed while the provider was being removed, and follows the move', () => {
    const merged = mergeTaskDraft(base, { ...base, title: 'Typed' }, { ...base, spId: '' });
    expect(merged).toEqual({ draft: { ...base, title: 'Typed', spId: '' }, conflict: false });
  });
});

describe('labels and checks', () => {
  it('counts tasks and names who each one is for', () => {
    const moved = settleTask({ ...task, id: 'task-2', taskDoneAt: NOW }, [provider('ana', 'cleaner', { removedAt: LATER })]);
    expect(taskCountLabel([task])).toBe('1 task');
    expect(taskCountLabel([task, moved])).toBe('2 tasks · 1 done');
    expect(taskAssigneeLabel(task, [ana])).toBe('ana');
    expect(taskAssigneeLabel(task, [])).toBe('');
    expect(taskAssigneeLabel(task, [ana], 'ana')).toBe('Assigned to you');
    expect(taskAssigneeLabel(moved, [])).toBe('Any Cleaner');
    const groups = groupTasks([task, moved]);
    expect(groups.assigned.map((row) => row.id)).toEqual(['task-1']);
    expect(groups.byKind.map((row) => [row.label, row.items.length])).toEqual([['Cleaner', 1]]);
  });

  it('needs words and a provider, and lets a moved task keep its type', () => {
    expect(taskDraftProblem({ title: ' ', body: '', spId: 'ana', done: false }, undefined)).toBe('Write what needs doing.');
    expect(taskDraftProblem({ title: 'A', body: '', spId: '', done: false }, undefined)).toBe('Choose who the task is for.');
    expect(taskDraftProblem({ title: 'A', body: '', spId: '', done: false }, { taskSpKind: 'cleaner' })).toBe('');
  });

  it('reads the across-homes result and ignores anything malformed', () => {
    const homes = homeTasksFromUnknown([
      { home_id: 'h1', home_name: 'Oak', home_address: '1 Oak St', sp_id: 'ana', providers: [{ id: 'lake-ana', name: 'Ana at the lake' }], tasks: [{ id: 'task-1', payload: task, updated_at: NOW, assignee_label: 'Assigned to you' }, { id: 'x', payload: null }] },
      { home_name: 'No id' },
      null,
    ]);
    expect(homes).toHaveLength(1);
    expect(homes[0].tasks.map((row) => row.item.taskSpId)).toEqual(['ana']);
    expect(homes[0].tasks.map((row) => row.assigneeLabel)).toEqual(['Assigned to you']);
    expect(homes[0]).not.toHaveProperty('providers');
    expect(homeTasksFromUnknown(null)).toEqual([]);
  });
});

describe('task migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261230120000_task_category.sql', import.meta.url), 'utf8');

  it('takes the home lock before it touches records on every removal path', () => {
    const body = (name: string) => sql.slice(sql.indexOf(`create or replace function household.${name}(`)).split('$function$')[1];
    for (const name of ['recategorize_provider_tasks', 'drop_provider_home_access']) {
      const text = body(name);
      const lock = text.indexOf('household.lock_home_for_event_decision(p_home_id)');
      expect(lock).toBeGreaterThan(-1);
      expect(text.slice(0, lock)).not.toMatch(/\b(update|delete from|insert into)\b/);
    }
    expect(sql).toContain("execute replace(\n    v_def,");
  });

  it('keeps helper functions private and opens only the provider list', () => {
    for (const name of ['task_payload(jsonb, text, text, text, text)', 'recategorize_provider_tasks(uuid, text)', 'guard_task_record()']) {
      expect(sql).toContain(`revoke all on function household.${name} from public, anon, authenticated;`);
    }
    expect(sql).toContain('revoke all on function public.provider_tasks_across_homes() from public, anon;');
    expect(sql).not.toMatch(/grant (all|insert|update|delete)/i);
  });

  it('assigns a task only to a provider who currently has home access', () => {
    const access = readFileSync(new URL('../../supabase/migrations/20261230140000_task_assignee_access.sql', import.meta.url), 'utf8');
    expect(access).toContain('household.provider_has_home_access');
    expect(access).toContain('A rejected assignment keeps the type this task already had.');
    expect(access).toContain('household.provider_memberships');
    expect(access).toContain('provider_access_revocations_move_tasks');
    expect(access).toContain('create or replace function public.home_task_assignees(p_home_id uuid)');
    expect(access).toContain('grant execute on function public.home_task_assignees(uuid) to authenticated, service_role;');
    const privacy = readFileSync(new URL('../../supabase/migrations/20261230160000_task_cross_home_privacy.sql', import.meta.url), 'utf8');
    expect(privacy).toContain("'assignee_label'");
    expect(privacy).toContain('Assigned to you');
    expect(privacy).not.toContain("'providers'");
    expect(privacy).toContain("r.payload - 'taskPastSpId' - 'taskSpId'");
  });
});
