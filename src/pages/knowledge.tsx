import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AudienceTags, KbCard, PhotoEditor, itemBody, type PhotoEditorHandle } from '../components/blocks';
import { TaskPage } from './task';
import { isTask } from '../lib/tasks';
import { useUnsavedGuard } from '../lib/useUnsavedGuard';
import { VisibleToSelector } from '../components/VisibleToSelector';
import { onFormKeyDown } from '../components/FormActions';
import { contributedByLine } from '../components/KbSuggestions';
import { useOverlayStep } from '../lib/useFlowStep';
import { Modal, PageHeader, useToast } from '../components/ui';
import { providerById } from '../data/load';
import { classify } from '../lib/classify';
import { effective } from '../lib/packet';
import { speechRecognitionCtor, type BrowserSpeechRecognition } from '../lib/speech';
import { useStore } from '../lib/store';
import { markSubmit } from '../lib/tap';
import { STORAGE_FULL_COPY } from '../lib/storageWrite';
import { useHousehold } from '../lib/householdContext';
import { proposalsWaitingOnHomeowner } from '../lib/kbProposals';
import { formatDayTime, uid } from '../lib/time';
import { CATEGORIES, SP_KINDS, kindLabel, type Audience, type KbItem } from '../lib/types';
import { applyNoteCategory, isNoteGroupId, noteDetailForItem, noteGroupForCategory, noteGroupForItem } from '../lib/noteCategories';
import { NoteCategoryFields } from '../components/NoteCategoryFields';
import { noteAppliesTo, noteForFutureProviders, tagNoteScope, userHomeNotes } from '../lib/homeNotes';
import { TranslatedText } from '../components/TranslatedText';
import { helperLanguageFor } from '../lib/translate';
import { LEAVE_UNSAVED_PHOTO_COPY, noteHasUnsavedPhotos, prepareNoteSave, UNSAVED_PHOTO_COPY } from '../lib/noteSave';
import { NOTE_CONFLICT_COPY, NOTE_REMOTE_WHILE_TYPING_COPY, noteDraftIsDirty, noteFromRemotePayload, noteRemoteIsNewer, noteStamp } from '../lib/noteConflict';
import { pullLatestHomeRecords } from '../lib/homePull';
import { PHOTO_SHARE_SYNC_FAILED, pushSharedHomeNow } from '../lib/sharedPhoto';
import { ScreenHeader } from '../components/V3Header';
import { clearNoteDraft, peekNoteDraft, peekNoteMedia, rememberNoteDraft } from './day1';

export function KnowledgeList({ embedded = false }: { embedded?: boolean }) {
  const { state } = useStore();
  const { demo } = useHousehold();
  const helper = state.persona === 'provider';
  const [params, setParams] = useSearchParams();
  const category = params.get('category') ?? '';
  const kind = params.get('kind') ?? '';
  const [q, setQ] = useState(params.get('q') ?? '');
  const helperProvider = helper ? state.providers.find((row) => row.id === state.activeSpId) : undefined;
  const items = useMemo(() => {
    return userHomeNotes(state.items)
      .filter((item) => (!helper || (helperProvider ? noteAppliesTo(item, helperProvider) : false)))
      .filter((item) => (category ? item.category === category : true))
      .filter((item) => {
        if (!kind) return true;
        const audience = effective(item).audience;
        if (kind === 'all') return audience.includes('all');
        return audience.includes('all') || audience.includes(kind as Audience);
      })
      .filter((item) => {
        const blob = `${item.title} ${item.body}`.toLowerCase();
        return blob.includes(q.trim().toLowerCase());
      })
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [state.items, category, kind, q, helper, helperProvider]);

  return (
    <div className="stack-lg" data-testid={embedded ? 'my-home-notes' : undefined}>
      {embedded ? (
        <div className="split">
          <h2 style={{ margin: 0 }}>Notes</h2>
          {state.persona !== 'provider' ? (
            <div className="cluster">
              <Link to="/knowledge/new" className="btn btn-small">Add an instruction</Link>
              <Link to="/knowledge/proposals" className="btn btn-small btn-ghost">
                Pending{proposalsWaitingOnHomeowner(state.kbProposals).length ? ` (${proposalsWaitingOnHomeowner(state.kbProposals).length})` : ''}
              </Link>
            </div>
          ) : null}
        </div>
      ) : (
      <PageHeader
        kicker="My home"
        title={demo ? 'Everything the apartment knows' : 'My home'}
        lede={demo ? 'Notes follow the kind of work. House rules go to everyone.' : 'Details, photos, and instructions for this home.'}
      >
        {state.persona !== 'provider' ? (
          <>
            <Link to="/knowledge/new" className="btn">
              Add an instruction
            </Link>
            <Link to="/knowledge/proposals" className="btn btn-ghost">
              Pending from providers{proposalsWaitingOnHomeowner(state.kbProposals).length ? ` (${proposalsWaitingOnHomeowner(state.kbProposals).length})` : ''}
            </Link>
          </>
        ) : null}
      </PageHeader>
      )}
      {!demo && state.persona !== 'provider' && state.items.length === 0 ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Add the apartment, then choose who it is for</h2>
          <ol className="stack">
            <li>Write a detail, such as the door code or where the towels are.</li>
            <li>Add a photo.</li>
            <li>Dictate the instruction, or type it.</li>
            <li>Choose one or more providers, or everyone.</li>
          </ol>
          <Link className="btn" to="/knowledge/new">Add the first instruction</Link>
        </section>
      ) : null}
      <div className="cluster">
        <button
          type="button"
          className={`chip-button${category === '' ? ' chip-on' : ''}`}
          aria-pressed={category === ''}
          onClick={() => {
            const next = new URLSearchParams(params);
            next.delete('category');
            setParams(next);
          }}
        >
          All rooms
        </button>
        {CATEGORIES.map((row) => (
          <button
            type="button"
            key={row.id}
            className={`chip-button${category === row.id ? ' chip-on' : ''}`}
            aria-pressed={category === row.id}
            onClick={() => {
              const next = new URLSearchParams(params);
              next.set('category', row.id);
              setParams(next);
            }}
          >
            {row.label}
          </button>
        ))}
      </div>
      <label className="field">
        <span className="field-label">Relevant to</span>
        <select
          value={kind}
          onChange={(event) => {
            const next = new URLSearchParams(params);
            if (event.target.value) next.set('kind', event.target.value);
            else next.delete('kind');
            setParams(next);
          }}
        >
          <option value="">Any note</option>
          <option value="all">All providers only</option>
          {SP_KINDS.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
      </label>
      <input
        className="inline-input"
        value={q}
        placeholder="Filter notes"
        aria-label="Filter notes"
        onChange={(event) => setQ(event.target.value)}
      />
      <div className="stack">
        {items.map((item) => (
          <KbCard key={item.id} item={item} />
        ))}
        {items.length === 0 ? <p className="empty">{demo ? 'No notes match.' : 'No notes yet.'}</p> : null}
      </div>
    </div>
  );
}

const blank = (): KbItem => ({
  id: uid('kb'),
  title: '',
  body: '',
  category: 'rooms_large_items',
  audienceMode: 'auto',
  audience: ['all'],
  providerIds: ['all'],
  images: [],
  createdAt: new Date().toISOString(),
});

/** Text typed in the note form or the task form before switching between them. */
export interface CarriedText {
  title?: string;
  body?: string;
}

export function KnowledgeItem() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { state } = useStore();
  const isNew = !id || id === 'new';
  const existing = isNew ? undefined : state.items.find((item) => item.id === id);
  const openTask = useRef('');
  if (existing) openTask.current = isTask(existing) ? existing.id : '';
  // A task that disappears while it is open stays on its own page, which says what happened to it.
  if (isNew ? params.get('group') === 'tasks' : id && openTask.current === id) {
    return <TaskPage key={isNew ? 'new' : id} id={isNew ? undefined : id} />;
  }
  return <NoteEditor />;
}

function NoteEditor() {
  const { id } = useParams();
  const { pathname, search, state: routeState } = useLocation();
  const carried = routeState as CarriedText | null;
  const [noteParams] = useSearchParams();
  const once = noteParams.get('once') === '1';
  const roomParam = noteParams.get('room') ?? '';
  const memberParam = noteParams.get('member') ?? '';
  const groupParam = noteParams.get('group') ?? '';
  const familyPetsPick = groupParam === 'family_pets';
  const isNew = !id || id === 'new';
  const { state, saveItem, deleteItem, replaceState } = useStore();
  const { demo } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  const existing = state.items.find((item) => item.id === id);
  const restoredNewDraft = useRef(false);
  const [draft, setDraft] = useState<KbItem>(() => {
    if (existing) return existing;
    const savedDraft = peekNoteDraft();
    const media = peekNoteMedia();
    if (savedDraft || media) {
      try {
        const parsed = savedDraft ?? { title: '', body: '' };
        const next = { ...blank(), title: parsed.title ?? '', body: parsed.body ?? '' };
        if (media?.photoSrc) next.images = [{ id: media.photoSrc.startsWith('media:') ? media.photoSrc.slice('media:'.length) : `img-${Date.now()}`, src: media.photoSrc, caption: parsed.title || 'Photo' }];
        if (media?.videoName) next.body = `${next.body}\n\nVideo: ${media.videoName}`.trim();
        restoredNewDraft.current = true;
        return next;
      } catch {
        /* Fall through to a blank draft. */
      }
    }
    const saved = sessionStorage.getItem('homebook.dictate');
    if (!saved) {
      const next = blank();
      const room = roomParam ? (state.rooms ?? []).find((row) => row.id === roomParam) : undefined;
      const member = memberParam ? (state.householdMembers ?? []).find((row) => row.id === memberParam) : undefined;
      if (room) {
        const group = noteGroupForCategory(room.category);
        Object.assign(next, applyNoteCategory(next, group, room.label), { roomId: room.id });
      } else if (member) {
        Object.assign(next, applyNoteCategory(next, member.kind === 'pet' ? 'pets' : 'family', member.name), { memberId: member.id });
      } else if (isNoteGroupId(groupParam)) {
        Object.assign(next, applyNoteCategory(next, groupParam, ''));
      }
      if (carried) Object.assign(next, { title: carried.title ?? '', body: carried.body ?? '' });
      return next;
    }
    sessionStorage.removeItem('homebook.dictate');
    try {
      const parsed = JSON.parse(saved) as { title?: string; body?: string };
      return { ...blank(), title: parsed.title ?? '', body: parsed.body ?? '' };
    } catch {
      return blank();
    }
  });
  const [pendingPhoto, setPendingPhoto] = useState(false);
  const [conflictNotice, setConflictNotice] = useState('');
  const photoEditorRef = useRef<PhotoEditorHandle>(null);
  const baselineRef = useRef<KbItem>(existing ?? blank());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [requireReceipt, setRequireReceipt] = useState(true);
  const upcomingVisits = state.visits.filter((visit) => visit.status === 'scheduled' || visit.status === 'awaiting');
  const [visitId, setVisitId] = useState(() => upcomingVisits[0]?.id ?? '');
  useOverlayStep(confirmDelete ? 'delete-note' : null);
  const readOnly = state.persona === 'provider';
  const unsavedPhoto = !readOnly && (pendingPhoto || noteHasUnsavedPhotos(isNew, draft.images) || (!isNew && pendingPhoto));
  const unsavedText = !readOnly && (
    (isNew && Boolean(draft.title.trim() || draft.body.trim()))
    || (!isNew && noteDraftIsDirty(draft, baselineRef.current))
  );
  const onPendingPhoto = useCallback((pending: boolean) => setPendingPhoto(pending), []);

  useUnsavedGuard(
    unsavedPhoto ? LEAVE_UNSAVED_PHOTO_COPY : unsavedText ? 'This note is not saved. Leave without saving?' : '',
    '#/knowledge/new',
  );

  const loadedUpdatedAt = useRef(noteStamp(existing));
  useEffect(() => {
    if (isNew) {
      const savedDraft = peekNoteDraft();
      const media = peekNoteMedia();
      if (savedDraft || media || restoredNewDraft.current) {
        const parsed = savedDraft ?? { title: draft.title, body: draft.body };
        const next = {
          ...blank(),
          id: draft.id,
          title: parsed.title ?? draft.title,
          body: media?.videoName ? `${parsed.body ?? draft.body}\n\nVideo: ${media.videoName}`.trim() : (parsed.body ?? draft.body),
          images: media?.photoSrc
            ? [{ id: media.photoSrc.startsWith('media:') ? media.photoSrc.slice('media:'.length) : (draft.images[0]?.id ?? `img-${Date.now()}`), src: media.photoSrc, caption: parsed.title || 'Photo' }]
            : draft.images,
        };
        restoredNewDraft.current = true;
        setDraft(next);
        baselineRef.current = next;
        setConflictNotice('');
        return;
      }
      const next = blank();
      const room = roomParam ? (state.rooms ?? []).find((row) => row.id === roomParam) : undefined;
      const member = memberParam ? (state.householdMembers ?? []).find((row) => row.id === memberParam) : undefined;
      if (room) {
        Object.assign(next, applyNoteCategory(next, noteGroupForCategory(room.category), room.label), { roomId: room.id });
      } else if (member) {
        Object.assign(next, applyNoteCategory(next, member.kind === 'pet' ? 'pets' : 'family', member.name), { memberId: member.id });
      } else if (isNoteGroupId(groupParam)) {
        Object.assign(next, applyNoteCategory(next, groupParam, ''));
      }
      if (carried) Object.assign(next, { title: carried.title ?? '', body: carried.body ?? '' });
      setDraft(next);
      baselineRef.current = next;
      setConflictNotice('');
    } else if (existing) {
      const stamped = {
        ...existing,
        noteGroup: noteGroupForItem(existing),
        detail: existing.detail ?? noteDetailForItem(existing),
      };
      setDraft(stamped);
      baselineRef.current = stamped;
      loadedUpdatedAt.current = noteStamp(existing);
      setConflictNotice('');
    }
  }, [isNew, existing?.id, demo, once, roomParam, memberParam, groupParam]);

  useEffect(() => {
    if (isNew || !existing) return;
    const remoteStamp = noteStamp(existing);
    if (!noteRemoteIsNewer(remoteStamp, loadedUpdatedAt.current)) return;
    if (noteDraftIsDirty(draft, baselineRef.current)) {
      setConflictNotice(NOTE_REMOTE_WHILE_TYPING_COPY);
      return;
    }
    setDraft(existing);
    baselineRef.current = existing;
    loadedUpdatedAt.current = remoteStamp;
    setConflictNotice('');
  }, [existing, isNew, draft]);

  if (!isNew && !existing) {
    return (
      <PageHeader
        title="That note is gone"
        lede={state.persona === 'provider' ? 'It was deleted, or it is not shared with you.' : 'It may have been deleted in this browser.'}
      />
    );
  }

  const info = effective(draft);

  const savingNote = useRef(false);
  const persistNote = async (images?: KbItem['images']) => {
    if (savingNote.current) return false;
    savingNote.current = true;
    try {
    let liveImages = images ?? (isNew ? draft.images : (existing?.images ?? draft.images));
    if (!images && photoEditorRef.current?.hasPending()) {
      const committed = await photoEditorRef.current.commitPending();
      if (!committed) return false;
      liveImages = committed;
      setDraft((current) => ({ ...current, images: committed }));
    }
    const nextDraft = { ...draft, images: liveImages };
    const prepared = prepareNoteSave(nextDraft);
    if (!prepared.ok) {
      toast(prepared.reason);
      return false;
    }
    const noteGroup = nextDraft.noteGroup;
    if (!isNoteGroupId(noteGroup)) {
      toast(familyPetsPick ? 'Choose Family or Pets.' : 'Choose Rooms/Large Items, Family, or Pets.');
      return false;
    }
    if (familyPetsPick && noteGroup !== 'family' && noteGroup !== 'pets') {
      toast('Choose Family or Pets.');
      return false;
    }
    if (!isNew && existing) {
      const pulled = await pullLatestHomeRecords();
      const remoteRow = pulled?.find((row) => row.kind === 'note' && row.id === existing.id && !row.deleted_at);
      const remoteNote = remoteRow ? noteFromRemotePayload(remoteRow.payload, remoteRow.id, remoteRow.updated_at) : existing;
      const remoteStamp = remoteRow?.updated_at || noteStamp(existing);
      if (!pulled && noteRemoteIsNewer(noteStamp(existing), loadedUpdatedAt.current)) {
        setConflictNotice(NOTE_CONFLICT_COPY);
        toast(NOTE_CONFLICT_COPY);
        return false;
      }
      if (noteRemoteIsNewer(remoteStamp, loadedUpdatedAt.current)) {
        if (remoteNote) {
          setDraft(remoteNote);
          baselineRef.current = remoteNote;
        }
        loadedUpdatedAt.current = remoteStamp;
        setConflictNotice(NOTE_CONFLICT_COPY);
        toast(NOTE_CONFLICT_COPY);
        return false;
      }
    }
    const now = new Date().toISOString();
    const grouped = applyNoteCategory(nextDraft, noteGroup, nextDraft.detail ?? '');
    const item: KbItem = noteForFutureProviders(tagNoteScope({
      ...grouped,
      title: prepared.title,
      body: prepared.body,
      updatedAt: now,
      audience: grouped.audienceMode === 'auto'
        ? classify(grouped.category, `${prepared.title}\n${prepared.body}\n${liveImages.map((image) => image.caption).join('\n')}`).audience
        : grouped.audience,
    }, state.rooms ?? [], state.householdMembers ?? []));
    const nextItems = state.items.some((row) => row.id === item.id)
      ? state.items.map((row) => (row.id === item.id ? item : row))
      : [item, ...state.items];
    if (liveImages.length > 0) {
      try {
        await pushSharedHomeNow({ ...state, items: nextItems });
      } catch {
        toast(PHOTO_SHARE_SYNC_FAILED);
        return false;
      }
    }
    if (once && isNew) {
      const visit = state.visits.find((row) => row.id === visitId);
      if (!visit) {
        toast('Pick an upcoming visit first.');
        return false;
      }
      const nextNotes = [
        ...(state.oneTimeNotes ?? []),
        {
          id: `otn-${Date.now()}`,
          visitId: visit.id,
          body: prepared.body,
          expiresAt: visit.end,
          requireReceipt,
          createdAt: now,
          updatedAt: now,
        },
      ];
      const nextState = { ...state, oneTimeNotes: nextNotes };
      replaceState(nextState);
      void pushSharedHomeNow(nextState).catch(() => undefined);
      toast('1-time note pinned to the visit');
      navigate('/house?tab=onetime');
      return true;
    }
    if (!saveItem(item)) {
      toast(STORAGE_FULL_COPY);
      return false;
    }
    if (liveImages.length === 0) {
      try {
        await pushSharedHomeNow({ ...state, items: nextItems });
      } catch {
        /* HomeSync retries the household push. */
      }
    }
    clearNoteDraft();
    loadedUpdatedAt.current = now;
    baselineRef.current = item;
    setConflictNotice('');
    toast('Note saved');
    navigate(`/knowledge/${item.id}`);
    return true;
    } finally {
      savingNote.current = false;
    }
  };

  if (!isNew && existing && state.persona === 'provider') {
    const helperProvider = state.providers.find((row) => row.id === state.activeSpId);
    if (!helperProvider || !noteAppliesTo(existing, helperProvider)) {
      return <PageHeader title="That note is not shared with you" lede="This note is filed under a category your provider types cannot see." />;
    }
  }

  return (
    <div className={isNew ? 'note-flow' : 'stack-lg'} data-testid={isNew ? (once ? 'note-once' : 'note-composer') : undefined}>
      <ScreenHeader
        title={isNew ? (once ? 'New 1-Time Note' : 'New Note') : draft.title || 'Untitled note'}
        sub={isNew && once ? 'Auto-expires after visit checkout' : demo ? 'Chelsea Apt 4B' : 'Homebook'}
        backTo="/house"
        right={!readOnly && !(isNew && once) ? <button type="button" className="hb-pill note-save" onClick={() => void persistNote()}>Save</button> : null}
      />
      {conflictNotice ? <p className="notice" data-testid="note-conflict">{conflictNotice}</p> : null}
      {readOnly ? (
        <div className="notice">
          {demo
            ? 'You’re viewing Alex’s note as a provider. Switch persona to Alex to edit it.'
            : 'Only the homeowner can edit notes in this home.'}
        </div>
      ) : null}
      {readOnly ? (
        <article className="card stack">
          {state.persona === 'provider' ? (
            <>
              <TranslatedText text={draft.title} to={helperLanguageFor(state.activeSpId, state.providers.find((row) => row.id === state.activeSpId)?.language)} as="h2" />
              <TranslatedText text={draft.body} to={helperLanguageFor(state.activeSpId, state.providers.find((row) => row.id === state.activeSpId)?.language)} />
            </>
          ) : itemBody(draft)}
          <div className="cluster">
            <AudienceTags audience={info.audience} />
            <span className="chip">{info.mode === 'override' ? 'Tags overridden' : 'Auto-tagged'}</span>
          </div>
          <p className="why-pop" style={{ margin: 0 }}>{info.why}</p>
        </article>
      ) : isNew && once ? (
        <form
          className="note-flow-form"
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            void persistNote().then((ok) => {
              markSubmit(event, ok ? 'success' : 'error');
            });
          }}
        >
          <div className="hb-seg" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <Link to="/knowledge/new" className="hb-seg-item">📌 Permanent</Link>
            <Link to="/knowledge/new?once=1" className="hb-seg-item on">⏱ 1-Time Note</Link>
          </div>
          <label className="field">
            <span className="field-label">Attach to Upcoming Visit</span>
            <select value={visitId} onChange={(event) => setVisitId(event.target.value)} aria-label="Attach to Upcoming Visit">
              {upcomingVisits.length === 0 ? <option value="">No upcoming visit</option> : upcomingVisits.slice(0, 6).map((visit) => (
                <option key={visit.id} value={visit.id}>{`${providerById(visit.spId)?.name} · ${formatDayTime(visit.start)}`}</option>
              ))}
            </select>
          </label>
          <div className="note-once-card">
            <div className="split">
              <strong className="note-once-kicker">⏱ Today Only</strong>
              <span className="hb-pill hb-pill-warn">{upcomingVisits.find((visit) => visit.id === visitId) ? `Expires after ${formatDayTime(upcomingVisits.find((visit) => visit.id === visitId)!.end)}` : 'Pick a visit'}</span>
            </div>
            <textarea
              value={draft.body}
              onChange={(event) => setDraft({ ...draft, body: event.target.value, title: draft.title || 'Today Only' })}
              aria-label="Note"
              placeholder="e.g., A fragile delivery is arriving at 10:30 AM — please leave it in the entryway."
              rows={3}
            />
            <div className="cluster">
              <Link className="hb-pill hb-pill-muted" to="/knowledge/dictate">🎙 Voice</Link>
              <Link className="hb-pill hb-pill-muted" to="/annotate" onClick={() => rememberNoteDraft({ title: draft.title, body: draft.body })}>📷 Photo</Link>
            </div>
          </div>
          <div className="card split">
            <span>Require provider read receipt</span>
            <button type="button" role="switch" aria-checked={requireReceipt} aria-label="Require provider read receipt" className={`hb-toggle${requireReceipt ? '' : ' off'}`} onClick={() => setRequireReceipt((value) => !value)} />
          </div>
          <input type="hidden" aria-label="Title" value={draft.title} readOnly />
          <div className="v3-bottom-cta">
            <button type="button" className="btn btn-block" onClick={() => void persistNote()} disabled={!visitId}>Pin to this visit →</button>
          </div>
        </form>
      ) : isNew ? (
        <form
          className="note-flow-form"
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            void persistNote().then((ok) => {
              markSubmit(event, ok ? 'success' : 'error');
            });
          }}
        >
          <div className="hb-seg note-kind-seg" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <Link to="/knowledge/new" className="hb-seg-item on">📌 Permanent Book</Link>
            <Link to="/knowledge/new?once=1" className="hb-seg-item">⏱ 1-Time Visit</Link>
          </div>
          <p className="note-permanent-hint">Saved permanently for all current & future providers in selected trades.</p>
          {familyPetsPick ? <p className="muted" data-testid="family-pets-choice-hint">Choose Family or Pets, then save the note.</p> : null}
          <NoteCategoryFields
            item={draft}
            requiredEmpty={isNew && !draft.noteGroup}
            allowedGroups={familyPetsPick ? ['family', 'pets'] : undefined}
            onPickTask={() => {
              // Back returns to the note with the typed text still in it.
              const typed: CarriedText = { title: draft.title, body: draft.body };
              navigate(`${pathname}${search}`, { replace: true, state: typed });
              navigate('/knowledge/new?group=tasks', { state: typed });
            }}
            onChange={(next) => setDraft(next)}
          />
          <label className="field">
            <span className="field-label">{familyPetsPick ? 'Tag to a family member or pet' : 'Tag to a room, item, or family member'}</span>
            <select
              aria-label={familyPetsPick ? 'Tag to a family member or pet' : 'Tag to a room, item, or family member'}
              data-testid="note-scope-select"
              value={draft.memberId ? `member:${draft.memberId}` : draft.roomId ? `room:${draft.roomId}` : ''}
              onChange={(event) => {
                const value = event.target.value;
                if (!value) {
                  setDraft({ ...draft, roomId: undefined, memberId: undefined });
                  return;
                }
                const [kind, id] = value.split(':');
                if (kind === 'room') {
                  const room = (state.rooms ?? []).find((row) => row.id === id);
                  if (!room) return;
                  setDraft({ ...applyNoteCategory(draft, noteGroupForCategory(room.category), room.label), roomId: room.id, memberId: undefined });
                  return;
                }
                const member = (state.householdMembers ?? []).find((row) => row.id === id);
                if (!member) return;
                setDraft({ ...applyNoteCategory(draft, member.kind === 'pet' ? 'pets' : 'family', member.name), memberId: member.id, roomId: undefined });
              }}
            >
              <option value="">Category only</option>
              {familyPetsPick ? null : (state.rooms ?? []).map((room) => (
                <option key={room.id} value={`room:${room.id}`}>{room.label}</option>
              ))}
              {(state.householdMembers ?? [])
                .filter((member) => !familyPetsPick || (draft.noteGroup === 'pets' ? member.kind === 'pet' : draft.noteGroup === 'family' ? member.kind !== 'pet' : true))
                .map((member) => (
                <option key={member.id} value={`member:${member.id}`}>{member.name}</option>
              ))}
            </select>
          </label>
          <input
            className="note-title"
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            placeholder="e.g., Wash cashmere & wool cold only"
            aria-label="Title"
          />
          <div className="note-body-card">
            <textarea
              value={draft.body}
              onChange={(event) => setDraft({ ...draft, body: event.target.value })}
              placeholder="Write clear instructions for your provider…"
              aria-label="Note"
              rows={4}
            />
            <div className="note-media-dock">
              <Link className="hb-pill" to="/knowledge/dictate">🎙 Dictate</Link>
              <Link className="hb-pill" to="/annotate" onClick={() => rememberNoteDraft({ title: draft.title, body: draft.body })}>📷 Photo</Link>
              <Link className="hb-pill" to="/walkthrough" onClick={() => rememberNoteDraft({ title: draft.title, body: draft.body })}>🎬 Video</Link>
            </div>
          </div>
          <VisibleToSelector
            item={draft}
            providers={state.providers}
            items={state.items}
            onChange={(next) => setDraft(next)}
          />
        </form>
      ) : (
        <form
          className="card stack"
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            void persistNote().then((ok) => {
              markSubmit(event, ok ? 'success' : 'error');
            });
          }}
        >
          <NoteCategoryFields
            item={draft}
            onChange={(next) => setDraft(next)}
          />
          <label className="field">
            <span className="field-label">Tag to a room, item, or family member</span>
            <select
              aria-label="Tag to a room, item, or family member"
              data-testid="note-scope-select"
              value={draft.memberId ? `member:${draft.memberId}` : draft.roomId ? `room:${draft.roomId}` : ''}
              onChange={(event) => {
                const value = event.target.value;
                const next = !value
                  ? { ...draft, roomId: undefined, memberId: undefined }
                  : value.startsWith('room:')
                    ? (() => {
                        const room = (state.rooms ?? []).find((row) => row.id === value.slice(5));
                        return room ? { ...applyNoteCategory(draft, noteGroupForCategory(room.category), room.label), roomId: room.id, memberId: undefined } : draft;
                      })()
                    : (() => {
                        const member = (state.householdMembers ?? []).find((row) => row.id === value.slice(7));
                        return member ? { ...applyNoteCategory(draft, member.kind === 'pet' ? 'pets' : 'family', member.name), memberId: member.id, roomId: undefined } : draft;
                      })();
                setDraft(next);
                if (!saveItem(tagNoteScope(next, state.rooms ?? [], state.householdMembers ?? []))) toast(STORAGE_FULL_COPY);
              }}
            >
              <option value="">Category only</option>
              {(state.rooms ?? []).map((room) => (
                <option key={room.id} value={`room:${room.id}`}>{room.label}</option>
              ))}
              {(state.householdMembers ?? []).map((member) => (
                <option key={member.id} value={`member:${member.id}`}>{member.name}</option>
              ))}
            </select>
          </label>
          <input type="hidden" aria-label="Title" value={draft.title} readOnly />
          <div className="card stack">
            <textarea
              value={draft.body}
              onChange={(event) => setDraft({ ...draft, body: event.target.value, title: event.target.value.split('\n')[0]?.trim() || draft.title })}
              aria-label="Note"
              rows={5}
              style={{ minHeight: 128 }}
            />
            <div className="cluster">
              <Link className="hb-pill" to="/knowledge/dictate">Dictate</Link>
              <Link className="hb-pill" to="/annotate">Photo</Link>
              <Link className="hb-pill" to="/walkthrough">Video</Link>
            </div>
          </div>
          <VisibleToSelector
            item={draft}
            providers={state.providers}
            items={state.items}
            onChange={(next) => {
              setDraft(next);
              if (!saveItem(next)) toast(STORAGE_FULL_COPY);
            }}
          />
          <button className="btn btn-danger" type="button" onClick={() => setConfirmDelete(true)}>
            Delete note
          </button>
        </form>
      )}
      <section className="stack" hidden={isNew && draft.images.length === 0}>
        <h2 style={{ margin: 0 }}>Photos of the home</h2>
        {unsavedPhoto ? <p className="notice" data-testid="photo-draft-status">{UNSAVED_PHOTO_COPY}</p> : null}
        <PhotoEditor
          ref={photoEditorRef}
          item={isNew ? draft : (existing ?? draft)}
          locked={readOnly}
          unsaved={unsavedPhoto}
          onPendingChange={onPendingPhoto}
          onChange={isNew && !readOnly ? (images) => setDraft((current) => ({ ...current, images })) : undefined}
          onSaveNote={!readOnly ? async (images) => {
            setDraft((current) => ({ ...current, images }));
            return persistNote(images);
          } : undefined}
        />
        {!isNew && !readOnly ? <p className="faint">Captions save as you type.</p> : null}
      </section>
      {draft.source ? (
        <p className="muted">
          Linked to a message with {providerById(draft.source.spId)?.name ?? 'a provider'} ·{' '}
          <Link to={`/messages/${draft.source.threadId}?message=${draft.source.messageId}`}>Open the conversation</Link>
          {' · '}
          {formatDayTime(draft.createdAt)}
        </p>
      ) : (
        isNew ? null : <p className="faint">Added {formatDayTime(draft.createdAt)}</p>
      )}
      {contributedByLine(draft) ? <p className="muted">{contributedByLine(draft)}</p> : null}
      {confirmDelete ? (
        <Modal title="Delete note" onClose={() => setConfirmDelete(false)}>
          <h2>Delete this note?</h2>
          <p className="muted">{demo ? 'You can also restore the whole demo with Reset demo data.' : 'Deleting removes it from this phone and from the backup.'}</p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                deleteItem(draft.id);
                toast('Note deleted');
                navigate('/house');
              }}
            >
              Delete note
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>
              Keep it
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

export function KnowledgeProposals() {
  const { state, decideKbNote } = useStore();
  const { demo } = useHousehold();
  const navigate = useNavigate();
  const waiting = proposalsWaitingOnHomeowner(state.kbProposals);
  const homeowner = state.persona === 'customer';
  const proposal = waiting[0];
  const provider = proposal ? providerById(proposal.spId) : undefined;
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(proposal?.title ?? '');
  const [body, setBody] = useState(proposal?.body ?? '');
  const walker = provider?.kind === 'dog_walker' ? 'Walker' : provider ? kindLabel(provider.kind) : 'Provider';
  return (
    <div className="v3-approve-page">
      <ScreenHeader
        title="Approve Homebook Addition"
        sub={proposal ? `Requested by ${provider?.name ?? 'a provider'} (${walker})` : 'Nothing waiting'}
        backTo="/house?tab=pending"
        useHistoryBack
      />
      {!homeowner ? <div className="notice">Only the homeowner can approve, request changes, or decline.</div> : null}
      {!proposal ? <p className="empty">Nothing is waiting on you.</p> : (
        <>
          <div className="hb-card-sage v3-approve-note">
            <div className="split">
              <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Proposed Permanent Note</span>
              <span className="faint">{demo ? '12:22 PM' : new Date(proposal.createdAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
            </div>
            {editing ? (
              <>
                <input value={title} onChange={(event) => setTitle(event.target.value)} aria-label="Proposal title" />
                <textarea value={body} onChange={(event) => setBody(event.target.value)} aria-label="Proposal note" />
              </>
            ) : (
              <>
                <strong className="v3-approve-title">{proposal.title}</strong>
                <p className="v3-approve-body">“{proposal.body}”</p>
              </>
            )}
          </div>
          <div className="card v3-approve-meta">
            <div className="split"><span className="muted">Nested Category</span><strong>{proposal.topic} ▾</strong></div>
            <div className="split"><span className="muted">Gated to Trades</span><strong style={{ color: '#165B33' }}>{kindLabel(proposal.category === 'pets' ? 'dog_walker' : proposal.category === 'piano' ? 'piano_teacher' : proposal.category === 'kitchen' || proposal.category === 'laundry' ? 'cleaner' : 'all')}</strong></div>
            <div className="split"><span className="muted">Attribution</span><strong>Contributed by {provider?.name.split(' ')[0] ?? 'provider'}</strong></div>
          </div>
          {homeowner ? (
            <div className="v3-approve-actions">
              <button className="btn btn-block" type="button" onClick={() => {
                decideKbNote(proposal.id, 'approved', { title, body, category: proposal.category, topic: proposal.topic, note: '' });
                navigate('/house');
              }}>✓ Approve & Add to Homebook</button>
              <div className="v3-approve-row">
                <button className="btn btn-ghost" type="button" onClick={() => setEditing(true)}>Edit</button>
                <button className="btn v3-decline" type="button" onClick={() => {
                  decideKbNote(proposal.id, 'declined', { title, body, category: proposal.category, topic: proposal.topic, note: '' });
                  navigate('/house');
                }}>Decline</button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

export function DictateNotePage() {
  const navigate = useNavigate();
  const [listening, setListening] = useState(true);
  const [seconds, setSeconds] = useState(18);
  const [transcript, setTranscript] = useState('and always double-lock the top deadbolt when you leave with Miso because the lower latch sticks in winter.');
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  useEffect(() => {
    return () => recognitionRef.current?.stop();
  }, []);
  useEffect(() => {
    if (!listening || !recognitionRef.current) return;
    const id = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(id);
  }, [listening]);
  const start = () => {
    const Ctor = speechRecognitionCtor();
    if (!Ctor) {
      setListening(true);
      return;
    }
    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';
    recognition.onresult = (event) => {
      let spoken = '';
      for (let index = 0; index < event.results.length; index += 1) spoken += event.results[index]?.[0]?.transcript ?? '';
      if (spoken.trim()) setTranscript(spoken.trim());
    };
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(true);
    }
  };
  const pause = () => {
    recognitionRef.current?.stop();
    setListening(false);
  };
  const text = transcript;
  const title = 'Double-lock top deadbolt on exit';
  return (
    <div className="note-flow" data-testid="note-dictate">
      <ScreenHeader
        title="Voice-to-Text Note"
        sub={listening ? 'Listening · English' : 'Paused · English'}
        backTo="/knowledge/new"
        right={<span className="hb-pill hb-pill-red">● {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>}
      />
      <div className="dictate-stage">
        <div className="dictate-wave" aria-hidden>
          {[12, 24, 18, 32, 26, 14, 30, 22, 34, 16, 28, 20, 14].map((height, index) => <span key={`${height}-${index}`} style={{ height }} />)}
        </div>
        <p className="dictate-copy">{text ? `“…${text}”` : 'Start speaking. The transcript appears here.'}</p>
      </div>
      <div className="hb-card-sage dictate-preview">
        <div className="dictate-preview-kicker">AUTO-STRUCTURED PREVIEW</div>
        <strong>Title: {title}</strong>
        <div className="cluster">
          <span className="hb-pill note-save">Entry › Door Locks</span>
          <span className="hb-pill">All Providers</span>
        </div>
      </div>
      <div className="v3-bottom-cta dictate-actions">
        <button className="btn btn-ghost" type="button" onClick={() => (listening ? pause() : start())}>{listening ? 'Pause' : 'Listen'}</button>
        <button className="btn" type="button" onClick={() => {
          sessionStorage.setItem('homebook.dictate', JSON.stringify({ title, body: text }));
          navigate('/knowledge/new');
        }}>✓ Use Transcript</button>
      </div>
    </div>
  );
}
