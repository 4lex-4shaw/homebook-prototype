import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AudienceTags, KbCard, PhotoEditor, RelevanceEditor, itemBody } from '../components/blocks';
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
import { isDoorCode } from '../lib/household';
import { STORAGE_FULL_COPY } from '../lib/storageWrite';
import { useHousehold } from '../lib/householdContext';
import { proposalsWaitingOnHomeowner } from '../lib/kbProposals';
import { formatDayTime, uid } from '../lib/time';
import { CATEGORIES, SP_KINDS, categoryMeta, type Audience, type CategoryId, type KbItem, type Provider } from '../lib/types';

export function KnowledgeList() {
  const { state } = useStore();
  const { demo } = useHousehold();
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
    <div className="stack-lg">
      <PageHeader
        kicker="My home"
        title={demo ? 'Everything the apartment knows' : 'My home'}
        lede={demo ? 'Notes follow the kind of work. House rules go to everyone.' : 'Details, photos, and instructions for this home. Photos stay on this phone. The words sync.'}
      >
        {demo || state.persona !== 'provider' ? (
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
      {!demo && state.persona !== 'provider' && state.items.length === 0 ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Add the apartment, then choose who it is for</h2>
          <ol className="stack">
            <li>Write a detail, such as the door code or where the towels are.</li>
            <li>Add a photo. It stays on this phone.</li>
            <li>Dictate the instruction, or type it. The words sync with your recovery code.</li>
            <li>Choose one or more providers, or everyone.</li>
          </ol>
          <Link className="btn" to="/knowledge/new">Add the first instruction</Link>
        </section>
      ) : null}
      <div className="cluster">
        <button type="button" className={`chip-button${category === '' ? ' chip-on' : ''}`} aria-pressed={category === ''} onClick={() => setParams(kind ? { kind } : {})}>
          All rooms
        </button>
        {CATEGORIES.map((row) => (
          <button
            type="button"
            key={row.id}
            className={`chip-button${category === row.id ? ' chip-on' : ''}`}
            aria-pressed={category === row.id}
            onClick={() => setParams({ ...(kind ? { kind } : {}), category: row.id })}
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
  category: 'general',
  audienceMode: 'auto',
  audience: ['all'],
  providerIds: ['all'],
  images: [],
  createdAt: new Date().toISOString(),
});

export function KnowledgeItem() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const { state, saveItem, deleteItem } = useStore();
  const { demo } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  const existing = state.items.find((item) => item.id === id);
  const [draft, setDraft] = useState<KbItem>(() => existing ?? blank());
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

  useEffect(() => {
    if (isNew) setDraft(blank());
    else if (existing) setDraft(existing);
  }, [isNew, existing?.id]);

  if (!isNew && !existing) {
    return <PageHeader title="That note is gone" lede="It may have been deleted in this browser." />;
  }

  const info = effective(draft);
  const live = classify(draft.category, `${draft.title}\n${draft.body}\n${draft.images.map((image) => image.caption).join('\n')}`);

  const persistAudience = (next: { mode: 'auto' | 'override'; audience: Audience[] }) => {
    const updated = { ...draft, audienceMode: next.mode, audience: next.mode === 'auto' ? live.audience : next.audience };
    setDraft(updated);
    if (!isNew && !saveItem(updated)) toast(STORAGE_FULL_COPY);
  };

  return (
    <div className="stack-lg">
      <PageHeader
        kicker={categoryMeta(draft.category).label}
        title={isNew ? 'New note' : draft.title || 'Untitled note'}
        back={{ to: '/knowledge', label: 'My home' }}
      />
      {readOnly ? (
        <div className="notice">
          {demo
            ? 'You’re viewing Alex’s note as a provider. Switch persona to Alex to edit it.'
            : 'Only the homeowner can edit notes in this home.'}
        </div>
      ) : null}
      {readOnly ? (
        <article className="card stack">
          {itemBody(draft)}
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
            if (!draft.title.trim() || !draft.body.trim()) {
              markSubmit(event, 'error');
              toast('Add a title and a note before saving.');
              return;
            }
            markSubmit(event, 'success');
            const item = {
              ...draft,
              title: draft.title.trim(),
              body: draft.body.trim(),
              audience: draft.audienceMode === 'auto' ? live.audience : draft.audience,
            };
            if (!saveItem(item)) {
              markSubmit(event, 'error');
              toast(STORAGE_FULL_COPY);
              return;
            }
            toast('Note saved');
            navigate(`/knowledge/${item.id}`);
          }}
        >
          <Field label="Title">
            <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          </Field>
          <Field label="Category">
            <select
              value={draft.category}
              onChange={(event) => setDraft({ ...draft, category: event.target.value as CategoryId })}
            >
              {CATEGORIES.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Note">
            <textarea value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} />
          </Field>
          {isDoorCode(draft) ? (
            <p className="notice">
              This stays on this phone. Another phone that opens the home will show the title and an empty note, because door codes are not uploaded.
            </p>
          ) : null}
          {!isNew && existing?.deviceOnly && !draft.body.trim() ? (
            <p className="notice">The words for this door code were saved on another phone. They are not in the backup, so this note is empty here.</p>
          ) : null}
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
          <ProviderAssignment
            providers={state.providers}
            value={draft.providerIds}
            onChange={(providerIds) => setDraft({ ...draft, providerIds })}
          />
          <RelevanceEditor
            category={draft.category}
            text={`${draft.title}\n${draft.body}\n${draft.images.map((image) => image.caption).join('\n')}`}
            mode={draft.audienceMode}
            audience={draft.audienceMode === 'auto' ? live.audience : draft.audience}
            onChange={persistAudience}
          />
          <div className="cluster">
            <FormActions label="Save note" />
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
        {isNew ? <p className="muted" style={{ margin: 0 }}>Photos stay on this phone. The note itself syncs.</p> : null}
        <PhotoEditor
          item={isNew ? draft : (existing ?? draft)}
          locked={readOnly}
          onChange={isNew && !readOnly ? (images) => setDraft((current) => ({ ...current, images })) : undefined}
        />
        {!isNew && !readOnly ? <p className="faint">Captions save as you type. Photos stay on this phone.</p> : null}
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
                navigate('/knowledge');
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
        back={{ to: '/knowledge', label: 'My home' }}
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

function ProviderAssignment({
  providers,
  value,
  onChange,
}: {
  providers: Provider[];
  value: string[] | undefined;
  onChange: (ids: string[]) => void;
}) {
  const picked = value?.filter((id) => id && id !== 'all') ?? [];
  const onlyMe = value?.length === 0;
  const all = !onlyMe && (!value || value.includes('all'));
  const selected = new Set(all || onlyMe ? [] : picked);
  return (
    <div className="stack">
      <span className="field-label" id="note-followers">Who should follow this</span>
      <div className="cluster" role="group" aria-labelledby="note-followers">
        <button type="button" className={`chip-button${onlyMe ? ' chip-on' : ''}`} aria-pressed={onlyMe} onClick={() => onChange([])}>
          Only me
        </button>
        <button type="button" className={`chip-button${all ? ' chip-on' : ''}`} aria-pressed={all} onClick={() => onChange(['all'])}>
          All providers
        </button>
        {providers.filter((provider) => !provider.removedAt).map((provider) => (
          <button
            key={provider.id}
            type="button"
            className={`chip-button${selected.has(provider.id) ? ' chip-on' : ''}`}
            aria-pressed={selected.has(provider.id)}
            onClick={() => {
              const next = new Set(selected);
              if (next.has(provider.id)) next.delete(provider.id);
              else next.add(provider.id);
              onChange(next.size ? [...next] : []);
            }}
          >
            {provider.name}
          </button>
        ))}
      </div>
      {onlyMe ? (
        <p className="muted" style={{ margin: 0 }}>Only you can see this note. It is not sent to a provider.</p>
      ) : all ? (
        <p className="muted" style={{ margin: 0 }}>The trade tags below decide which providers receive it. All providers does not override those tags.</p>
      ) : (
        <p className="muted" style={{ margin: 0 }}>These people receive it. Removing the last person keeps the note as only yours.</p>
      )}
    </div>
  );
}
