import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FeedbackEditor, PaymentBox, ProposalCard, ThemeList, VisitSummary } from '../components/blocks';
import { VoiceFeedbackForm } from '../components/VoiceFeedbackForm';
import { VoiceNoteList } from '../components/VoiceNotes';
import { useOverlayStep } from '../lib/useFlowStep';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { Field, Modal, PageHeader, copyText, useToast } from '../components/ui';
import { ALEX_ID, HOME_CLIENT_ID, alex, clientById, providerById } from '../data/load';
import { useHousehold } from '../lib/householdContext';
import { telHref } from '../lib/providers';
import { googleCalendarUrl, googleMapsDirUrl } from '../lib/links';
import { splitPacket } from '../lib/packet';
import { useStore } from '../lib/store';
import { askForYes } from '../lib/confirmVisit';
import { firstContactProfile } from '../lib/inviteProfile';
import { formatRange, money } from '../lib/time';
import { kindLabel } from '../lib/types';
import { CONFIRM_ON_PHONE } from '../lib/honest';
import { KbCard } from '../components/blocks';

export function VisitsPage() {
  const { state, saveVisit, markInvited, logSentText } = useStore();
  const { demo, name, address } = useHousehold();
  const toast = useToast();
  const [spId, setSpId] = useState(state.providers[0]?.id ?? '');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const visits = state.visits
    .filter((visit) => (demo ? (state.persona === 'customer' ? visit.clientId === ALEX_ID : visit.spId === state.activeSpId) : true))
    .sort((a, b) => +new Date(b.start) - +new Date(a.start));
  const waiting = visits.filter((visit) => visit.status === 'awaiting');
  const upcoming = visits.filter((visit) => visit.status === 'scheduled');
  const done = visits.filter((visit) => visit.status === 'completed' || visit.status === 'cancelled');
  return (
    <div className="stack-lg">
      <PageHeader
        kicker="Calendar"
        title={state.persona === 'customer' ? 'Visits' : 'All jobs'}
        lede={demo ? (state.persona === 'customer' ? 'Upcoming work, and the notes afterward.' : 'Every stop on the sample calendar.') : 'Log a visit. The list starts empty.'}
      />
      {!demo && state.persona === 'customer' ? (
        <form
          className="card stack"
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            const provider = state.providers.find((person) => person.id === spId);
            const when = formatRange(new Date(`${date}T${startTime}`).toISOString(), new Date(`${date}T${endTime}`).toISOString());
            const profile = provider ? firstContactProfile(provider, { name, address }) : undefined;
            const ask = askForYes({ provider, when, place: address });
            if (!ask.ok) {
              toast(ask.reason);
              return;
            }
            const result = saveVisit({
              spId,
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
            if (provider) logSentText(provider.id, `Confirmation link, not sent as a text: ${ask.link}`);
            void copyText(ask.link).then((copied) => {
              toast(copied ? `${CONFIRM_ON_PHONE} The link is copied.` : CONFIRM_ON_PHONE);
            });
          }}
        >
          <h2 style={{ margin: 0 }}>Log a visit</h2>
          {state.providers.length === 0 ? <p className="muted">Add a provider first.</p> : null}
          <label className="field">
            <span className="field-label">Provider</span>
            <select value={spId} onChange={(event) => setSpId(event.target.value)}>
              <option value="">Choose</option>
              {state.providers.map((provider) => (
                <option key={provider.id} value={provider.id}>{provider.name}</option>
              ))}
            </select>
          </label>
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
          <p className="muted">These are not booked yet. Copy the confirmation link from the visit and send it yourself. Nothing was texted.</p>
          {waiting.map((visit) => (
            <VisitSummary key={visit.id} visit={visit} />
          ))}
        </section>
      ) : null}
      <section className="stack">
        <h2 style={{ margin: 0 }}>Scheduled</h2>
        {upcoming.map((visit) => (
          <VisitSummary key={visit.id} visit={visit} />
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
  const { state, requestReschedule, cancelVisit, markCompleted } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const { demo, name, address, phone } = useHousehold();
  const visit = state.visits.find((row) => row.id === id);
  const [note, setNote] = useState('Something came up — can we move this?');
  const [ask, setAsk] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  useOverlayStep(ask ? 'reschedule-visit' : confirmCancel ? 'cancel-visit' : null);
  if (!visit) return <PageHeader title="That visit isn’t on the calendar" />;
  const provider = providerById(visit.spId);
  const client = clientById(visit.clientId) ?? (!demo && (visit.clientId === HOME_CLIENT_ID || visit.clientId)
    ? {
        id: visit.clientId,
        name: name || 'Home',
        shortName: name || 'Home',
        address: address || 'Your home',
        neighborhood: '',
        cityLine: '',
        lat: 0,
        lng: 0,
        phone,
        accessNote: '',
        fullKnowledgeBase: true,
      }
    : undefined);
  if (!provider || !client) return <PageHeader title="That visit isn’t on the calendar" />;
  const thread = state.threads.find((row) => row.spId === visit.spId);
  const proposalMessage = state.messages.find(
    (message) => message.proposal?.visitId === visit.id && message.proposal.status !== 'declined',
  );
  const packet = client.fullKnowledgeBase ? splitPacket(state.items, provider.kind) : null;
  const calendar = googleCalendarUrl({
    title: `${provider.service} · ${client.shortName}`,
    start: visit.start,
    end: visit.end,
    details: `Homebook visit with ${provider.name}.`,
    location: `${client.address}, ${client.cityLine}`,
  });
  const map = googleMapsDirUrl([client]);

  return (
    <div className="stack-lg">
      <PageHeader
        kicker={provider.service}
        title={`${provider.name} · ${formatRange(visit.start, visit.end)}`}
        lede={
          visit.status === 'awaiting'
            ? 'Not booked yet. Copy the confirmation link and send it yourself. Nothing was texted.'
            : `${client.shortName} · ${kindLabel(provider.kind)} · ${money(visit.amount)} · ${visit.status}`
        }
        back={{ to: state.persona === 'provider' ? '/sp' : '/visits', label: state.persona === 'provider' ? 'Today' : 'Visits' }}
      />
      <div className="card stack">
        <div>
          {client.address}, {client.neighborhood}
        </div>
        {!demo && phone ? <a className="btn btn-ghost" href={telHref(phone)}>Call {phone}</a> : null}
        <div className="cluster">
          <a className={visit.status === 'awaiting' ? 'btn btn-ghost' : 'btn'} href={calendar} target="_blank" rel="noreferrer">
            Add to Google Calendar
          </a>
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
        {visit.status === 'awaiting' && visit.confirmToken ? (
          <button
            type="button"
            className="btn"
            onClick={() => {
              const link = `${window.location.origin}${import.meta.env.BASE_URL || '/'}#/yes/${visit.confirmToken}`;
              void copyText(link).then((copied) => toast(copied ? 'Confirmation link copied. Nothing was texted.' : 'Select the link from the visit and copy it.'));
            }}
          >
            Copy confirmation link
          </button>
        ) : null}
        {visit.status === 'awaiting' ? <p className="muted">Not booked yet. Nothing was texted. Send the copied link yourself.</p> : null}
        {visit.status === 'scheduled' || visit.status === 'awaiting' ? (
          <div className="cluster">
            {visit.status === 'scheduled' ? (
              <button type="button" className="btn btn-soft" onClick={() => markCompleted(visit.id)}>
                Mark completed
              </button>
            ) : null}
            {state.persona === 'customer' && (!demo || visit.clientId === ALEX_ID) ? (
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
      {proposalMessage ? <ProposalCard message={proposalMessage} /> : null}
      <PaymentBox visit={visit} />
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Feedback</h2>
        {visit.status === 'cancelled' ? <p className="muted">Cancelled visits don’t take feedback.</p> : <FeedbackEditor visit={visit} />}
        <VoiceNoteList notes={state.voiceNotes.filter((note) => note.visitId === visit.id)} />
      </section>
      {state.persona === 'customer' && visit.status !== 'cancelled' ? (
        <VoiceFeedbackForm spId={visit.spId} visitId={visit.id} heading="Voice feedback for this visit" />
      ) : null}
      {state.persona === 'customer' ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Themes across {provider.name.split(' ')[0]}’s visits</h2>
          <ThemeList spId={provider.id} />
          <Link to={`/providers/${provider.id}`}>Open the full timeline</Link>
        </section>
      ) : null}
      {state.persona === 'provider' ? (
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
              if (!messageId || !thread) {
                toast('That visit can’t be moved.');
                return;
              }
              toast('Reschedule requested');
              navigate(`/messages/${thread.id}?message=${messageId}`);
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
    </div>
  );
}
