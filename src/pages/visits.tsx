import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FeedbackEditor, PaymentBox, ProposalCard, ThemeList, VisitSummary } from '../components/blocks';
import { VoiceFeedbackForm } from '../components/VoiceFeedbackForm';
import { VoiceNoteList } from '../components/VoiceNotes';
import { useOverlayStep } from '../lib/useFlowStep';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { Field, Modal, PageHeader, useToast } from '../components/ui';
import { ALEX_ID, alex, clientById, providerById } from '../data/load';
import { householdClient, visitAccessRefused } from '../lib/household';
import { useHousehold } from '../lib/householdContext';
import { isListedProvider, telHref } from '../lib/providers';
import { useProviderAccess } from '../lib/useProviderAccess';
import { threadIdFor } from '../lib/inbox';
import { googleCalendarUrl, googleMapsDirUrl } from '../lib/links';
import { splitPacketForProvider } from '../lib/packet';
import { useStore } from '../lib/store';
import { askForYes } from '../lib/confirmVisit';
import { firstContactProfile } from '../lib/inviteProfile';
import { formatRange } from '../lib/time';
import { kindLabel } from '../lib/types';
import { recurrenceSummary, upcomingOccurrences } from '../lib/recurrence';
import { CONFIRM_ON_PHONE } from '../lib/honest';
import { KbCard } from '../components/blocks';
import { LiveVisitPanel } from '../components/LiveVisitPanel';
import { EventRequestActions } from '../components/EventRequestActions';
import { voiceRemovalSummary } from '../lib/homeRemoval';
import { PhotoAvatar, ScreenHeader } from '../components/V3Header';
import { liveVisitLabel, visitDeclined } from '../lib/visitLive';
import { AccessLookupNotice } from '../components/AccessLookupNotice';

export function VisitsPage() {
  const { state, saveVisit, markInvited, logSentText } = useStore();
  const { demo, name, address } = useHousehold();
  const access = useProviderAccess(demo);
  const toast = useToast();
  const bookableProviders = state.providers.filter((provider) => isListedProvider(provider) && (demo || access.canBook(provider.id)));
  const [spId, setSpId] = useState('');
  const selectedSpId = bookableProviders.some((provider) => provider.id === spId) ? spId : (bookableProviders[0]?.id ?? '');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const visits = state.visits
    .filter((visit) => {
      if (state.persona === 'provider') return visit.spId === state.activeSpId && Boolean(visit.spId);
      if (demo) return visit.clientId === ALEX_ID;
      return true;
    })
    .sort((a, b) => +new Date(b.start) - +new Date(a.start));
  const waiting = visits.filter((visit) => visit.status === 'awaiting');
  const upcoming = upcomingOccurrences(visits, new Date(), 60, 40);
  const done = visits.filter((visit) => visit.status === 'completed' || visit.status === 'cancelled');
  return (
    <div className="stack-lg">
      <PageHeader
        kicker="Calendar"
        title={state.persona === 'customer' ? 'Visits' : 'All jobs'}
        lede={demo ? (state.persona === 'customer' ? 'Upcoming work, and the notes afterward.' : 'Every stop on the sample calendar.') : state.persona === 'customer' ? 'Log a visit. The list starts empty.' : 'Visits shared with you.'}
      />
      {!demo && state.persona === 'customer' ? (
        <form
          className="card stack"
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            const provider = state.providers.find((person) => person.id === selectedSpId);
            if (!demo && (!provider || !access.canBook(provider.id))) {
              toast('That provider cannot be booked.');
              return;
            }
            const when = formatRange(new Date(`${date}T${startTime}`).toISOString(), new Date(`${date}T${endTime}`).toISOString());
            const profile = provider ? firstContactProfile(provider, { name, address }) : undefined;
            const ask = askForYes({ provider, when, place: address });
            if (!ask.ok) {
              toast(ask.reason);
              return;
            }
            const result = saveVisit({
              spId: selectedSpId,
              start: new Date(`${date}T${startTime}`).toISOString(),
              end: new Date(`${date}T${endTime}`).toISOString(),
              confirmToken: ask.token,
              confirmSummary: ask.summary,
              confirmProfile: profile,
            });
            if (!result.ok) {
              toast(result.reason);
              return;
            }
            if (profile && provider) markInvited(provider.id);
            if (provider) logSentText(provider.id, `Please confirm: ${ask.summary}`);
            toast(CONFIRM_ON_PHONE);
          }}
        >
          <h2 style={{ margin: 0 }}>Log a visit</h2>
          {!demo && access.error ? <AccessLookupNotice message={access.error} onRetry={access.retry} /> : null}
          {!access.error && state.providers.length === 0 ? <p className="muted">Add a provider first.</p> : null}
          {!access.error ? <label className="field">
            <span className="field-label">Provider</span>
            <select value={selectedSpId} onChange={(event) => setSpId(event.target.value)}>
              <option value="">Choose</option>
              {bookableProviders.map((provider) => (
                <option key={provider.id} value={provider.id}>{provider.name}</option>
              ))}
            </select>
          </label> : null}
          <label className="field">
            <span className="field-label">Date</span>
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <div className="cluster">
            <label className="field">
              <span className="field-label">Start</span>
              <input type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">End</span>
              <input type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} />
            </label>
          </div>
          <FormActions label="Add visit" />
          <p className="faint">At {address || 'your home'}.</p>
        </form>
      ) : null}
      {waiting.length ? (
        <section className="stack">
          <h2 style={{ margin: 0 }}>Waiting on confirmation</h2>
          <p className="muted">These visits are waiting on confirmation.</p>
          {waiting.map((visit) => (
            <VisitSummary key={visit.id} visit={visit} />
          ))}
        </section>
      ) : null}
      <section className="stack">
        <h2 style={{ margin: 0 }}>Scheduled</h2>
        {upcoming.map((visit) => (
          <VisitSummary key={visit.occurrenceKey} visit={visit} />
        ))}
        {upcoming.length === 0 ? <p className="empty">Nothing scheduled.</p> : null}
      </section>
      <section className="stack">
        <h2 style={{ margin: 0 }}>Past and cancelled</h2>
        {done.map((visit) => (
          <VisitSummary key={visit.id} visit={visit} />
        ))}
      </section>
    </div>
  );
}

export function VisitPage() {
  const { id = '' } = useParams();
  const { state, requestReschedule, cancelVisit, markCompleted, removeVoiceNote } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const { demo, name, address, phone } = useHousehold();
  const found = state.visits.find((row) => row.id === id);
  const visit = found && (state.persona !== 'provider' || (found.spId && found.spId === state.activeSpId)) ? found : undefined;
  const liveNow = Boolean(visit && state.persona === 'provider' && visit.checkedInAt && !visit.checkedOutAt && visit.status !== 'cancelled' && visit.status !== 'completed');
  const [note, setNote] = useState('Something came up — can we move this?');
  const [ask, setAsk] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmVoiceId, setConfirmVoiceId] = useState('');
  useEffect(() => {
    const onError = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail) toast(detail);
    };
    window.addEventListener('homebook:thread-error', onError);
    return () => window.removeEventListener('homebook:thread-error', onError);
  }, [toast]);
  useOverlayStep(ask ? 'reschedule-visit' : confirmCancel ? 'cancel-visit' : null);
  if (!visit) return <PageHeader title="That visit isn’t on the calendar" />;
  const listedProvider = state.providers.find((row) => row.id === visit.spId);
  const provider = listedProvider ?? providerById(visit.spId) ?? {
    id: visit.spId || 'none',
    name: visit.title || 'Home visit',
    kind: 'other' as const,
    service: 'Visit',
    bio: '',
    rate: visit.amount,
    durationMin: 60,
    venmo: '',
    zelle: '',
    phone: '',
    active: true,
    bookable: false,
    color: '#1f4d3c',
    slotTemplates: [],
  };
  const client = clientById(visit.clientId) ?? householdClient({ id: visit.clientId || 'self', name, address, phone });
  if (!client) return <PageHeader title="That visit isn’t on the calendar" />;
  const thread = state.threads.find((row) => row.spId === visit.spId);
  const proposalMessage = state.messages.find(
    (message) => message.proposal?.visitId === visit.id && message.proposal.status !== 'declined',
  );
  const packet = client.fullKnowledgeBase ? splitPacketForProvider(state.items, provider) : null;
  const calendar = googleCalendarUrl({
    title: `${provider.service} · ${client.shortName}`,
    start: visit.start,
    end: visit.end,
    details: `Homebook visit with ${provider.name}.`,
    location: `${client.address}, ${client.cityLine}`,
  });
  const map = googleMapsDirUrl([client]);

  const declined = visitDeclined(visit);
  const visitStarted = visit.status === 'completed' || Boolean(visit.checkedInAt) || +new Date(visit.start) <= Date.now();
  const canLeaveFeedback = visit.status !== 'cancelled' && visit.status !== 'awaiting' && !declined && visitStarted;

  return (
    <div className={liveNow ? 'flow08-page' : 'stack-lg'}>
      <ScreenHeader
        title={
          liveNow
            ? `${name || 'Home'} · Live`
            : visit.status === 'awaiting'
              ? (state.persona === 'provider' ? 'Confirm Appointment' : `${provider.name} · Awaiting Confirmation`)
              : visit.status === 'cancelled'
                ? `${provider.name} · Cancelled`
                : declined
                  ? `${provider.name} · Rejected`
                : visit.checkedOutAt || visit.status === 'completed'
                  ? `${provider.name} · Checked out`
                  : `${provider.name} · Visit`
        }
        sub={liveNow ? `${provider.name} · ${provider.service || kindLabel(provider.kind)}` : state.persona === 'provider' && visit.checkedInAt ? `${provider.name} · ${provider.service}` : formatRange(visit.start, visit.end)}
        backTo={state.persona === 'provider' ? '/sp' : '/schedule'}
        right={<span className={`hb-pill${liveNow ? ' flow08-pill-on' : ' hb-pill-warn'}`}>{visit.status === 'awaiting' ? 'Awaiting' : liveNow ? '● LIVE' : visit.status === 'cancelled' ? 'Cancelled' : declined ? 'Rejected' : visit.checkedOutAt || visit.status === 'completed' ? 'Checked out' : visit.checkedInAt ? 'Here now' : liveVisitLabel(visit)}</span>}
      />
      {liveNow ? null : (
      <div className="hb-card-forest person">
        <PhotoAvatar name={provider.name} />
        <div>
          <strong>{provider.name} · {provider.service}</strong>
          <div style={{ color: '#D6ECDF', fontSize: 12 }}>{client.shortName} · {formatRange(visit.start, visit.end)}</div>
          {visit.recurrence && visit.recurrence !== 'none' ? (
            <div style={{ color: '#D6ECDF', fontSize: 12 }} data-testid="visit-recurrence-summary">{recurrenceSummary(visit)}</div>
          ) : null}
        </div>
      </div>
      )}
      {liveNow ? null : (
      <div className="card stack">
        <div>
          {client.address}, {client.neighborhood}
        </div>
        {!demo && (state.persona === 'customer' ? provider.phone : phone) ? (
          <a className="btn btn-ghost" href={telHref(state.persona === 'customer' ? provider.phone! : phone)}>
            Call {state.persona === 'customer' ? provider.phone : phone}
          </a>
        ) : null}
        <div className="cluster">
          {declined ? null : (
          <a className={visit.status === 'awaiting' ? 'btn btn-ghost' : 'btn'} href={calendar} target="_blank" rel="noreferrer">
            Add to Google Calendar
          </a>
          )}
          {client.lat ? (
            <a className="btn btn-ghost" href={map} target="_blank" rel="noreferrer">
              Open in Google Maps
            </a>
          ) : null}
          {thread ? (
            <Link className="btn btn-ghost" to={`/messages/${thread.id}`}>
              Message
            </Link>
          ) : null}
        </div>
        {visit.eventStatus ? <EventRequestActions visit={visit} /> : null}
        {visitAccessRefused(visit) ? <p className="notice notice-bad" role="alert" data-testid="visit-access-refused">The provider doesn't have access.</p> : null}
        {visit.requestFailed ? <p className="notice notice-bad" role="alert" data-testid="visit-request-failed">This request was not sent. Try again.</p> : null}
        {visit.status === 'awaiting' && !visit.eventStatus ? <p className="muted">Waiting on confirmation in Homebook.</p> : null}
        {visit.status === 'awaiting' && visit.confirmToken && visit.eventStatus !== 'confirmed' && visit.eventStatus !== 'rejected' && state.persona === 'provider' ? (
          <Link className="btn" to={`/yes/${visit.confirmToken}`}>Confirm this visit</Link>
        ) : null}
        {!declined && (visit.status === 'scheduled' || visit.status === 'awaiting') ? (
          <div className="cluster">
            {visit.status === 'scheduled' ? (
              <button type="button" className="btn btn-soft" onClick={() => markCompleted(visit.id)}>
                Mark completed
              </button>
            ) : null}
            {visit.status === 'scheduled' && state.persona === 'customer' && (!demo || visit.clientId === ALEX_ID) ? (
              proposalMessage ? (
                <Link className="btn btn-ghost" to={`/messages/${proposalMessage.threadId}?message=${proposalMessage.id}`}>
                  Reschedule in progress
                </Link>
              ) : (
                <button type="button" className="btn btn-ghost" onClick={() => setAsk(true)}>
                  Request reschedule
                </button>
              )
            ) : null}
            <button type="button" className="btn btn-danger" onClick={() => setConfirmCancel(true)}>
              Cancel visit
            </button>
          </div>
        ) : null}
      </div>
      )}
      {proposalMessage ? <ProposalCard message={proposalMessage} /> : null}
      {visit.status !== 'cancelled' && visit.status !== 'awaiting' && !declined ? <LiveVisitPanel visit={state.visits.find((row) => row.id === visit.id) ?? visit} /> : null}
      {liveNow || declined ? null : <PaymentBox visit={visit} />}
      {liveNow ? null : (
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Feedback</h2>
        {visit.status === 'cancelled' || declined ? (
          <p className="muted">{declined ? 'Rejected visits don’t take feedback.' : 'Cancelled visits don’t take feedback.'}</p>
        ) : !canLeaveFeedback ? (
          <p className="muted" style={{ margin: 0 }}>Feedback unlocks once this visit has started or been completed.</p>
        ) : (
          <FeedbackEditor visit={visit} />
        )}
        <VoiceNoteList
          notes={state.voiceNotes.filter((note) => note.visitId === visit.id)}
          onRemove={state.persona === 'customer' ? (noteId) => setConfirmVoiceId(noteId) : undefined}
        />
      </section>
      )}
      {state.persona === 'customer' && canLeaveFeedback ? (
        <VoiceFeedbackForm spId={visit.spId} visitId={visit.id} heading="Voice feedback for this visit" />
      ) : null}
      {state.persona === 'customer' ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Themes across {provider.name.split(' ')[0]}’s visits</h2>
          <ThemeList spId={provider.id} />
          {listedProvider ? (
            <Link to={`/providers/${listedProvider.id}`}>Open the full timeline</Link>
          ) : (
            <p className="muted">This visit is not tied to a provider in this home.</p>
          )}
        </section>
      ) : null}
      {state.persona === 'provider' && !liveNow ? (
        <section className="stack">
          <h2 style={{ margin: 0 }}>What to know before you arrive</h2>
          {packet ? (
            <>
              <p className="muted">
                {packet.specific.length} notes for {kindLabel(provider.kind).toLowerCase()}s and {packet.universal.length} for every provider.
              </p>
              {[...packet.specific, ...packet.universal].map((item) => (
                <KbCard key={item.id} item={item} />
              ))}
            </>
          ) : (
            <div className="card">
              <p>{client.accessNote}</p>
              <p className="muted">A full household file is in the demo for Alex Chen. Other stops carry this access note.</p>
            </div>
          )}
        </section>
      ) : null}
      {ask ? (
        <Modal title="Request reschedule" onClose={() => setAsk(false)}>
          <h2>Ask {provider.name.split(' ')[0]} for a new time</h2>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              const messageId = requestReschedule(visit.id, note);
              if (!messageId) {
                toast('That visit can’t be moved.');
                return;
              }
              const targetThreadId = thread?.id ?? threadIdFor(visit.spId);
              toast('Reschedule requested');
              navigate(`/messages/${targetThreadId}?message=${messageId}`);
            }}
          >
            <Field label="Note">
              <textarea value={note} onChange={(event) => setNote(event.target.value)} />
            </Field>
            <button className="btn" type="submit">
              Send request
            </button>
          </form>
        </Modal>
      ) : null}
      {confirmCancel ? (
        <Modal title="Cancel visit" onClose={() => setConfirmCancel(false)}>
          <h2>Cancel this visit?</h2>
          <p className="muted">The other person gets a notification. The slot opens up again.</p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                cancelVisit(visit.id);
                setConfirmCancel(false);
                toast('Visit cancelled');
              }}
            >
              Cancel visit
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmCancel(false)}>
              Keep it
            </button>
          </div>
        </Modal>
      ) : null}
      {visit.clientId === ALEX_ID && state.persona === 'customer' ? (
        <p className="faint">
          {provider.name} can see the {kindLabel(provider.kind).toLowerCase()} packet for {alex.neighborhood}.{' '}
          <Link to={`/packet/${provider.kind}`}>Preview it</Link>.
        </p>
      ) : null}
      {confirmVoiceId ? (
        <Modal title="Remove voice note" onClose={() => setConfirmVoiceId('')}>
          <h2>Remove this voice note?</h2>
          <p className="muted">{voiceRemovalSummary()}</p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                if (!removeVoiceNote(confirmVoiceId)) {
                  toast('Could not save on this device.');
                  return;
                }
                setConfirmVoiceId('');
                toast('Voice note removed');
              }}
            >
              Remove voice note
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmVoiceId('')}>Keep it</button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
