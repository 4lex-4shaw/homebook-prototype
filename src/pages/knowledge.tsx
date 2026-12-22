import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AudienceTags, KbCard, PhotoEditor, itemBody, type PhotoEditorHandle } from '../components/blocks';
import { VisibleToSelector } from '../components/VisibleToSelector';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { ProposalCard, contributedByLine } from '../components/KbSuggestions';
import { useOverlayStep } from '../lib/useFlowStep';
import { Field, Modal, PageHeader, useToast } from '../components/ui';
import { providerById } from '../data/load';
import { classify } from '../lib/classify';
import { effective } from '../lib/packet';
import { liveCaptionsAvailable, speechRecognitionCtor, type BrowserSpeechRecognition } from '../lib/speech';
import { useStore } from '../lib/store';
import { markSubmit } from '../lib/tap';
import { STORAGE_FULL_COPY } from '../lib/storageWrite';
import { useHousehold } from '../lib/householdContext';
import { proposalsWaitingOnHomeowner } from '../lib/kbProposals';
import { formatDayTime, uid } from '../lib/time';
import { CATEGORIES, SP_KINDS, type Audience, type CategoryId, type KbItem } from '../lib/types';
import { TranslatedText } from '../components/TranslatedText';
import { helperLanguageFor } from '../lib/translate';
import { LEAVE_UNSAVED_PHOTO_COPY, noteHasUnsavedPhotos, prepareNoteSave, UNSAVED_PHOTO_COPY } from '../lib/noteSave';
import { NOTE_CONFLICT_COPY, NOTE_REMOTE_WHILE_TYPING_COPY, noteDraftIsDirty, noteFromRemotePayload, noteRemoteIsNewer, noteStamp } from '../lib/noteConflict';
import { pullLatestHomeRecords } from '../lib/homePull';
import { PHOTO_SHARE_SYNC_FAILED, pushSharedHomeNow } from '../lib/sharedPhoto';
import { helperSeesVault } from '../lib/permissions';
import { ALEX_ID, HOME_CLIENT_ID } from '../data/load';
import { currentVisitLock } from '../components/VaultPanel';
import { ScreenHeader } from '../components/V3Header';

export function KnowledgeList({ embedded = false }: { embedded?: boolean }) {
  const { state } = useStore();
  const { demo } = useHousehold();
  const helper = state.persona === 'provider';
  const windowOpen = !helper || helperSeesVault({
    helperId: state.activeSpId,
    visits: state.visits,
    clientId: demo ? ALEX_ID : HOME_CLIENT_ID,
    visitWindowLock: currentVisitLock(),
  });
  const [params, setParams] = useSearchParams();
  const category = params.get('category') ?? '';
  const kind = params.get('kind') ?? '';
  const [q, setQ] = useState(params.get('q') ?? '');
  const items = useMemo(() => {
    return state.items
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
  }, [state.items, category, kind, q]);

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
          helper && !windowOpen && (item.category === 'apartment_access' || item.category === 'wifi') ? (
            <article key={item.id} className="card">
              <strong>{item.title}</strong>
              <p className="muted" style={{ margin: '6px 0 0' }}>Codes open 30 minutes before a visit.</p>
            </article>
          ) : (
            <KbCard key={item.id} item={item} />
          )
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
  category: 'general',
  audienceMode: 'auto',
  audience: ['all'],
  providerIds: ['all'],
  images: [],
  createdAt: new Date().toISOString(),
});

export function KnowledgeItem() {
  const { id } = useParams();
  const [noteParams] = useSearchParams();
  const once = noteParams.get('once') === '1';
  const isNew = !id || id === 'new';
  const { state, saveItem, deleteItem, replaceState } = useStore();
  const { demo } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  const existing = state.items.find((item) => item.id === id);
  const [draft, setDraft] = useState<KbItem>(() => existing ?? blank());
  const [pendingPhoto, setPendingPhoto] = useState(false);
  const [conflictNotice, setConflictNotice] = useState('');
  const photoEditorRef = useRef<PhotoEditorHandle>(null);
  const baselineRef = useRef<KbItem>(existing ?? blank());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dictating, setDictating] = useState(false);
  const dictationRef = useRef<BrowserSpeechRecognition | null>(null);
  useOverlayStep(confirmDelete ? 'delete-note' : null);
  const stopDictation = () => {
    const recognition = dictationRef.current;
    dictationRef.current = null;
    try {
      recognition?.abort();
    } catch {
      try {
        recognition?.stop();
      } catch {
        /* iOS throws if recognition already ended. */
      }
    }
    setDictating(false);
  };
  useEffect(() => stopDictation, []);
  const readOnly = state.persona === 'provider';
  const windowOpen = !readOnly || helperSeesVault({
    helperId: state.activeSpId,
    visits: state.visits,
    clientId: demo ? ALEX_ID : HOME_CLIENT_ID,
    visitWindowLock: currentVisitLock(),
  });
  const codesLocked = readOnly && !windowOpen && (draft.category === 'apartment_access' || draft.category === 'wifi');
  const unsavedPhoto = !readOnly && (pendingPhoto || noteHasUnsavedPhotos(isNew, draft.images) || (!isNew && pendingPhoto));
  const unsavedText = !readOnly && (
    (isNew && Boolean(draft.title.trim() || draft.body.trim()))
    || (!isNew && noteDraftIsDirty(draft, baselineRef.current))
  );
  const onPendingPhoto = useCallback((pending: boolean) => setPendingPhoto(pending), []);

  useEffect(() => {
    if (!unsavedPhoto && !unsavedText) return;
    const onLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = unsavedPhoto ? LEAVE_UNSAVED_PHOTO_COPY : 'This note is not saved. Leave without saving?';
    };
    const onClick = (event: MouseEvent) => {
      const link = (event.target as HTMLElement | null)?.closest('a');
      if (!link) return;
      const href = link.getAttribute('href') ?? '';
      if (!href || href.startsWith('#/knowledge/new')) return;
      if (!window.confirm(unsavedPhoto ? LEAVE_UNSAVED_PHOTO_COPY : 'This note is not saved. Leave without saving?')) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', onLeave);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onLeave);
      document.removeEventListener('click', onClick, true);
    };
  }, [unsavedPhoto, unsavedText]);

  const loadedUpdatedAt = useRef(noteStamp(existing));
  useEffect(() => {
    if (isNew) {
      const next = blank();
      setDraft(next);
      baselineRef.current = next;
      setConflictNotice('');
    } else if (existing) {
      setDraft(existing);
      baselineRef.current = existing;
      loadedUpdatedAt.current = noteStamp(existing);
      setConflictNotice('');
    }
  }, [isNew, existing?.id]);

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
    return <PageHeader title="That note is gone" lede="It may have been deleted in this browser." />;
  }

  const info = effective(draft);

  const persistNote = async (images?: KbItem['images']) => {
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
    const item: KbItem = {
      ...nextDraft,
      title: prepared.title,
      body: prepared.body,
      updatedAt: now,
      audience: nextDraft.audienceMode === 'auto'
        ? classify(nextDraft.category, `${prepared.title}\n${prepared.body}\n${liveImages.map((image) => image.caption).join('\n')}`).audience
        : nextDraft.audience,
    };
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
      const visit = state.visits.find((row) => row.status === 'scheduled');
      replaceState({
        ...state,
        oneTimeNotes: [
          ...(state.oneTimeNotes ?? []),
          {
            id: `otn-${Date.now()}`,
            visitId: visit?.id ?? '',
            body: prepared.body,
            expiresAt: visit?.end ?? new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
            requireReceipt: false,
            createdAt: now,
          },
        ],
      });
      toast('1-time note pinned to the visit');
      navigate('/house?tab=onetime');
      return true;
    }
    if (!saveItem(item)) {
      toast(STORAGE_FULL_COPY);
      return false;
    }
    if (liveImages.length === 0) {
      void pushSharedHomeNow({ ...state, items: nextItems }).catch(() => undefined);
    }
    loadedUpdatedAt.current = now;
    baselineRef.current = item;
    setConflictNotice('');
    toast('Note saved');
    navigate(`/knowledge/${item.id}`);
    return true;
  };

  return (
    <div className="stack-lg">
      <ScreenHeader
        title={isNew ? (once ? 'New 1-Time Note' : 'New Note') : draft.title || 'Untitled note'}
        sub={demo ? 'Chelsea Apt 4B' : 'Homebook'}
        backTo="/house"
        right={!readOnly ? <button type="button" className="hb-pill" style={{ background: '#165B33', color: '#fff' }} onClick={() => void persistNote()}>Save</button> : null}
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
              {codesLocked ? (
                <p className="muted" style={{ margin: 0 }}>Codes open 30 minutes before a visit.</p>
              ) : (
                <TranslatedText text={draft.body} to={helperLanguageFor(state.activeSpId, state.providers.find((row) => row.id === state.activeSpId)?.language)} />
              )}
            </>
          ) : itemBody(draft)}
          <div className="cluster">
            <AudienceTags audience={info.audience} />
            <span className="chip">{info.mode === 'override' ? 'Tags overridden' : 'Auto-tagged'}</span>
          </div>
          <p className="why-pop" style={{ margin: 0 }}>{info.why}</p>
        </article>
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
          {isNew ? (
            <div className="hb-seg" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <Link to="/knowledge/new" className={`hb-seg-item${once ? '' : ' on'}`}>Permanent Book</Link>
              <Link to="/knowledge/new?once=1" className={`hb-seg-item${once ? ' on' : ''}`}>1-Time Visit</Link>
            </div>
          ) : null}
          {isNew && !once ? <p className="hb-card-sage" style={{ margin: 0 }}>Saved permanently for all current & future providers in selected trades.</p> : null}
          {once ? (
            <label className="field">
              <span className="field-label">Attach to Upcoming Visit</span>
              <select defaultValue={state.visits.find((visit) => visit.status === 'scheduled')?.id}>
                {state.visits.filter((visit) => visit.status === 'scheduled').slice(0, 6).map((visit) => (
                  <option key={visit.id} value={visit.id}>{providerById(visit.spId)?.name} · {formatDayTime(visit.start)}</option>
                ))}
              </select>
            </label>
          ) : (
            <label className="field">
              <span className="field-label">Location</span>
              <select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value as CategoryId })}>
                {CATEGORIES.map((row) => (
                  <option key={row.id} value={row.id}>Rooms › {row.label}</option>
                ))}
              </select>
            </label>
          )}
          <Field label="Title">
            <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          </Field>
          <div className="card stack">
            <textarea value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} aria-label="Note" />
            <div className="cluster">
              <span className="hb-pill">Dictate</span>
              <span className="hb-pill">Photo</span>
              <span className="hb-pill">Video</span>
            </div>
          </div>
          {liveCaptionsAvailable() ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                if (dictating) {
                  stopDictation();
                  return;
                }
                const Ctor = speechRecognitionCtor();
                if (!Ctor) return;
                const recognition = new Ctor();
                recognition.continuous = false;
                recognition.interimResults = false;
                recognition.lang = 'en-US';
                recognition.onresult = (event) => {
                  const spoken = event.results[0]?.[0]?.transcript?.trim();
                  if (!spoken) return;
                  setDraft((current) => ({
                    ...current,
                    body: current.body.trim() ? `${current.body.trim()} ${spoken}` : spoken,
                  }));
                };
                recognition.onend = () => {
                  if (dictationRef.current === recognition) dictationRef.current = null;
                  setDictating(false);
                };
                recognition.onerror = () => {
                  if (dictationRef.current === recognition) dictationRef.current = null;
                  setDictating(false);
                };
                dictationRef.current = recognition;
                setDictating(true);
                try {
                  recognition.start();
                } catch {
                  stopDictation();
                }
              }}
            >
              {dictating ? 'Stop dictation' : 'Dictate this note'}
            </button>
          ) : null}
          <VisibleToSelector
            item={draft}
            providers={state.providers}
            items={state.items}
            onChange={(next) => {
              setDraft(next);
              if (!isNew && !saveItem(next)) toast(STORAGE_FULL_COPY);
            }}
          />
          <div className="cluster">
            <FormActions
              label="Save note"
              onDone={() => {
                void persistNote();
              }}
            />
            {!isNew ? (
              <button className="btn btn-danger" type="button" onClick={() => setConfirmDelete(true)}>
                Delete note
              </button>
            ) : null}
          </div>
        </form>
      )}
      <section className="stack">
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
        <p className="faint">Added {formatDayTime(draft.createdAt)}</p>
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
  const { state } = useStore();
  const waiting = proposalsWaitingOnHomeowner(state.kbProposals);
  const earlier = state.kbProposals.filter((proposal) => proposal.status !== 'pending');
  const homeowner = state.persona === 'customer';
  return (
    <div className="stack-lg">
      <PageHeader
        kicker="Knowledge base"
        title="Pending from providers"
        lede="Approve to publish. Request changes to send it back. Decline keeps it out."
        back={{ to: '/house', label: 'My home' }}
      >
        <span className="chip">{waiting.length} pending</span>
      </PageHeader>
      {!homeowner ? <div className="notice">Only the homeowner can approve, request changes, or decline.</div> : null}
      {waiting.length === 0 ? <p className="empty">Nothing is waiting on you.</p> : null}
      {waiting.map((proposal) => (
        <ProposalCard key={`${proposal.id}-${proposal.history.length}`} proposal={proposal} mode={homeowner ? 'homeowner' : 'provider'} />
      ))}
      {earlier.length ? <h2 style={{ margin: 0 }}>Earlier decisions</h2> : null}
      {earlier.map((proposal) => (
        <ProposalCard key={`${proposal.id}-${proposal.history.length}`} proposal={proposal} mode={homeowner ? 'homeowner' : 'provider'} />
      ))}
    </div>
  );
}
