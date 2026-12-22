import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ThemeList, VisitSummary } from '../components/blocks';
import { VoiceNoteList } from '../components/VoiceNotes';
import { useOverlayStep } from '../lib/useFlowStep';
import { Avatar, PageHeader, Stars, copyText, useToast } from '../components/ui';
import { ALEX_ID, alex, clients, providerById } from '../data/load';
import { useHousehold } from '../lib/householdContext';
import { isListedProvider, mailHref, telHref, tradeFromKind, tradeLabel, websiteHref } from '../lib/providers';
import { canMaintainHome } from '../lib/honest';
import { askForYes } from '../lib/confirmVisit';
import { firstContactProfile } from '../lib/inviteProfile';
import { inviteProviderNow } from '../lib/homeMessages';
import { googleCalendarUrl } from '../lib/links';
import { handoffBody, instructionsFor } from '../lib/homeNotes';
import { messagePath, threadIdFor } from '../lib/inbox';
import { CONFIRM_ON_PHONE } from '../lib/honest';
import { averageRating } from '../lib/packet';
import { describeSlot, slotsOnDay } from '../lib/schedule';
import { useStore } from '../lib/store';
import { addMinutes, formatRange, formatTime, money, upcomingDays, withTime } from '../lib/time';
import { kindLabel } from '../lib/types';
import { MagicInviteSheet } from '../components/MagicInviteSheet';
import { CoOwnerPanel } from '../components/CoOwnerPanel';
import { HelperInvitesPanel } from '../components/HelperInvitesPanel';
import { readMagicInvites } from '../lib/magicInvite';

function pendingInviteFor(provider: { email?: string; phone?: string }): boolean {
  const email = (provider.email ?? '').trim().toLowerCase();
  const phone = (provider.phone ?? '').replace(/\D/g, '');
  return readMagicInvites().some((invite) => {
    if (invite.acceptedAt || invite.role === 'co_owner') return false;
    const contact = invite.contact.trim().toLowerCase();
    return (email && contact === email) || (phone && contact.replace(/\D/g, '') === phone);
  });
}
import { VendorPassManager } from './vendorPass';
import { ReimbursePanel } from '../components/ReimbursePanel';

export function ProvidersPage() {
  const { state } = useStore();
  const { demo, name, address } = useHousehold();
  const [params, setParams] = useSearchParams();
  const inviteOpen = params.get('invite') === '1';
  const [helperInviteTick, setHelperInviteTick] = useState(0);
  return (
    <div className="stack-lg">
      <PageHeader kicker="People" title={demo ? 'Who comes here' : 'People'} lede={demo ? 'The people already here, plus anyone you add.' : state.providers.filter(isListedProvider).length ? `${state.providers.filter(isListedProvider).length} ${state.providers.filter(isListedProvider).length === 1 ? 'person' : 'people'} in this home.` : 'No one here yet. Add who works here.'}>
        {state.persona === 'customer' ? (
          <div className="cluster">
            <button className="btn" type="button" onClick={() => setParams({ invite: '1' })}>Invite helper</button>
            <Link className="btn btn-ghost" to="/providers/new">Add manually</Link>
          </div>
        ) : null}
      </PageHeader>
      {state.persona === 'customer' ? <CoOwnerPanel demo={demo} /> : null}
      {state.persona === 'customer' ? <HelperInvitesPanel demo={demo} refreshKey={helperInviteTick} /> : null}
      {state.persona === 'customer' ? <ReimbursePanel /> : null}
      {state.persona === 'customer' ? <VendorPassManager /> : null}
      {inviteOpen && state.persona === 'customer' ? (
        <MagicInviteSheet
          homeName={name || (demo ? 'Chelsea apartment' : 'Home')}
          address={address}
          onClose={() => setParams({})}
          onSent={() => setHelperInviteTick((value) => value + 1)}
        />
      ) : null}
      {!demo ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>My home</h2>
          <p className="muted" style={{ margin: 0 }}>
            Notes and instructions for the apartment live here. Choose which of these people each one is for.
          </p>
          <Link className="btn" to="/house" data-testid="open-my-home">Open my home</Link>
        </section>
      ) : null}
      {state.providers.filter(isListedProvider).length === 0 ? <p className="empty">No providers yet. Add the first person who works in your home.</p> : null}
      {state.providers.filter(isListedProvider).map((provider) => {
        const rating = averageRating(state.visits, provider.id);
        const next = state.visits
          .filter((visit) => visit.spId === provider.id && (demo ? visit.clientId === ALEX_ID : true) && visit.status === 'scheduled')
          .sort((a, b) => +new Date(a.start) - +new Date(b.start))[0];
        return (
          <article key={provider.id} className="card stack">
            <div className="person">
              <Avatar name={provider.name} color={provider.color} large />
              <div>
                <h2 style={{ margin: 0, fontSize: 26 }}>{provider.name}</h2>
                <div className="muted">
                  {provider.company ? `${provider.company} · ` : ''}
                  {tradeLabel(provider.trade ?? tradeFromKind(provider.kind))}
                  {provider.rate ? ` · ${money(provider.rate)}` : ''} · {provider.removedAt ? 'Removed' : pendingInviteFor(provider) ? 'Invited' : provider.active ? 'Active' : 'Past provider'}
                </div>
                {rating ? (
                  <div className="cluster">
                    <Stars value={Math.round(rating)} />
                    <span className="faint">{rating.toFixed(1)}</span>
                  </div>
                ) : null}
              </div>
            </div>
            <p style={{ margin: 0 }}>{provider.bio}</p>
            {next ? <div className="muted">{demo ? 'Next with Alex' : 'Next visit'}: {formatRange(next.start, next.end)}</div> : null}
            <div className="cluster">
              <Link className="btn" to={`/providers/${provider.id}`}>
                Profile and feedback
              </Link>
              {state.threads.some((thread) => thread.spId === provider.id) ? (
                <Link className="btn btn-ghost" to={messagePath(provider.id, state.threads)}>
                  Message
                </Link>
              ) : null}
              {provider.bookable && canMaintainHome({ demo, persona: state.persona }) ? (
                <Link className="btn btn-soft" to={demo ? `/book/${provider.id}` : '/visits'}>
                  {demo ? 'Book a visit' : 'Log a visit'}
                </Link>
              ) : provider.bookable ? null : (
                <Link className="btn btn-soft" to={`/packet/${provider.kind}`}>
                  Open their packet
                </Link>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function ProviderPage() {
  const { spId = '' } = useParams();
  const { state } = useStore();
  const { demo } = useHousehold();
  const toast = useToast();
  const provider = state.providers.find((person) => person.id === spId);
  if (!provider) return <PageHeader title={demo ? 'That provider isn’t in the demo' : 'That provider isn’t in this home'} />;
  const visits = state.visits
    .filter((visit) => visit.spId === provider.id && (demo ? visit.clientId === ALEX_ID : true))
    .sort((a, b) => +new Date(b.start) - +new Date(a.start));
  const rating = averageRating(state.visits, provider.id);
  return (
    <div className="stack-lg">
      <PageHeader
        kicker={tradeLabel(provider.trade ?? tradeFromKind(provider.kind))}
        title={provider.name}
        lede={provider.company ? `${provider.company}${provider.bio ? `. ${provider.bio}` : ''}` : provider.bio}
        back={{ to: '/providers', label: 'People' }}
      />
      <div className="cluster">
        {rating ? <Stars value={Math.round(rating)} /> : null}
        {provider.rate ? <span className="chip">{money(provider.rate)} a visit</span> : null}
        {state.persona === 'customer' ? (
          <Link className="btn btn-small" to={`/providers/${provider.id}/edit`}>Edit</Link>
        ) : null}
        {state.threads.some((thread) => thread.spId === provider.id) ? (
          <Link className="btn btn-small" to={messagePath(provider.id, state.threads)}>
            Message
          </Link>
        ) : null}
        {provider.bookable && canMaintainHome({ demo, persona: state.persona }) ? (
          <Link className="btn btn-small btn-soft" to={`/book/${provider.id}`}>
            Book a visit
          </Link>
        ) : null}
        <Link className={`btn btn-small ${provider.bookable ? 'btn-ghost' : 'btn-soft'}`} to={`/packet/${provider.kind}`}>
          {provider.bookable ? `What ${provider.name.split(' ')[0]} can see` : 'Open their packet'}
        </Link>
      </div>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Instructions</h2>
        {instructionsFor(state.items, provider).length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Nothing is assigned to {provider.name.split(' ')[0]} yet.</p>
        ) : (
          instructionsFor(state.items, provider).map((item) => (
            <Link key={item.id} to={`/knowledge/${item.id}`} className="card card-link">
              <strong>{item.title || 'Untitled note'}</strong>
              <div className="muted">{handoffBody(item)}</div>
            </Link>
          ))
        )}
        {state.persona === 'customer' ? (
          <Link className="btn btn-ghost" to="/knowledge/new">Add an instruction</Link>
        ) : null}
      </section>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Contact</h2>
        {provider.preferredContact ? <p className="muted" style={{ margin: 0 }}>Preferred: {provider.preferredContact}</p> : null}
        <Link className="btn" to={messagePath(provider.id, state.threads)}>
          Message {provider.name.split(' ')[0]}
        </Link>
        {provider.phone ? null : <p className="muted">No phone yet. Messages stay in Homebook.</p>}
        {provider.phone ? <a className="btn btn-ghost" href={telHref(provider.phone)}>Call</a> : null}
        {provider.email ? <a className="btn btn-ghost" href={mailHref(provider.email)}>Email {provider.email}</a> : null}
        {provider.email && state.persona === 'customer' ? (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              if (demo) {
                toast('The sample apartment does not send email.');
                return;
              }
              void inviteProviderNow(provider, true).then((sentence) => toast(sentence));
            }}
          >
            Resend invite
          </button>
        ) : null}
        {provider.website ? <a className="btn btn-ghost" href={websiteHref(provider.website)} target="_blank" rel="noreferrer">Website</a> : null}
        {provider.serviceArea ? <p style={{ margin: 0 }}>{provider.serviceArea}</p> : null}
        {state.persona === 'customer' && provider.notes ? <p style={{ margin: 0 }}>{provider.notes}</p> : null}
      </section>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Feedback themes</h2>
        <ThemeList spId={provider.id} />
      </section>
      <section className="stack">
        <div className="split">
          <h2 style={{ margin: 0 }}>Voice notes</h2>
          {state.persona === 'customer' ? (
            <Link className="btn btn-small" to={`/voice/${provider.id}`}>
              Leave a voice note
            </Link>
          ) : null}
        </div>
        <p className="muted">Kept in order. Each one stays.</p>
        <VoiceNoteList notes={state.voiceNotes.filter((note) => note.spId === provider.id)} />
      </section>
      <section className="stack">
        <h2 style={{ margin: 0 }}>{demo ? 'Visits with Alex' : 'Visits'}</h2>
        {visits.map((visit) => (
          <VisitSummary key={visit.id} visit={visit} />
        ))}
      </section>
    </div>
  );
}

export function BookPage() {
  const { spId = '' } = useParams();
  const provider = providerById(spId);
  const { state, requestTime } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const { demo, address } = useHousehold();
  const [picked, setPicked] = useState<{ start: string; end: string } | null>(null);
  useOverlayStep(picked ? 'book-confirm' : null);
  const [requestDate, setRequestDate] = useState(() => localDateInput(upcomingDays(2)[1]));
  const [requestTimeValue, setRequestTimeValue] = useState('09:00');
  const [requestNote, setRequestNote] = useState('Could we find a time outside the usual grid?');
  const [bookedId, setBookedId] = useState<string | null>(null);
  if (!provider) return <PageHeader title={demo ? 'That provider isn’t in the demo' : 'That provider isn’t in this home'} />;
  if (!provider.bookable) {
    return (
      <div className="stack">
        <PageHeader title={`${provider.name} isn’t taking visits`} lede={provider.bio} back={{ to: '/providers', label: 'People' }} />
        <div className="cluster">
          <Link className="btn" to={`/packet/${provider.kind}`}>
            Open the {kindLabel(provider.kind).toLowerCase()} packet
          </Link>
          <Link className="btn btn-ghost" to={messagePath(provider.id, state.threads)}>
            Read the old thread
          </Link>
        </div>
      </div>
    );
  }
  const visits = state.visits.filter((visit) => visit.spId === provider.id);
  const days = upcomingDays(7);
  const booked = bookedId ? state.visits.find((visit) => visit.id === bookedId) : undefined;

  return (
    <div className="stack-lg">
      <PageHeader
        kicker="Low touch"
        title={`Book ${provider.name}`}
        lede={demo
          ? `${provider.service} · ${money(provider.rate)} · ${provider.durationMin} minutes at ${alex.address}. Open slots book immediately. A tight slot can be requested in the thread instead.`
          : `${provider.service} at ${address || 'your home'}. Pick an open time, or log the visit from the visits page.`}
        back={{ to: `/providers/${provider.id}`, label: provider.name }}
      />
      {demo && provider.kind === 'piano_teacher' ? <p className="notice">Lena’s hours in this demo are Thursdays.</p> : null}
      <div className="week">
        {days.map((day) => (
          <section key={day.toISOString()} className="day-col">
            <strong>{day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</strong>
            {slotsOnDay(provider, day).length === 0 ? <span className="faint">No hours</span> : null}
            {slotsOnDay(provider, day).map((slot) => {
              const described = describeSlot(visits, clients, { ...slot, clientId: ALEX_ID });
              return (
                <button
                  type="button"
                  key={slot.start}
                  className={`slot slot-${described.state}`}
                  disabled={described.state === 'past'}
                  onClick={() => {
                    if (described.state === 'past') return;
                    setPicked(slot);
                  }}
                >
                  <div>{formatTime(slot.start)}</div>
                  <div className="faint">
                    {described.state === 'open' ? 'Open' : described.state === 'booked' ? 'Taken' : described.state === 'past' ? 'Past' : 'Tight'}
                  </div>
                </button>
              );
            })}
          </section>
        ))}
      </div>
      {picked ? (
        <SlotSheet
          start={picked.start}
          end={picked.end}
          providerId={provider.id}
          onClose={() => setPicked(null)}
          onBooked={(visitId) => {
            setBookedId(visitId);
            setPicked(null);
          }}
        />
      ) : null}
      {booked ? (
        <div className="card stack">
          <h2 style={{ margin: 0 }}>{booked.status === 'awaiting' ? 'Waiting for them to confirm' : 'You’re booked'}</h2>
          <p>{formatRange(booked.start, booked.end)} with {provider.name}.</p>
          <div className="cluster">
            <Link className="btn" to={`/visits/${booked.id}`}>
              Open the visit
            </Link>
            <a
              className="btn btn-ghost"
              target="_blank"
              rel="noreferrer"
              href={googleCalendarUrl({
                title: `${provider.service} with ${provider.name}`,
                start: booked.start,
                end: booked.end,
                details: 'Booked in Homebook.',
                location: demo ? `${alex.address}, ${alex.cityLine}` : address,
              })}
            >
              Add to Google Calendar
            </a>
          </div>
        </div>
      ) : null}
      <form
        className="card stack"
        onSubmit={(event) => {
          event.preventDefault();
          const [year, month, date] = requestDate.split('-').map(Number);
          const start = withTime(new Date(year, (month || 1) - 1, date || 1), requestTimeValue);
          const end = addMinutes(start, provider.durationMin);
          const messageId = requestTime({
            spId: provider.id,
            start: start.toISOString(),
            end: end.toISOString(),
            note: requestNote,
          });
          if (!messageId) {
            toast('Could not send that request.');
            return;
          }
          const targetThreadId = state.threads.find((row) => row.spId === provider.id)?.id ?? threadIdFor(provider.id);
          toast('Request sent');
          navigate(`/messages/${targetThreadId}?message=${messageId}`);
        }}
      >
        <h2 style={{ margin: 0 }}>Request a different time</h2>
        <p className="muted">Sends {provider.name.split(' ')[0]} a message. They can accept or offer other times.</p>
        <label className="field">
          <span className="field-label">Date</span>
          <input type="date" value={requestDate} onChange={(event) => setRequestDate(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Start</span>
          <input type="time" value={requestTimeValue} onChange={(event) => setRequestTimeValue(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Note</span>
          <textarea value={requestNote} onChange={(event) => setRequestNote(event.target.value)} />
        </label>
        <button className="btn" type="submit">
          Send request
        </button>
      </form>
    </div>
  );
}

function localDateInput(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function SlotSheet({
  start,
  end,
  providerId,
  onClose,
  onBooked,
}: {
  start: string;
  end: string;
  providerId: string;
  onClose: () => void;
  onBooked: (visitId: string) => void;
}) {
  const provider = providerById(providerId)!;
  const { demo, name, address } = useHousehold();
  const { state, bookVisit, requestTime, markInvited, logSentText } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const visits = state.visits.filter((visit) => visit.spId === providerId);
  const described = describeSlot(visits, clients, { start, end, clientId: ALEX_ID });
  return (
    <div className="card stack">
      <div className="split">
        <h2 style={{ margin: 0 }}>{formatRange(start, end)}</h2>
        <button type="button" className="btn btn-small btn-ghost" onClick={onClose}>
          Close
        </button>
      </div>
      <p style={{ margin: 0 }}>
        {provider.service} with {provider.name}{provider.rate ? ` · ${money(provider.rate)}` : ''} · {demo ? alex.address : address || 'your home'}
      </p>
      {described.state === 'open' ? (
        <button
          type="button"
          className="btn"
          onClick={() => {
            const profile = firstContactProfile(provider, { name: demo ? alex.name : name, address: demo ? alex.address : address });
            const ask = askForYes({
              provider,
              when: formatRange(start, end),
              place: demo ? alex.address : address,
            });
            if (!ask.ok) {
              toast(ask.reason);
              return;
            }
            const result = bookVisit({
              spId: providerId,
              start,
              end,
              confirmToken: ask.token,
              confirmSummary: ask.summary,
              confirmProfile: profile,
            });
            if (!result.ok) {
              toast(result.reason);
              return;
            }
            if (profile) markInvited(provider.id);
            logSentText(provider.id, `Confirmation link, not sent as a text: ${ask.link}`);
            void copyText(ask.link).then((copied) => toast(copied ? `${CONFIRM_ON_PHONE} The link is copied.` : CONFIRM_ON_PHONE));
            onBooked(result.visitId);
          }}
        >
          Ask them to confirm
        </button>
      ) : (
        <div className="stack">
          <div className={described.state === 'conflict' ? 'notice notice-bad' : 'notice'}>{described.reason}</div>
          {described.state === 'conflict' ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                const messageId = requestTime({
                  spId: providerId,
                  start,
                  end,
                  note: `Could we still do ${formatRange(start, end)}? The grid flagged travel time.`,
                });
                const targetThreadId = state.threads.find((row) => row.spId === providerId)?.id ?? threadIdFor(providerId);
                if (messageId) {
                  toast('Request sent');
                  navigate(`/messages/${targetThreadId}?message=${messageId}`);
                } else {
                  toast('Could not send that request.');
                }
              }}
            >
              Request this time anyway
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
