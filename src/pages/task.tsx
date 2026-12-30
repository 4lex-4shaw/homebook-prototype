import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { onFormKeyDown } from '../components/FormActions';
import { TranslatedText } from '../components/TranslatedText';
import { ScreenHeader } from '../components/V3Header';
import { Modal, PageHeader, useToast } from '../components/ui';
import { pullLatestHomeRecords } from '../lib/homePull';
import { homeIdFilter, watchHomeTables } from '../lib/homeRealtime';
import { useHousehold } from '../lib/householdContext';
import { NOTE_GROUPS } from '../lib/noteCategories';
import { noteFromRemotePayload, noteStamp } from '../lib/noteConflict';
import { readMeta } from '../lib/householdCache';
import { liveSharedHome, pushSharedHomeNow } from '../lib/sharedPhoto';
import { supabase } from '../lib/supabaseClient';
import { STORAGE_FULL_COPY } from '../lib/storageWrite';
import { useStore } from '../lib/store';
import { markSubmit } from '../lib/tap';
import {
  applyTaskDraft,
  assignableProviders,
  draftFromTask,
  mergeTaskDraft,
  settleTask,
  taskAppliesTo,
  taskAssigneeLabel,
  taskDraftIsDirty,
  taskDraftProblem,
  taskWhy,
  type TaskDraft,
} from '../lib/tasks';
import { formatDayTime, uid } from '../lib/time';
import { helperLanguageFor } from '../lib/translate';
import { kindLabel, type KbItem } from '../lib/types';
import { useOverlayStep } from '../lib/useFlowStep';
import { useUnsavedGuard } from '../lib/useUnsavedGuard';
import type { CarriedText } from './knowledge';

const EMPTY: TaskDraft = { title: '', body: '', spId: '', done: false };

function newTask(id: string): KbItem {
  return {
    id,
    title: '',
    body: '',
    category: 'tasks',
    noteGroup: 'tasks',
    audienceMode: 'override',
    audience: [],
    providerIds: ['all'],
    images: [],
    createdAt: new Date().toISOString(),
  };
}

export function TaskPage({ id }: { id?: string }) {
  const { state } = useStore();
  if (state.persona === 'provider') return <ProviderTask id={id} />;
  return <TaskForm id={id} />;
}

function ProviderTask({ id }: { id?: string }) {
  const { state } = useStore();
  const viewer = state.providers.find((row) => row.id === state.activeSpId);
  const task = state.items.find((item) => item.id === id);
  if (!id) return <PageHeader title="Only an owner can add a task" lede="Tasks an owner assigns to you show up here and on Today." back={{ to: '/house', label: 'Homebook' }} />;
  if (!task || !viewer || !taskAppliesTo(task, viewer)) {
    return <PageHeader title="This task is no longer shared with you" lede="An owner changed who it is for, or deleted it." back={{ to: '/house', label: 'Homebook' }} />;
  }
  const language = helperLanguageFor(state.activeSpId, viewer.language);
  return (
    <div className="stack-lg" data-testid="task-view">
      <ScreenHeader title={task.title} sub="Homebook › Tasks" backTo="/house" />
      <article className="card stack">
        {language !== 'en' ? <TranslatedText text={task.title} to={language} as="h2" /> : null}
        {task.body ? <TranslatedText text={task.body} to={language} /> : <p className="muted" style={{ margin: 0 }}>No extra details.</p>}
        <div className="cluster">
          <span className="chip">{taskAssigneeLabel(task, state.providers, viewer.id)}</span>
          <span className="chip" data-testid="task-status">{task.taskDoneAt ? 'Done' : 'To do'}</span>
        </div>
        <p className="faint" style={{ margin: 0 }}>Only an owner can change this task or mark it done.</p>
      </article>
      <p className="faint">Added {formatDayTime(task.createdAt)}</p>
    </div>
  );
}

function TaskForm({ id }: { id?: string }) {
  const { state, saveItem, deleteItem } = useStore();
  const { demo } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  const carried = useLocation().state as CarriedText | null;
  const isNew = !id;
  const [newId] = useState(() => uid('kb'));
  const stored = state.items.find((item) => item.id === id);
  const existing = useMemo(() => (stored ? settleTask(stored, state.providers) : undefined), [stored, state.providers]);
  const [draft, setDraft] = useState<TaskDraft>(() => (
    existing ? draftFromTask(existing) : { ...EMPTY, title: carried?.title ?? '', body: carried?.body ?? '' }
  ));
  const [base, setBase] = useState<TaskDraft>(() => (existing ? draftFromTask(existing) : EMPTY));
  const [newer, setNewer] = useState<TaskDraft | null>(null);
  const [problem, setProblem] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  useOverlayStep(confirmDelete ? 'delete-task' : null);

  const listed = assignableProviders(state.providers);
  const shared = !demo && liveSharedHome();
  const [accessIds, setAccessIds] = useState<string[] | null>(shared ? null : listed.map((row) => row.id));
  const [accessError, setAccessError] = useState('');
  const [accessTick, setAccessTick] = useState(0);
  const loadAssignees = () => setAccessTick((tick) => tick + 1);
  useEffect(() => {
    if (!shared) {
      setAccessIds(listed.map((row) => row.id));
      setAccessError('');
      return;
    }
    const homeId = readMeta()?.homeId;
    if (!homeId) {
      setAccessError('This home is not open, so the provider list could not be loaded.');
      return;
    }
    let stop = false;
    const load = () => {
      setAccessError('');
      void supabase.rpc('home_task_assignees', { p_home_id: homeId }).then(({ data, error }) => {
        if (stop) return;
        if (error || !Array.isArray(data)) {
          setAccessError(error?.message || 'The provider list could not be loaded.');
          return;
        }
        setAccessError('');
        setAccessIds(data.filter((id): id is string => typeof id === 'string'));
      });
    };
    load();
    const watch = watchHomeTables(`task-assignees-${homeId}`, [
      { table: 'memberships', filter: homeIdFilter(homeId) },
      { table: 'provider_memberships', filter: homeIdFilter(homeId) },
      { table: 'records', filter: homeIdFilter(homeId) },
    ], load);
    return () => {
      stop = true;
      watch.unsubscribe();
    };
  }, [shared, accessTick, listed.map((row) => row.id).join(',')]);
  const providers = accessIds ? listed.filter((row) => accessIds.includes(row.id)) : [];
  const gone = !isNew && !existing;
  const dirty = taskDraftIsDirty(draft, base);
  useUnsavedGuard(dirty && !gone ? 'This task is not saved. Leave without saving?' : '');

  const edit = (patch: Partial<TaskDraft>) => {
    setProblem('');
    setDraft({ ...draft, ...patch });
  };
  const takeNewer = (theirs: TaskDraft) => {
    const merged = mergeTaskDraft(base, draft, theirs);
    setBase(theirs);
    setDraft(merged.draft);
    if (merged.conflict) setNewer(theirs);
    return merged;
  };

  useEffect(() => {
    if (!existing || saving.current) return;
    const theirs = draftFromTask(existing);
    if (taskDraftIsDirty(theirs, base)) takeNewer(theirs);
    // Only a new copy of the task starts a merge. Typing must not.
  }, [existing?.updatedAt, existing?.taskSpId, busy]);

  useEffect(() => {
    if (!draft.spId || draft.spId === base.spId || providers.some((row) => row.id === draft.spId)) return;
    const name = state.providers.find((row) => row.id === draft.spId)?.name ?? 'That provider';
    setDraft({ ...draft, spId: base.spId });
    setProblem(`${name} is no longer in this home. Choose someone else.`);
  }, [draft, base.spId, providers, state.providers]);

  if (gone) {
    return (
      <div className="stack-lg">
        <PageHeader title="This task was deleted" lede={demo ? 'It is no longer in this demo.' : 'Another owner or device deleted it.'} back={{ to: '/house', label: 'Homebook' }} />
        {dirty ? (
          <section className="card stack" data-testid="task-deleted-draft">
            <strong>What you typed</strong>
            <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{[draft.title, draft.body].filter(Boolean).join('\n')}</p>
            <button type="button" className="btn" onClick={() => navigate('/knowledge/new?group=tasks', { state: { title: draft.title, body: draft.body } satisfies CarriedText })}>
              Start a new task with this
            </button>
          </section>
        ) : null}
      </div>
    );
  }

  const save = async (next: TaskDraft): Promise<boolean> => {
    if (saving.current) return false;
    const reason = taskDraftProblem(next, existing);
    setProblem(reason);
    if (reason) return false;
    saving.current = true;
    setBusy(true);
    try {
      let latest = stored ?? newTask(newId);
      let final = next;
      if (!isNew) {
        const row = (await pullLatestHomeRecords())?.find((record) => record.kind === 'note' && record.id === id);
        if (row?.deleted_at) {
          setProblem('This task was deleted on another device. Copy anything you need before you leave.');
          return false;
        }
        const remote = row ? noteFromRemotePayload(row.payload, row.id, row.updated_at) : null;
        if (remote && noteStamp(remote) >= noteStamp(latest)) latest = remote;
        const theirs = draftFromTask(settleTask(latest, state.providers));
        const merged = mergeTaskDraft(base, next, theirs);
        setBase(theirs);
        final = merged.draft;
        if (merged.conflict) {
          setDraft(merged.draft);
          setNewer(theirs);
          return false;
        }
      }
      const item = applyTaskDraft(latest, final, state.providers);
      if (!saveItem(item)) {
        setProblem(STORAGE_FULL_COPY);
        return false;
      }
      const saved = draftFromTask(settleTask(item, state.providers));
      setDraft(saved);
      setBase(saved);
      setNewer(null);
      let reached = true;
      if (liveSharedHome()) {
        const items = state.items.some((row) => row.id === item.id)
          ? state.items.map((row) => (row.id === item.id ? item : row))
          : [item, ...state.items];
        await pushSharedHomeNow({ ...state, items }).catch(() => {
          reached = false;
        });
      }
      toast(reached ? 'Task saved' : 'Saved on this device. It will reach the shared home when you are back online.');
      if (isNew) navigate('/house');
      return true;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const movedKind = existing && !existing.taskSpId ? existing.taskSpKind : undefined;
  const chosen = providers.find((row) => row.id === draft.spId);
  const seenBy = chosen
    ? `Only owners and ${chosen.name} can see this task.`
    : existing && !draft.spId
      ? taskWhy(existing)
      : 'Only owners and the provider you choose can see this task.';

  if (accessError) {
    return (
      <div className="stack-lg" data-testid="task-assignee-error">
        <ScreenHeader title={isNew ? 'New Task' : 'Task'} sub="Homebook › Tasks" backTo="/house" />
        <section className="card stack">
          <strong>The provider list did not load</strong>
          <p className="notice notice-bad" role="alert" style={{ margin: 0 }}>{accessError}</p>
          <button type="button" className="btn" onClick={loadAssignees}>Try again</button>
        </section>
      </div>
    );
  }

  if (isNew && accessIds && providers.length === 0) {
    return (
      <div className="stack-lg" data-testid="task-needs-provider">
        <ScreenHeader title="New Task" sub="Homebook › Tasks" backTo="/house" />
        <section className="card stack">
          <strong>{listed.length ? 'No provider has access yet' : 'Add a provider first'}</strong>
          <p className="muted" style={{ margin: 0 }}>{listed.length ? 'A task can be assigned only to a provider who currently has access to this home.' : 'A task is assigned to one provider in this home, and there are none yet.'}</p>
          <Link className="btn" to="/providers/new">Add Provider</Link>
        </section>
      </div>
    );
  }

  return (
    <div className="stack-lg" data-testid={isNew ? 'task-composer' : 'task-editor'}>
      <ScreenHeader
        title={isNew ? 'New Task' : base.title || 'Task'}
        sub="Homebook › Tasks"
        backTo="/house"
        right={<button type="button" className="hb-pill note-save" disabled={busy} onClick={() => void save(draft)}>Save</button>}
      />
      {newer ? (
        <section className="notice stack" data-testid="task-conflict" role="status">
          <strong>This task changed on another device</strong>
          <span>Your version is still in the form. Save again to keep it, or use the newer one:</span>
          <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }} data-testid="task-conflict-newer">
            {[newer.title, newer.body, newer.spId ? `For ${state.providers.find((row) => row.id === newer.spId)?.name ?? 'another provider'}` : ''].filter(Boolean).join('\n')}
          </span>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => { setDraft(newer); setBase(newer); setNewer(null); }}>
            Use the newer version
          </button>
        </section>
      ) : null}
      <form
        className="card stack"
        onKeyDown={onFormKeyDown}
        onSubmit={(event) => {
          event.preventDefault();
          void save(draft).then((ok) => markSubmit(event, ok ? 'success' : 'error'));
        }}
      >
        {isNew ? (
          <fieldset className="note-category-fieldset">
            <legend className="field-label">Category</legend>
            <div className="cluster" role="radiogroup" aria-label="Category">
              {NOTE_GROUPS.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  role="radio"
                  aria-checked={group.id === 'tasks'}
                  className={`hb-pill${group.id === 'tasks' ? ' hb-pill-dark' : ''}`}
                  data-testid={`note-group-${group.id}`}
                  onClick={() => {
                    if (group.id !== 'tasks') navigate(`/knowledge/new?group=${group.id}`, { replace: true, state: { title: draft.title, body: draft.body } satisfies CarriedText });
                  }}
                >
                  {group.label}
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}
        <label className="field">
          <span className="field-label">Task</span>
          <input
            value={draft.title}
            onChange={(event) => edit({ title: event.target.value })}
            placeholder="Take the winter coats to the dry cleaner"
            aria-label="Task"
          />
        </label>
        <label className="field">
          <span className="field-label">Details (optional)</span>
          <textarea
            value={draft.body}
            onChange={(event) => edit({ body: event.target.value })}
            placeholder="Anything they need to know"
            aria-label="Details (optional)"
            rows={4}
          />
        </label>
        <label className="field">
          <span className="field-label">Assign to</span>
          <select value={draft.spId} onChange={(event) => edit({ spId: event.target.value })} onFocus={loadAssignees} aria-label="Assign to" data-testid="task-assignee">
            {!base.spId ? <option value="">{movedKind ? `Any ${kindLabel(movedKind)}` : 'Choose a provider'}</option> : null}
            {providers.map((provider) => (
              <option key={provider.id} value={provider.id}>{`${provider.name} · ${kindLabel(provider.kind)}`}</option>
            ))}
          </select>
        </label>
        <p className="muted" style={{ margin: 0 }} data-testid="task-seen-by">{seenBy}</p>
        {problem ? <p className="notice notice-bad" role="alert" style={{ margin: 0 }}>{problem}</p> : null}
        {isNew ? (
          <button type="button" className="btn btn-block" disabled={busy} onClick={() => void save(draft)}>Add Task</button>
        ) : (
          <>
            {dirty ? <button type="button" className="btn btn-block" disabled={busy} onClick={() => void save(draft)}>Save changes</button> : null}
            <button type="button" className={`btn btn-block${dirty ? ' btn-ghost' : ''}`} disabled={busy} data-testid="task-toggle-done" onClick={() => void save({ ...draft, done: !draft.done })}>
              {draft.done ? 'Reopen task' : 'Mark done'}
            </button>
            <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)}>Delete task</button>
          </>
        )}
      </form>
      {existing ? (
        <p className="faint">
          Added {formatDayTime(existing.createdAt)}
          {existing.taskDoneAt ? ` · Done ${formatDayTime(existing.taskDoneAt)}` : ''}
        </p>
      ) : null}
      {confirmDelete && id ? (
        <Modal title="Delete task" onClose={() => setConfirmDelete(false)}>
          <h2>Delete this task?</h2>
          <p className="muted">{demo ? 'You can also restore the whole demo with Reset demo data.' : 'It is removed for every owner and for the provider who can see it.'}</p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                deleteItem(id);
                toast('Task deleted');
                navigate('/house');
              }}
            >
              Delete task
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>Keep it</button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
