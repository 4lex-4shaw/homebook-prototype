import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ALEX_ID, clientById, clients, providerById } from '../data/load';
import { householdClient, visitAccessRefused } from '../lib/household';
import { useHousehold } from '../lib/householdContext';
import { classify, guessCategory, titleFromInstruction } from '../lib/classify';
import { imageTypeProblem, photoOnThisDevice, remotePhotoLine } from '../lib/images';
import { PHOTO_SAVED_COPY, removeStoredPhoto, storeAndUploadPhoto } from '../lib/photoUpload';
import { VoicePlayer } from './VoiceNotes';
import { PHOTO_SHARE_SYNC_FAILED, pushSharedHomeNow, requireCloudPhotoSrc, sharedPhotoError } from '../lib/sharedPhoto';
import { previewObjectUrl, revokePreviewUrl, SAVE_NOTE_LABEL } from '../lib/photoConfirm';
import { SAVED_PHOTO_COPY, UNSAVED_PHOTO_COPY } from '../lib/noteSave';
import { PhotoConfirmCard } from './PhotoConfirmCard';
import { EventRequestActions } from './EventRequestActions';
import { PhotoImg } from './PhotoImg';
import { STORAGE_FULL_COPY } from '../lib/storageWrite';
import { detectInstruction } from '../lib/instructions';
import { REMOVED_THREAD_COPY } from '../lib/providers';
import { MESSAGE_LIMIT_COPY, MESSAGE_MAX, messageLengthProblem } from '../lib/homeMessages';
import { googleCalendarUrl, venmoHandleLabel, venmoUrl } from '../lib/links';
import { handoffBody, shareAudience } from '../lib/homeNotes';
import { effective, extractThemes } from '../lib/packet';
import { describeSlot, slotsOnDay } from '../lib/schedule';
import { useStore } from '../lib/store';
import { isTask, taskAssigneeLabel } from '../lib/tasks';
import { contributedByLine } from './KbSuggestions';
import { formatMessageTime, formatRange, money, uid, upcomingDays } from '../lib/time';
import { askForYes } from '../lib/confirmVisit';
import { conversationFor } from '../lib/inbox';
import { deliverUnsent, deliveryWord, messageReadState } from '../lib/homeMessages';
import { messageAuthorLabel } from '../lib/messageAuthor';
import { sessionUserId } from '../lib/inviteRemote';
import { firstContactProfile } from '../lib/inviteProfile';
import {
  NOTE_CATEGORIES,
  SP_KINDS,
  THEME_SUGGESTIONS,
  audienceLabel,
  categoryMeta,
  kindLabel,
  type Audience,
  type CategoryId,
  type KbItem,
  type Message,
  type SpKind,
  type Visit,
} from '../lib/types';
import { CONFIRM_ON_PHONE, emptyThreadCopy, replyFieldLabel } from '../lib/honest';
import { Avatar, Field, Paragraphs, Stars, copyText, useToast } from './ui';
import { TranslatedText } from './TranslatedText';
import { helperLanguageFor } from '../lib/translate';
import { cardLabel, REACTION_CHOICES } from '../lib/inboxRich';
import { Waveform } from './Waveform';
import { PayHandoff } from './PayHandoff';

export function AudienceTags({ audience }: { audience: Audience[] }) {
  if (audience.includes('all')) return <span className="chip">All providers</span>;
  return (
    <>
      {audience.map((kind) => (
        <span className="chip" key={kind}>
          {kindLabel(kind)}
        </span>
      ))}
    </>
  );
}

export function WhyBlock({ item, openDefault = false }: { item: KbItem; openDefault?: boolean }) {
  const [open, setOpen] = useState(openDefault);
  const info = effective(item);
  return (
    <div>
      <button type="button" className="chip-button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        Why relevant
      </button>
      {open ? (
        <div className="why-pop">
          <div>{info.why}</div>
          <ul className="signals">
            {info.signals.map((signal) => (
              <li key={signal}>{signal}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function RelevanceEditor({
  category,
  text,
  mode,
  audience,
  onChange,
}: {
  category: CategoryId;
  text: string;
  mode: 'auto' | 'override';
  audience: Audience[];
  onChange: (next: { mode: 'auto' | 'override'; audience: Audience[] }) => void;
}) {
  const auto = classify(category, text);
  const shown: Audience[] = mode === 'auto' ? auto.audience : audience;
  const toggleKind = (kind: SpKind) => {
    const current: Audience[] = shown.includes('all') ? [] : shown.filter((item) => item !== 'all');
    const next = current.includes(kind) ? current.filter((item) => item !== kind) : [...current, kind];
    onChange({ mode: 'override', audience: next });
  };
  return (
    <div className="stack">
      <div className="cluster">
        <span className="faint">Relevant to</span>
        <AudienceTags audience={shown} />
      </div>
      <p className="why-pop" style={{ margin: 0 }}>
        {mode === 'override' ? `You set these tags yourself. The guess was ${audienceLabel(auto.audience)}. ` : ''}
        {auto.why}
      </p>
      <div className="cluster" role="group" aria-label="Relevant to">
        <button
          type="button"
          className={`chip-button${shown.includes('all') ? ' chip-on' : ''}`}
          aria-pressed={shown.includes('all')}
          onClick={() => onChange({ mode: 'override', audience: ['all'] })}
        >
          All providers
        </button>
        {SP_KINDS.map((kind) => (
          <button
            type="button"
            key={kind.id}
            className={`chip-button${shown.includes(kind.id) ? ' chip-on' : ''}`}
            aria-pressed={shown.includes(kind.id)}
            onClick={() => toggleKind(kind.id)}
          >
            {kind.label}
          </button>
        ))}
        {mode === 'override' ? (
          <button type="button" className="btn btn-small btn-ghost" onClick={() => onChange({ mode: 'auto', audience: auto.audience })}>
            Use suggestion
          </button>
        ) : (
          <span className="faint">Guessed from the wording. Tap a tag to change it.</span>
        )}
      </div>
    </div>
  );
}

export function KbCard({ item, handoff = false }: { item: KbItem; handoff?: boolean }) {
  const { state } = useStore();
  const tags = shareAudience(item, state.providers);
  const preview = handoff ? handoffBody(item) : item.body;
  return (
    <article className={`card kb-card cat-${item.category}`}>
      <Link to={`/knowledge/${item.id}`} className="card-link" style={{ display: 'block', boxShadow: 'none', border: 'none', background: 'transparent', padding: 0 }}>
        <div className="split">
          <span className="kicker" style={{ color: 'var(--cat)' }}>
            {categoryMeta(item.category).label}
          </span>
          {item.images[0] ? (
            <PhotoImg src={item.images[0].src} alt="" style={{ width: 64, height: 48, objectFit: 'cover', borderRadius: 8 }} />
          ) : null}
        </div>
        <h2 style={{ fontSize: 22, margin: '6px 0' }}>{item.title}</h2>
        {contributedByLine(item) ? <p className="muted" style={{ margin: '0 0 8px' }}>{contributedByLine(item)}</p> : null}
        <p className="muted" style={{ margin: '0 0 10px' }}>
          {preview.replace(/\s+/g, ' ').slice(0, 140)}
          {preview.length > 140 ? '…' : ''}
        </p>
      </Link>
      <div className="cluster">
        {isTask(item) ? (
          <>
            <span className="chip">{taskAssigneeLabel(item, state.providers, state.persona === 'provider' ? state.activeSpId : '')}</span>
            {item.taskDoneAt ? <span className="chip">Done</span> : null}
          </>
        ) : tags.length ? <AudienceTags audience={tags} /> : <span className="chip">Only you</span>}
      </div>
    </article>
  );
}

export function PacketView({ kind, items }: { kind: SpKind; items: KbItem[] }) {
  const meta = SP_KINDS.find((row) => row.id === kind)!;
  return (
    <div className="stack-lg">
      <section className="stack">
        <h2 style={{ margin: 0 }}>For {meta.plural}</h2>
        <p className="muted" style={{ margin: 0 }}>
          Notes tagged for this kind of work, gathered across every {meta.label.toLowerCase()} Alex has used.
        </p>
        {items.length ? items.map((item) => <KbCard key={item.id} item={item} />) : <p className="empty">No notes are tagged only for {meta.plural}.</p>}
      </section>
    </div>
  );
}

export interface PhotoEditorHandle {
  hasPending: () => boolean;
  commitPending: () => Promise<KbItem['images'] | null>;
}

export const PhotoEditor = forwardRef<PhotoEditorHandle, {
  item: KbItem;
  onChange?: (images: KbItem['images']) => void;
  locked?: boolean;
  unsaved?: boolean;
  onSaveNote?: (images: KbItem['images']) => boolean | Promise<boolean>;
  onPendingChange?: (pending: boolean) => void;
}>(function PhotoEditor({
  item,
  onChange,
  locked = false,
  unsaved = false,
  onSaveNote,
  onPendingChange,
}, ref) {
  const store = useStore();
  const toast = useToast();
  const previewRef = useRef('');
  const [pending, setPending] = useState<{ file: File; previewUrl: string } | null>(null);
  const [caption, setCaption] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => () => revokePreviewUrl(previewRef.current), []);
  useEffect(() => {
    onPendingChange?.(Boolean(pending));
  }, [pending, onPendingChange]);

  const clearPending = () => {
    revokePreviewUrl(previewRef.current);
    previewRef.current = '';
    setPending(null);
    setCaption('');
    setError('');
    setSaving(false);
  };

  const choose = (file: File | null) => {
    if (!file) return;
    if (item.images.length >= 6) {
      toast('A note holds up to 6 photos.');
      return;
    }
    const problem = imageTypeProblem(file);
    if (problem) {
      toast(problem);
      return;
    }
    revokePreviewUrl(previewRef.current);
    const previewUrl = previewObjectUrl(file);
    previewRef.current = previewUrl;
    setPending({ file, previewUrl });
    setCaption('');
    setError('');
  };

  const attachPending = async (): Promise<KbItem['images'] | null> => {
    if (!pending) return item.images;
    const id = uid('img');
    const src = requireCloudPhotoSrc(await storeAndUploadPhoto(pending.file, id));
    const image = { id, src, caption: caption.replace(/\s+/g, ' ').trim() };
    return [...item.images, image];
  };

  useImperativeHandle(ref, () => ({
    hasPending: () => Boolean(pending),
    commitPending: async () => {
      if (!pending) return item.images;
      setSaving(true);
      setError('');
      try {
        const images = await attachPending();
        clearPending();
        return images;
      } catch (caught) {
        const message = sharedPhotoError(caught) || PHOTO_SHARE_SYNC_FAILED;
        setError(message);
        toast(message);
        setSaving(false);
        return null;
      }
    },
  }));

  const keepPhoto = () => {
    if (!pending || saving) return;
    setSaving(true);
    setError('');
    void (async () => {
      try {
        const images = await attachPending();
        if (!images) {
          setSaving(false);
          return;
        }
        if (onSaveNote) {
          const kept = await onSaveNote(images);
          if (!kept) {
            setSaving(false);
            return;
          }
        } else if (onChange) {
          onChange(images);
        } else {
          const image = images[images.length - 1]!;
          const nextItems = store.state.items.map((row) => (
            row.id === item.id ? { ...row, images, updatedAt: new Date().toISOString() } : row
          ));
          await pushSharedHomeNow({ ...store.state, items: nextItems });
          const added = store.addImage(item.id, image);
          if (added === 'limit') {
            toast('A note holds up to 6 photos.');
            setSaving(false);
            return;
          }
          if (added === 'full') {
            toast(STORAGE_FULL_COPY);
            setSaving(false);
            return;
          }
        }
        toast(PHOTO_SAVED_COPY);
        clearPending();
      } catch (caught) {
        const message = sharedPhotoError(caught) || PHOTO_SHARE_SYNC_FAILED;
        setError(message);
        toast(message);
        setSaving(false);
      }
    })();
  };

  return (
    <div className="stack">
      {remotePhotoLine(item.images) ? <p className="notice">{remotePhotoLine(item.images)}</p> : null}
      {unsaved && item.images.length ? <p className="notice" data-testid="photo-editor-draft">{UNSAVED_PHOTO_COPY}</p> : null}
      {!unsaved && !onChange && item.images.length && !locked ? <p className="faint" data-testid="photo-editor-saved">{SAVED_PHOTO_COPY}</p> : null}
      <div className="photo-grid">
        {item.images.filter((image) => photoOnThisDevice(image.src)).map((image) => (
          <figure className="photo card" key={image.id} style={{ margin: 0 }}>
            <PhotoImg src={image.src} alt={image.caption || item.title} />
            {locked ? (
              image.caption ? <figcaption className="muted">{image.caption}</figcaption> : null
            ) : (
              <Field label="Annotation">
                <input
                  className="inline-input"
                  value={image.caption}
                  placeholder="e.g. this is where the vacuum lives"
                  onChange={(event) => {
                    const nextCaption = event.target.value;
                    if (onChange) onChange(item.images.map((row) => (row.id === image.id ? { ...row, caption: nextCaption } : row)));
                    else store.setCaption(item.id, image.id, nextCaption);
                  }}
                />
              </Field>
            )}
            {!locked ? (
              <button
                type="button"
                className="btn btn-small btn-ghost"
                onClick={() => {
                  if (onChange) onChange(item.images.filter((row) => row.id !== image.id));
                  else store.removeImage(item.id, image.id);
                  void removeStoredPhoto(image.src).catch(() => undefined);
                }}
              >
                Remove photo
              </button>
            ) : null}
          </figure>
        ))}
      </div>
      {pending ? (
        <PhotoConfirmCard
          previewUrl={pending.previewUrl}
          caption={caption}
          onCaption={setCaption}
          saving={saving}
          error={error}
          onSave={keepPhoto}
          onCancel={clearPending}
        />
      ) : null}
      {locked ? null : (
        <label className="btn btn-ghost">
          {saving ? 'Saving…' : 'Add a photo'}
          <input
            type="file"
            accept="image/*"
            hidden
            data-testid="note-add-photo"
            disabled={saving}
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              choose(file);
              event.target.value = '';
            }}
          />
        </label>
      )}
      {!locked && onSaveNote && (pending || item.images.length > 0) ? (
        <button
          type="button"
          className="btn"
          data-testid="save-note-near-photo"
          onClick={() => {
            if (pending) {
              keepPhoto();
              return;
            }
            onSaveNote(item.images);
          }}
        >
          {SAVE_NOTE_LABEL}
        </button>
      ) : null}
    </div>
  );
});

export function PaymentBox({ visit }: { visit: Visit }) {
  const { state, requestPayment, setPaymentStatus } = useStore();
  const { demo, name, address, phone } = useHousehold();
  const toast = useToast();
  const provider = providerById(visit.spId);
  const client = clientById(visit.clientId) ?? (!demo && visit.clientId
    ? householdClient({ id: visit.clientId, name, address, phone })
    : undefined);
  if (!provider || !client) return null;
  const note = `Homebook · ${provider.service} · ${formatRange(visit.start, visit.end)}`;
  const happened = +new Date(visit.start) <= Date.now();
  const showLinks = happened && (state.persona === 'provider' || visit.paymentStatus !== 'unpaid');
  return (
    <section className="card pay-box stack">
      <div className="split">
        <h2 style={{ margin: 0, fontSize: 22 }}>Payment · {money(visit.amount)}</h2>
        <span className="chip">{labelPay(visit.paymentStatus)}</span>
      </div>
      {state.persona === 'provider' && !happened ? (
        <p className="muted" style={{ margin: 0 }}>This visit hasn’t happened yet.</p>
      ) : state.persona === 'provider' ? (
        <>
          <div className="cluster">
            <button type="button" className="btn" onClick={() => requestPayment(visit.id)}>
              Request payment
            </button>
            {visit.paymentStatus !== 'paid' ? (
              <button type="button" className="btn btn-soft" onClick={() => setPaymentStatus(visit.id, 'paid')}>
                Mark paid
              </button>
            ) : (
              <button type="button" className="btn btn-ghost" onClick={() => setPaymentStatus(visit.id, 'unpaid')}>
                Mark unpaid
              </button>
            )}
          </div>
          <p className="faint" style={{ margin: 0 }}>Saved with this home. Venmo and Zelle open outside Homebook. No payment is taken here.</p>
        </>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          {visit.paymentStatus === 'unpaid'
            ? `${provider.name} hasn’t requested payment yet.`
            : visit.paymentStatus === 'paid'
              ? 'Marked paid.'
              : `${provider.name} will see the request on this phone. Venmo and Zelle open outside Homebook.`}
        </p>
      )}
      {showLinks && visit.paymentStatus !== 'paid' && (provider.venmo || provider.zelle) ? (
        <div className="stack">
          {provider.venmo ? (
            <a className="btn" href={venmoUrl(provider.venmo, visit.amount, note)} target="_blank" rel="noreferrer">
              Pay with Venmo · {venmoHandleLabel(provider.venmo)}
            </a>
          ) : null}
          {provider.zelle ? (
            <div className="cluster">
              <input className="inline-input" readOnly value={provider.zelle} aria-label="Zelle email or phone" />
              <button
                type="button"
                className="btn btn-ghost"
                onClick={async () => {
                  const ok = await copyText(`${provider.name} · Zelle ${provider.zelle} · ${money(visit.amount)} · ${note}`);
                  toast(ok ? 'Zelle details copied' : 'Select the Zelle address and copy it.');
                }}
              >
                Copy Zelle
              </button>
            </div>
          ) : null}
          <p className="faint" style={{ margin: 0 }}>
            {provider.zelle ? `Zelle doesn’t have a payment link. The address above is ${provider.name}’s.` : 'Venmo opens outside Homebook.'}
          </p>
        </div>
      ) : null}
      {visit.paymentStatus === 'paid' ? <p className="muted" style={{ margin: 0 }}>Paid · {money(visit.amount)}</p> : null}
    </section>
  );
}

function labelPay(status: Visit['paymentStatus']) {
  if (status === 'paid') return 'Paid';
  if (status === 'requested') return 'Payment requested';
  return 'Unpaid';
}

export function ThemeList({ spId }: { spId: string }) {
  const { state } = useStore();
  const themes = useMemo(() => {
    const map = new Map<string, number>();
    for (const visit of state.visits) {
      if (visit.spId !== spId || !visit.feedback) continue;
      for (const theme of visit.feedback.themes) map.set(theme, (map.get(theme) ?? 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [state.visits, spId]);
  if (!themes.length) return <p className="muted">No feedback themes yet.</p>;
  const max = themes[0][1];
  return (
    <div className="stack">
      {themes.map(([theme, count]) => (
        <div key={theme}>
          <div className="theme-top">
            <span>{theme}</span>
            <span>
              {count} {count === 1 ? 'visit' : 'visits'}
            </span>
          </div>
          <div className="bar" aria-hidden>
            <span style={{ width: `${(count / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function FeedbackEditor({ visit }: { visit: Visit }) {
  const { saveFeedback, state } = useStore();
  const { demo } = useHousehold();
  const toast = useToast();
  const [rating, setRating] = useState(visit.feedback?.rating ?? 0);
  const [comment, setComment] = useState(visit.feedback?.comment ?? '');
  const [themes, setThemes] = useState<string[]>(visit.feedback?.themes ?? []);
  const [custom, setCustom] = useState('');
  if (state.persona !== 'customer' || (demo && visit.clientId !== ALEX_ID)) {
    if (!visit.feedback) return <p className="muted">No feedback on this visit yet.</p>;
    return (
      <div className="stack">
        <Stars value={visit.feedback.rating} />
        <p style={{ margin: 0 }}>{visit.feedback.comment}</p>
        <div className="cluster">
          {visit.feedback.themes.map((theme) => (
            <span className="chip" key={theme}>
              {theme}
            </span>
          ))}
        </div>
      </div>
    );
  }
  const toggle = (theme: string) => {
    setThemes((current) => (current.includes(theme) ? current.filter((item) => item !== theme) : [...current, theme]));
  };
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (!rating) {
          toast('Pick a star rating first.');
          return;
        }
        const merged = [...new Set([...themes, ...extractThemes(comment)])];
        saveFeedback(visit.id, { rating, comment: comment.trim(), themes: merged });
        setThemes(merged);
        toast('Feedback saved');
      }}
    >
      <Stars value={rating} onChange={setRating} />
      <Field label="Comment">
        <textarea
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          onBlur={() => setThemes((current) => [...new Set([...current, ...extractThemes(comment)])])}
          placeholder="What should the next visit remember?"
        />
      </Field>
      <div className="cluster">
        {(demo ? THEME_SUGGESTIONS : ['On time', 'Careful with the home', 'Clear communication', 'Left the place as asked', 'Felt rushed', 'Missed a task']).map((theme) => (
          <button type="button" key={theme} className={`chip-button${themes.includes(theme) ? ' chip-on' : ''}`} aria-pressed={themes.includes(theme)} onClick={() => toggle(theme)}>
            {theme}
          </button>
        ))}
      </div>
      <div className="cluster">
        <input
          className="inline-input"
          value={custom}
          placeholder="Add a theme"
          onChange={(event) => setCustom(event.target.value)}
          aria-label="Add a theme"
        />
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            const theme = custom.trim();
            if (!theme) return;
            setThemes((current) => (current.includes(theme) ? current : [...current, theme]));
            setCustom('');
          }}
        >
          Add theme
        </button>
      </div>
      <button className="btn" type="submit">
        {visit.feedback ? 'Update feedback' : 'Save feedback'}
      </button>
    </form>
  );
}

function EventRequestMessageCard({ message }: { message: Message }) {
  const { state } = useStore();
  const visitId = message.proposal?.visitId ?? '';
  const visit = visitId ? state.visits.find((row) => row.id === visitId) : undefined;
  return (
    <div className="proposal" data-testid="event-request-card">
      <p style={{ margin: 0 }}>{message.body}</p>
      {message.proposal?.status === 'canceled' || message.proposal?.status === 'superseded' ? (
        <p className="muted" style={{ margin: 0 }}>{message.proposal.status === 'superseded' ? 'This request was replaced.' : 'This request was canceled.'}</p>
      ) : state.providers.some((row) => row.id === (state.threads.find((thread) => thread.id === message.threadId)?.spId ?? message.threadId.replace(/^thread-/, '')) && (row.directoryHidden || row.removedAt || row.leftAt || row.active === false)) ? null : <EventRequestActions visit={visit} message={message} />}
      {visitId && message.proposal?.status !== 'canceled' && message.proposal?.status !== 'superseded' ? (
        <Link className="btn btn-small btn-ghost" to={`/visits/${visitId}`}>
          Open event
        </Link>
      ) : null}
    </div>
  );
}

export function ProposalCard({ message }: { message: Message }) {
  const { state, acceptSlot, declineProposal, proposeSlots, markInvited, logSentText } = useStore();
  const { demo, name, address } = useHousehold();
  const toast = useToast();
  const navigate = useNavigate();
  const proposal = message.proposal;
  if (!proposal) return null;
  if (proposal.kind === 'event_request') {
    return <EventRequestMessageCard message={message} />;
  }
  const thread = state.threads.find((row) => row.id === message.threadId);
  const spId = thread?.spId ?? (message.threadId.startsWith('thread-') ? message.threadId.slice('thread-'.length) : '');
  const liveProvider = spId ? state.providers.find((row) => row.id === spId) : undefined;
  const archived = Boolean(liveProvider && (liveProvider.directoryHidden || liveProvider.removedAt || liveProvider.leftAt || liveProvider.active === false));
  const provider = liveProvider ?? (spId ? providerById(spId) : undefined);
  const chosen = proposal.chosen != null ? proposal.slots[proposal.chosen] : undefined;

  if (proposal.status === 'accepted') {
    return (
      <div className="proposal accepted">
        <strong>On the calendar{chosen ? ` · ${formatRange(chosen.start, chosen.end)}` : ''}</strong>
        <div className="cluster">
          {proposal.visitId ? (
            <Link className="btn btn-small" to={`/visits/${proposal.visitId}`}>
              Open the visit
            </Link>
          ) : null}
          {chosen && provider ? (
            <a
              className="btn btn-small btn-ghost"
              href={googleCalendarUrl({
                title: `${provider.service} with ${provider.name}`,
                start: chosen.start,
                end: chosen.end,
                details: 'Booked in Homebook.',
                location: demo ? `${clients[0].address}, ${clients[0].cityLine}` : address,
              })}
              target="_blank"
              rel="noreferrer"
            >
              Add to Google Calendar
            </a>
          ) : null}
        </div>
      </div>
    );
  }
  if (proposal.status === 'declined') {
    return <div className="proposal">Declined. The calendar was left as it was.</div>;
  }

  const visits = state.visits.filter((visit) => visit.spId === thread?.spId);
  const spTurn = state.persona === 'provider' && thread?.spId === state.activeSpId;
  const customerTurn = state.persona === 'customer' && proposal.status === 'proposed';
  const waiting = state.persona === 'customer' && proposal.status === 'pending';

  return (
    <div className="proposal">
      <strong>
        {proposal.kind === 'reschedule' ? 'Reschedule' : 'Booking request'} · {proposal.status === 'pending' ? 'waiting on a reply' : 'times offered'}
      </strong>
      {proposal.slots.length ? (
        <div className="stack">
          {proposal.slots.map((slot, index) => {
            const described = describeSlot(visits, clients, { ...slot, clientId: ALEX_ID }, proposal.visitId);
            const showDecision = !archived && (
              customerTurn || (spTurn && proposal.status === 'pending' && proposal.kind === 'booking'));
            return (
              <div key={`${slot.start}-${index}`} className="card" style={{ padding: 10 }}>
                <div className="split">
                  <span>{formatRange(slot.start, slot.end)}</span>
                  {described.state === 'conflict' || described.state === 'booked' ? <span className="chip">Tight</span> : null}
                </div>
                {described.reason && described.state !== 'open' ? <p className="muted">{described.reason}</p> : null}
                {showDecision && described.state === 'open' ? (
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      const place = demo ? clients.find((client) => client.id === ALEX_ID)?.address : address;
                      const profile = state.persona === 'customer' && provider
                        ? firstContactProfile(provider, { name: demo ? 'Alex' : name, address: place || '' })
                        : undefined;
                      const ask = state.persona === 'customer' && provider
                        ? askForYes({ provider, when: formatRange(slot.start, slot.end), place })
                        : null;
                      if (ask && !ask.ok) {
                        toast(ask.reason);
                        return;
                      }
                      const result = acceptSlot(
                        message.id,
                        index,
                        ask && ask.ok ? { token: ask.token, summary: ask.summary, profile } : undefined,
                      );
                      if (!result.ok) toast(result.reason);
                      else {
                        if (ask && ask.ok) {
                          if (profile && provider) markInvited(provider.id);
                          if (provider) logSentText(provider.id, ask.message);
                          toast(CONFIRM_ON_PHONE);
                        } else toast('Time accepted');
                        navigate(`/visits/${result.visitId}`);
                      }
                    }}
                  >
                    Accept {formatRange(slot.start, slot.end)}
                  </button>
                ) : null}
                {showDecision && described.state !== 'open' ? (
                  <p className="muted">This time can’t be accepted. Offer a different one.</p>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="muted">No alternate times yet.</p>
      )}
      {waiting ? <p className="muted">Waiting for {provider?.name ?? 'them'} to accept or send other times.</p> : null}
      {!archived && spTurn && provider ? <ProposeTimes providerId={provider.id} ignoreVisitId={proposal.visitId} onSend={(slots) => {
        if (proposeSlots(message.id, slots)) toast('Other times sent');
      }} /> : null}
      {!archived && (spTurn || customerTurn || waiting) ? (
        <button type="button" className="btn btn-small btn-ghost" onClick={() => declineProposal(message.id)}>
          {waiting ? 'Cancel request' : 'Decline'}
        </button>
      ) : null}
    </div>
  );
}

function ProposeTimes({
  providerId,
  ignoreVisitId,
  onSend,
}: {
  providerId: string;
  ignoreVisitId?: string;
  onSend: (slots: { start: string; end: string }[]) => void;
}) {
  const provider = providerById(providerId);
  const { state } = useStore();
  const [picked, setPicked] = useState<string[]>([]);
  const toast = useToast();
  if (!provider) return null;
  const visits = state.visits.filter((visit) => visit.spId === provider.id);
  const options = upcomingDays(7)
    .flatMap((day) => slotsOnDay(provider, day))
    .filter((slot) => describeSlot(visits, clients, { ...slot, clientId: ALEX_ID }, ignoreVisitId).state === 'open')
    .slice(0, 8);
  if (!options.length) return <p className="muted">No open times in the next week. The day view shows why the calendar is tight.</p>;
  const toggle = (key: string, on: boolean) => {
    setPicked((current) => (on ? current.filter((item) => item !== key) : [...current, key].slice(0, 3)));
  };
  return (
    <div className="stack">
      <span className="field-label">Propose other times</span>
      {options.map((slot) => {
        const key = slot.start;
        const on = picked.includes(key);
        return (
          <label key={key} className="cluster">
            <input
              className="check"
              type="checkbox"
              checked={on}
              onChange={() => toggle(key, on)}
            />
            {formatRange(slot.start, slot.end)}
          </label>
        );
      })}
      <button
        type="button"
        className="btn btn-small"
        onClick={() => {
          const slots = options.filter((slot) => picked.includes(slot.start));
          if (!slots.length) {
            toast('Pick at least one time to send.');
            return;
          }
          onSend(slots);
        }}
      >
        Send these times
      </button>
    </div>
  );
}

export function SaveOffer({ message }: { message: Message }) {
  const { state, saveInstructionFromMessage, dismissOffer } = useStore();
  const toast = useToast();
  const hit = detectInstruction(message.body, { hasProposal: Boolean(message.proposal) });
  const [title, setTitle] = useState(() => titleFromInstruction(message.body));
  const [category, setCategory] = useState<CategoryId>(() => guessCategory(message.body));
  if (state.persona !== 'customer') return null;
  if (message.from !== 'customer' || message.savedAsKbItemId || state.dismissedOffers.includes(message.id) || !hit.match) return null;
  const preview = classify(category, `${title}\n${message.body}`);
  return (
    <form
      className="offer"
      onSubmit={(event) => {
        event.preventDefault();
        const id = saveInstructionFromMessage(message.id, { title, category });
        if (id) toast('Instruction saved to knowledge base', { href: `/knowledge/${id}`, action: 'View' });
      }}
    >
      <strong>Save this instruction?</strong>
      <p className="muted" style={{ margin: 0 }}>
        It looks like an instruction because {hit.reasons.join(' and ')}. It will be tagged {audienceLabel(preview.audience).toLowerCase()}.
      </p>
      <Field label="Title">
        <input value={title} onChange={(event) => setTitle(event.target.value)} />
      </Field>
      <Field label="Category">
        <select value={category} onChange={(event) => setCategory(event.target.value as CategoryId)}>
          {NOTE_CATEGORIES.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
      </Field>
      <div className="cluster">
        <AudienceTags audience={preview.audience} />
      </div>
      <p className="faint" style={{ margin: 0 }}>{preview.why}</p>
      <div className="cluster">
        <button className="btn btn-small" type="submit">
          Save instruction
        </button>
        <button className="btn btn-small btn-ghost" type="button" onClick={() => dismissOffer(message.id)}>
          Not an instruction
        </button>
      </div>
    </form>
  );
}

function MessageBody({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+|\/#\/yes\/[A-Za-z0-9_-]+)/g);
  return (
    <>
      {parts.map((part, index) => {
        const href = part.startsWith('http') ? part : part.startsWith('/#/yes/') ? part : '';
        if (!href) return <span key={`${part}-${index}`}>{part}</span>;
        const to = href.includes('#/') ? href.slice(href.indexOf('#/') + 1) : href;
        return href.startsWith('http') && !href.includes('#/')
          ? <a key={`${part}-${index}`} href={href} target="_blank" rel="noreferrer">{part}</a>
          : <Link key={`${part}-${index}`} to={to.startsWith('/') ? to : `/${to}`}>{part}</Link>;
      })}
    </>
  );
}

const DEMO_JORDAN_OWNER_IDS = new Set(['msg-jordan-v3-in', 'msg-jordan-v3-out']);

function demoJordanOwnerMessages(): Message[] {
  const day = new Date();
  day.setHours(12, 8, 0, 0);
  const reply = new Date(day);
  reply.setMinutes(9);
  return [
    {
      id: 'msg-jordan-v3-in',
      threadId: 'thread-jordan',
      from: 'provider',
      body: 'Miso is ready! Give her the chewable allergy pill after the walk?',
      createdAt: day.toISOString(),
      seenAt: reply.toISOString(),
      seenBy: 'customer',
    },
    {
      id: 'msg-jordan-v3-out',
      threadId: 'thread-jordan',
      from: 'customer',
      body: 'Yes! Always give 1 green chewable pill after the afternoon walk, tucked in peanut butter.',
      createdAt: reply.toISOString(),
      seenAt: reply.toISOString(),
      seenBy: 'provider',
      savedAsKbItemId: 'kb-miso',
    },
  ];
}

function demoJordanProviderMessages(): Message[] {
  const at = new Date();
  at.setHours(12, 12, 0, 0);
  return [
    {
      id: 'msg-jordan-v3-sarah',
      threadId: 'thread-jordan',
      from: 'customer',
      authorName: 'Sarah (Owner)',
      body: 'Thanks Jordan! Let us know if anything else comes up today.',
      createdAt: at.toISOString(),
      seenAt: at.toISOString(),
      seenBy: 'provider',
    },
  ];
}

function walkerToggleLabel(kind: string, demo: boolean): string {
  if (demo && kind === 'dog_walker') return 'Walker';
  return kindLabel(kind as SpKind);
}

export function ThreadView({ threadId }: { threadId: string }) {
  const { state, sendMessage, markDelivery, saveAsHouseRule, reactToMessage } = useStore();
  const { demo, name } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  useEffect(() => {
    const onError = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail) toast(detail);
    };
    window.addEventListener('homebook:thread-error', onError);
    return () => window.removeEventListener('homebook:thread-error', onError);
  }, [toast]);
  const [text, setText] = useState('');
  const [alsoBook, setAlsoBook] = useState(demo);
  const [selectedMessageId, setSelectedMessageId] = useState('');
  const [houseRuleFor, setHouseRuleFor] = useState('');
  const [viewerUserId, setViewerUserId] = useState('');
  const photoInput = useRef<HTMLInputElement>(null);
  const threadScroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setSelectedMessageId('');
    setHouseRuleFor('');
  }, [threadId]);
  useEffect(() => {
    void sessionUserId().then(setViewerUserId).catch(() => setViewerUserId(''));
  }, []);
  const thread = state.threads.find((row) => row.id === threadId);
  const spId = thread?.spId ?? (threadId.startsWith('thread-') ? threadId.slice('thread-'.length) : '');
  const provider = (spId ? state.providers.find((row) => row.id === spId) : undefined) ?? (spId ? providerById(spId) : undefined);
  const liveMessages = spId ? conversationFor(state, spId).messages : [];
  const demoJordan = demo && spId === 'sp-jordan';
  const extras = liveMessages.filter((message) => !message.id.startsWith('msg-jordan'));
  const designReady = liveMessages.some((message) => message.id === 'msg-jordan-v3-in' || message.id === 'msg-jordan-v3-sarah');
  const designMessages = designReady
    ? liveMessages.filter((message) => state.persona === 'provider'
      ? message.id === 'msg-jordan-v3-sarah' || !message.id.startsWith('msg-jordan')
      : message.id !== 'msg-jordan-v3-sarah' && (message.id.startsWith('msg-jordan-v3') || !message.id.startsWith('msg-jordan')))
    : [...(state.persona === 'provider' ? demoJordanProviderMessages() : demoJordanOwnerMessages()), ...extras];
  const messages = demoJordan ? designMessages : liveMessages;
  useEffect(() => {
    const node = threadScroll.current;
    if (!node) return;
    const stickToLatest = (force = false) => {
      const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 96;
      if (force || nearBottom) node.scrollTop = node.scrollHeight;
    };
    stickToLatest(true);
    const onResize = () => stickToLatest(false);
    const onViewport = () => stickToLatest(true);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    observer?.observe(node);
    window.visualViewport?.addEventListener('resize', onViewport);
    return () => {
      observer?.disconnect();
      window.visualViewport?.removeEventListener('resize', onViewport);
    };
  }, [threadId, messages.length, state.persona]);
  if (!provider) return <p>{REMOVED_THREAD_COPY}</p>;
  if (state.persona === 'provider' && spId !== state.activeSpId) {
    return (
      <div className="notice">
        This thread belongs to {provider.name}. Switch persona to {provider.name.split(' ')[0]} to reply as them.
      </div>
    );
  }
  const hint = state.persona === 'customer' ? detectInstruction(text) : { match: false, reasons: [] as string[] };
  const sendRich = (body: string, extra?: { kind?: Message['kind']; media?: Message['media']; card?: Message['card'] }) => {
    const message = sendMessage(thread?.id ?? threadId, body, extra);
    if (!message) return null;
    if (demo) {
      toast('Saved in this inbox.');
      return message;
    }
    void deliverUnsent({ provider, messages: [message] }).then((result) => {
      markDelivery(result.updates);
      toast(result.notice || (result.updates.some((row) => !row.pending) ? 'Sent.' : 'Only on this device.'));
    });
    return message;
  };
  const toggleCopy = state.persona === 'provider'
    ? 'Request to add to Homebook'
    : `Also add to Homebook (${walkerToggleLabel(provider.kind, demo)})`;
  return (
    <div className="v3-thread" data-testid="rich-thread">
      <h1 className="page-title" hidden>{state.persona === 'provider' ? (name || 'Home') : provider.name}</h1>
      {provider.removedAt || provider.leftAt || provider.directoryHidden || provider.active === false ? <p className="notice">{REMOVED_THREAD_COPY}</p> : null}
      <div className="stack thread-scroll v3-thread-scroll" ref={threadScroll}>
        {messages.map((message) => {
          const mine = message.authorUserId && viewerUserId
            ? message.authorUserId === viewerUserId
            : message.from === state.persona || (state.persona === 'provider' && message.from === 'provider');
          const saved = message.savedAsKbItemId ? state.items.find((item) => item.id === message.savedAsKbItemId) : undefined;
          const readState = message.sendError ? null : messageReadState(message, state.persona, !demo);
          const pendingStatus = message.sendError
            ? message.sendError
            : !readState
              ? deliveryWord(message, !demo, state.persona)
              : '';
          const author = message.id === 'msg-jordan-v3-sarah'
            ? 'Sarah (Owner)'
            : message.id === 'msg-jordan-v3-out'
              ? 'Alex (Owner)'
              : message.id === 'msg-jordan-v3-in'
                ? 'Jordan'
                : messageAuthorLabel({
                    message,
                    viewerUserId,
                    persona: state.persona === 'provider' ? 'provider' : 'customer',
                    demo,
                    providerFirst: provider.name.split(' ')[0] || 'Provider',
                  });
          const clock = demoJordan && DEMO_JORDAN_OWNER_IDS.has(message.id)
            ? (message.id === 'msg-jordan-v3-in' ? '12:08 PM' : '12:09 PM')
            : message.id === 'msg-jordan-v3-sarah'
              ? '12:12 PM'
              : formatMessageTime(message.createdAt);
          const isSelected = selectedMessageId === message.id;
          const toggleMessageActions = (event: React.MouseEvent<HTMLDivElement>) => {
            if ((event.target as HTMLElement).closest('a, button, audio, input')) return;
            setSelectedMessageId((current) => {
              const next = current === message.id ? '' : message.id;
              if (next !== houseRuleFor) setHouseRuleFor('');
              return next;
            });
          };
          const reactionSummary = REACTION_CHOICES
            .map((emoji) => ({ emoji, count: message.reactions?.filter((row) => row.emoji === emoji).length ?? 0 }))
            .filter((row) => row.count > 0);
          return (
            <div key={message.id} id={`msg-${message.id}`} className="stack">
              {message.proposal?.kind === 'event_request' ? null : <div
                className={`bubble v3-bubble ${mine ? 'mine' : ''}${isSelected ? ' is-selected' : ''}`}
                data-testid="message-bubble"
                role="button"
                tabIndex={0}
                aria-expanded={isSelected}
                onClick={toggleMessageActions}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setSelectedMessageId((current) => {
                      const next = current === message.id ? '' : message.id;
                      if (next !== houseRuleFor) setHouseRuleFor('');
                      return next;
                    });
                  }
                }}
              >
                <div className={`v3-bubble-author${mine ? ' mine' : message.from === 'customer' ? ' owner' : ''}`}>
                  <span>{author} · {clock}{pendingStatus ? ` · ${pendingStatus}` : ''}</span>
                  {readState ? (
                    <span
                      className={`msg-read-state${readState === 'Read' ? ' is-read' : ' is-unread'}`}
                      data-testid="msg-read-state"
                    >
                      {readState === 'Read' ? '✓ Read' : 'Unread'}
                    </span>
                  ) : null}
                </div>
                {message.kind === 'voice' ? (
                  <div className="voice-bubble" data-testid="voice-bubble">
                    <Waveform bars={message.media?.waveform ?? []} />
                    {message.media?.mediaId || message.media?.mediaPath ? (
                      <VoicePlayer audioId={message.media.mediaId} mediaPath={message.media.mediaPath} />
                    ) : null}
                    <p style={{ margin: '8px 0 0' }}>{message.media?.transcript || message.body}</p>
                  </div>
                ) : null}
                {message.kind === 'photo' ? (
                  <div className="photo-bubble" data-testid="markup-photo">
                    <PhotoImg src={message.media?.photoSrc || 'images/espresso.svg'} alt="" />
                    {message.media?.markup ? <span className="chip">Marked up</span> : null}
                    <p style={{ margin: '8px 0 0' }}>{message.body}</p>
                  </div>
                ) : null}
                {message.kind === 'card' && message.card ? (
                  <div className="chat-card" data-testid={`card-${message.card.kind}`}>
                    <span className="kicker">{cardLabel(message.card.kind)}</span>
                    <strong>{message.card.title}</strong>
                    <p className="muted" style={{ margin: '6px 0 0' }}>{message.card.body}</p>
                    {message.card.kind === 'reimbursement' && message.card.amount ? (
                      <PayHandoff
                        handles={{ venmo: provider.venmo, zelle: provider.zelle, appleCash: provider.appleCash || provider.phone }}
                        amount={message.card.amount}
                        memo={message.card.title}
                        spId={provider.id}
                      />
                    ) : null}
                  </div>
                ) : null}
                {message.kind !== 'voice' && message.kind !== 'photo' && message.kind !== 'card' ? (() => {
                  const helperLang = helperLanguageFor(provider.id, provider.language);
                  const viewerLang = state.persona === 'provider' ? helperLang : 'en';
                  const sourceLang = message.from === 'provider' ? helperLang : 'en';
                  if (viewerLang === sourceLang) return <MessageBody text={message.body} />;
                  return <TranslatedText text={message.body} from={sourceLang} to={viewerLang} as="span" />;
                })() : null}
                {saved ? (
                  <div className="v3-bubble-saved">📌 Also saved to Homebook › {saved.category} ({(saved.audience ?? []).map((id) => kindLabel(id)).join(', ') || 'Home'})</div>
                ) : null}
              </div>}
              {!isSelected && reactionSummary.length > 0 ? (
                <div className="cluster reaction-summary" data-testid="reaction-summary">
                  {reactionSummary.map((row) => (
                    <span key={row.emoji} className="chip">{row.emoji} {row.count}</span>
                  ))}
                </div>
              ) : null}
              {saved && message.id !== 'msg-jordan-v3-out' ? <div className="faint" hidden>Also saved to Homebook</div> : null}
              {message.savedAsKbItemId && !demoJordan ? <div className="faint">Also saved to Homebook</div> : null}
              {isSelected ? (
                <div className="cluster reaction-row" data-testid="reaction-row">
                  {provider.directoryHidden || provider.removedAt || provider.leftAt || provider.active === false ? null : REACTION_CHOICES.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className={`chip-button${message.reactions?.some((row) => row.emoji === emoji) ? ' chip-on' : ''}`}
                      aria-label={`React ${emoji}`}
                      onClick={() => reactToMessage(message.id, emoji)}
                    >
                      {emoji}{message.reactions?.filter((row) => row.emoji === emoji).length ? ` ${message.reactions.filter((row) => row.emoji === emoji).length}` : ''}
                    </button>
                  ))}
                  {saved ? (
                    <Link to={`/knowledge/${saved.id}`} className="chip">
                      House · {saved.title}
                    </Link>
                  ) : state.persona === 'customer' ? (
                    <button
                      type="button"
                      className="btn btn-small btn-ghost"
                      data-testid="save-house-rule"
                      onClick={() => setHouseRuleFor(message.id)}
                    >
                      Save to Homebook
                    </button>
                  ) : null}
                  {houseRuleFor === message.id ? (
                    <div className="cluster" data-testid="house-rule-audience">
                      <button type="button" className="btn btn-small" onClick={() => {
                        const id = saveAsHouseRule(message.id, 'thread');
                        setHouseRuleFor('');
                        toast(id ? `Saved for ${provider.name} only.` : 'Already saved.');
                      }}>Only {provider.name.split(' ')[0]}</button>
                      <button type="button" className="btn btn-small btn-ghost" onClick={() => {
                        const id = saveAsHouseRule(message.id, 'all');
                        setHouseRuleFor('');
                        toast(id ? 'Saved as a house rule.' : 'Already saved.');
                      }}>Every provider</button>
                      <button type="button" className="btn btn-small btn-ghost" onClick={() => {
                        const id = saveAsHouseRule(message.id, 'only_me');
                        setHouseRuleFor('');
                        toast(id ? 'Saved for only you.' : 'Already saved.');
                      }}>Only me</button>
                    </div>
                  ) : null}
                </div>
              ) : null}
              {demoJordan ? null : <ProposalCard message={message} />}
              {demoJordan || message.body.startsWith('Confirmation link') || message.id.startsWith('sent-') ? null : <SaveOffer message={message} />}
            </div>
          );
        })}
        {demoJordan && state.persona === 'provider' ? (
          <div className="hb-card-sage v3-request-note">
            <div className="split">
              <span className="hb-pill v3-request-pill" style={{ background: '#165B33', color: '#fff' }}>📌 Request Permanent Note</span>
              <span className="v3-request-topic">Pets › Miso</span>
            </div>
            <p>“Miso pulls less with the green step-in harness on the 2nd hook. The blue collar chafes her neck.”</p>
            <div className="v3-request-sent">✓ Sent to Alex & Sarah for Homebook approval</div>
          </div>
        ) : null}
      </div>
      {messages.length === 0 ? <p className="muted">{emptyThreadCopy(demo)}</p> : null}
      {provider.removedAt || provider.leftAt || provider.directoryHidden || provider.active === false ? null : (
      <form
        className="composer v3-composer"
        data-testid="inbox-composer"
        onSubmit={(event) => {
          event.preventDefault();
          const problem = messageLengthProblem(text);
          if (problem) {
            toast(problem);
            return;
          }
          const sent = sendRich(text);
          if (alsoBook && state.persona === 'customer' && sent) {
            saveAsHouseRule(sent.id, 'all');
          }
          setText('');
        }}
      >
        <div className={`v3-homebook-toggle${state.persona === 'provider' ? '' : ' sage'}`}>
          <span>📌 {toggleCopy}</span>
          <button type="button" role="switch" aria-checked={alsoBook} aria-label={state.persona === 'provider' ? 'Request to add to Homebook' : `Also add to Homebook (${kindLabel(provider.kind)})`} className={`hb-toggle${alsoBook ? '' : ' off'}`} onClick={() => setAlsoBook(!alsoBook)} />
        </div>
        <label className="field v3-composer-field">
          <span className="field-label" hidden>{replyFieldLabel({ persona: state.persona, demo, homeName: name, providerFirst: provider.name.split(' ')[0] })}</span>
          <span className="v3-composer-row">
            <input
              value={text}
              maxLength={MESSAGE_MAX}
              onChange={(event) => setText(event.target.value)}
              placeholder={state.persona === 'provider' ? 'Type or dictate…' : `Message ${provider.name.split(' ')[0]}…`}
              aria-label={`Message ${provider.name.split(' ')[0]}`}
            />
            <button type="button" className="v3-mic" aria-label="Photo message" onClick={() => photoInput.current?.click()}>📷</button>
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              hidden
              data-testid="chat-photo"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                const problem = imageTypeProblem(file);
                if (problem) {
                  toast(problem);
                  return;
                }
                void (async () => {
                  try {
                    const imageId = uid('chat');
                    const photoSrc = await storeAndUploadPhoto(file, imageId, 'messages');
                    sendRich(text.trim() || 'Photo', { kind: 'photo', media: { mediaId: imageId, mimeType: 'image/jpeg', photoSrc } });
                    setText('');
                  } catch (caught) {
                    toast(caught instanceof Error ? caught.message : 'That photo could not be sent.');
                  }
                })();
              }}
            />
            <button type="button" className="v3-mic" aria-label="Voice message" onClick={() => navigate(`/voice-message?thread=${encodeURIComponent(threadId)}`)}>🎙</button>
            <button className={`v3-send${state.persona === 'provider' ? ' dark' : ''}`} type="submit" aria-label="Send">↑</button>
          </span>
        </label>
        {text.trim().length > MESSAGE_MAX ? <p className="faint" style={{ margin: 0 }}>{MESSAGE_LIMIT_COPY}</p> : null}
        {hint.match ? (
          <p className="hint">This sounds like an instruction because {hint.reasons.join(' and ')}. You can file it in the house notes after you send.</p>
        ) : null}
      </form>
      )}
    </div>
  );
}

export function VisitSummary({ visit }: { visit: Visit }) {
  const { demo, name, address } = useHousehold();
  const provider = providerById(visit.spId);
  const seeded = clients.find((row) => row.id === visit.clientId);
  const client = seeded ?? (demo ? undefined : { shortName: name || 'Home', neighborhood: address || 'Your home' });
  if (!provider || !client) return null;
  return (
    <Link to={`/visits/${visit.id}`} className="card card-link">
      <div className="split">
        <strong>{formatRange(visit.start, visit.end)}</strong>
        <span className="chip">{visit.status === 'awaiting' ? 'Waiting on confirmation' : visit.status === 'scheduled' ? 'Scheduled' : visit.status === 'completed' ? 'Completed' : 'Cancelled'}</span>
      </div>
      <div className="person" style={{ marginTop: 8 }}>
        <Avatar name={provider.name} color={provider.color} />
        <span>
          {provider.name} · {provider.service}
          <span className="muted" style={{ display: 'block' }}>
            {client.shortName} · {client.neighborhood} · {money(visit.amount)} · {labelPay(visit.paymentStatus)}
          </span>
          {visitAccessRefused(visit) ? <span className="notice notice-bad" role="alert" data-testid="visit-access-refused">The provider doesn't have access.</span> : null}
        </span>
      </div>
    </Link>
  );
}

export function itemBody(item: KbItem) {
  return <Paragraphs text={item.body} />;
}
