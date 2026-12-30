import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Modal, useToast } from './ui';
import { ALEX_ID, alex, clients } from '../data/load';
import { useHousehold } from '../lib/householdContext';
import { googleCalendarUrl } from '../lib/links';
import { threadIdFor } from '../lib/inbox';
import { isListedProvider, tradeFromKind, tradeLabel } from '../lib/providers';
import { describeSlot, slotsOnDay } from '../lib/schedule';
import { visitsWithBusySlots } from '../lib/providerIdentity';
import { useProviderBusySlots } from '../lib/useProviderBusySlots';
import { OwnerBusySlots } from './OwnerBusySlots';
import { useStore } from '../lib/store';
import { useProviderAccess } from '../lib/useProviderAccess';
import { AccessLookupNotice } from './AccessLookupNotice';
import { addMinutes, formatRange, formatTime, money, upcomingDays, withTime } from '../lib/time';

function localDateInput(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function BookVisitModal({
  initialProviderId,
  initialDate,
  onClose,
}: {
  initialProviderId?: string;
  initialDate?: string;
  onClose: () => void;
}) {
  const { state, bookVisit, requestTime } = useStore();
  const { demo, address } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();

  const access = useProviderAccess(demo);
  const bookable = state.providers.filter((provider) => isListedProvider(provider) && provider.active && provider.bookable && (demo || access.canBook(provider.id)));
  const [spId, setSpId] = useState(() =>
    initialProviderId && bookable.some((p) => p.id === initialProviderId) ? initialProviderId : (bookable[0]?.id ?? ''),
  );
  const [mode, setMode] = useState<'slots' | 'custom'>('slots');
  const [requestDate, setRequestDate] = useState(() => initialDate || localDateInput(upcomingDays(2)[1]));
  const [requestTimeValue, setRequestTimeValue] = useState('09:00');
  const [requestNote, setRequestNote] = useState('');
  const [bookedId, setBookedId] = useState<string | null>(null);

  const provider = bookable.find((p) => p.id === spId) ?? bookable[0];
  const busySlots = useProviderBusySlots(provider?.id ?? '');
  const providerVisits = provider
    ? visitsWithBusySlots(state.visits.filter((visit) => visit.spId === provider.id), busySlots, provider.id)
    : [];
  const days = upcomingDays(7);
  const booked = bookedId ? state.visits.find((visit) => visit.id === bookedId) : undefined;

  return (
    <Modal title="Request visit" onClose={onClose}>
      <div className="stack" data-testid="book-visit-modal">
        <div className="stack" style={{ gap: 4 }}>
          <p className="kicker" style={{ margin: 0 }}>Schedule</p>
          <h2 style={{ margin: 0 }}>Request visit</h2>
          <p className="muted" style={{ margin: 0 }}>
            Open slots confirm immediately on your schedule. Need another time? Send a request in chat.
          </p>
        </div>

        {!demo && access.error ? (
          <AccessLookupNotice message={access.error} onRetry={access.retry} />
        ) : bookable.length === 0 ? (
          <div className="stack">
            <p className="muted">Add an active provider with calendar booking enabled to request a visit.</p>
            <Link className="btn" to="/providers/new" onClick={onClose}>Add a provider</Link>
          </div>
        ) : booked && provider ? (
          <div className="hb-card-sage stack">
            <strong>Booked · {provider.name}</strong>
            <p style={{ margin: 0 }}>{formatRange(booked.start, booked.end)} · {demo ? alex.address : address || 'Your home'}</p>
            <div className="cluster">
              <Link className="btn btn-small" to={`/visits/${booked.id}`} onClick={onClose}>Open visit</Link>
              <Link className="btn btn-small btn-soft" to="/schedule" onClick={onClose}>View schedule</Link>
              <a
                className="btn btn-small btn-ghost"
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
                Google Calendar
              </a>
            </div>
          </div>
        ) : provider ? (
          <>
            <div className="stack" style={{ gap: 6 }}>
              <span className="field-label">1. Provider</span>
              <div className="cluster">
                {bookable.map((person) => (
                  <button
                    key={person.id}
                    type="button"
                    className={`chip-button${person.id === provider.id ? ' chip-on' : ''}`}
                    aria-pressed={person.id === provider.id}
                    onClick={() => setSpId(person.id)}
                  >
                    {person.name} · {tradeLabel(person.trade ?? tradeFromKind(person.kind))}
                  </button>
                ))}
              </div>
              <p className="faint" style={{ margin: 0 }}>
                {provider.service} · {provider.durationMin} min{provider.rate ? ` · ${money(provider.rate)}` : ''}
              </p>
            </div>
            <OwnerBusySlots slots={busySlots} />

            <div className="hb-seg" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <button type="button" className={`hb-seg-item${mode === 'slots' ? ' on' : ''}`} onClick={() => setMode('slots')}>
                Open slots
              </button>
              <button type="button" className={`hb-seg-item${mode === 'custom' ? ' on' : ''}`} onClick={() => setMode('custom')}>
                Request another time
              </button>
            </div>

            {mode === 'slots' ? (
              <div className="stack" style={{ gap: 8 }}>
                {days.map((day) => {
                  const daySlots = slotsOnDay(provider, day)
                    .map((slot) => ({ slot, described: describeSlot(providerVisits, clients, { ...slot, clientId: ALEX_ID }) }))
                    .filter((row) => row.described.state !== 'past');
                  if (!daySlots.length) return null;
                  return (
                    <div key={day.toISOString()} className="card stack" style={{ padding: '10px 12px', gap: 8 }}>
                      <strong style={{ fontSize: 14 }}>
                        {day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                      </strong>
                      <div className="cluster">
                        {daySlots.map(({ slot, described }) => {
                          const isOpen = described.state === 'open';
                          const isConflict = described.state === 'conflict';
                          return (
                            <button
                              key={slot.start}
                              type="button"
                              className={`btn btn-small${isOpen ? '' : ' btn-ghost'}`}
                              disabled={described.state === 'booked'}
                              title={described.reason}
                              onClick={() => {
                                void (async () => {
                                if (isOpen) {
                                  const result = bookVisit({ spId: provider.id, start: slot.start, end: slot.end });
                                  if (!result.ok) {
                                    toast(result.reason);
                                    return;
                                  }
                                  toast(`Booked ${provider.name} for ${formatRange(slot.start, slot.end)}`);
                                  setBookedId(result.visitId);
                                } else if (isConflict) {
                                  const messageId = await requestTime({
                                    spId: provider.id,
                                    start: slot.start,
                                    end: slot.end,
                                    note: `Could we still do ${formatRange(slot.start, slot.end)}?`,
                                  });
                                  const targetThreadId = state.threads.find((row) => row.spId === provider.id)?.id ?? threadIdFor(provider.id);
                                  if (!messageId) {
                                    toast('Could not send that request. Try again.');
                                    return;
                                  }
                                  toast('Time request sent');
                                  onClose();
                                  navigate(`/messages/${targetThreadId}?message=${messageId}`);
                                }
                                })();
                              }}
                            >
                              {formatTime(slot.start)} · {isOpen ? 'Book' : isConflict ? 'Tight (Request)' : 'Taken'}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                <Link className="btn btn-ghost btn-small" to={`/book/${provider.id}`} onClick={onClose}>
                  Open full availability grid →
                </Link>
              </div>
            ) : (
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  void (async () => {
                  const [year, month, day] = requestDate.split('-').map(Number);
                  const start = withTime(new Date(year, (month || 1) - 1, day || 1), requestTimeValue);
                  const end = addMinutes(start, provider.durationMin);
                  const messageId = await requestTime({
                    spId: provider.id,
                    start: start.toISOString(),
                    end: end.toISOString(),
                    note: requestNote.trim() || `Could we book ${formatRange(start.toISOString(), end.toISOString())}?`,
                  });
                  if (!messageId) {
                    toast('Could not send that request. Try again.');
                    return;
                  }
                  const targetThreadId = state.threads.find((row) => row.spId === provider.id)?.id ?? threadIdFor(provider.id);
                  toast(`Request sent to ${provider.name}`);
                  onClose();
                  navigate(`/messages/${targetThreadId}?message=${messageId}`);
                  })();
                }}
              >
                <div className="cluster">
                  <label className="field" style={{ flex: 1 }}>
                    <span className="field-label">Date</span>
                    <input type="date" value={requestDate} onChange={(event) => setRequestDate(event.target.value)} required />
                  </label>
                  <label className="field" style={{ flex: 1 }}>
                    <span className="field-label">Start</span>
                    <input type="time" value={requestTimeValue} onChange={(event) => setRequestTimeValue(event.target.value)} required />
                  </label>
                </div>
                <label className="field">
                  <span className="field-label">Note (optional)</span>
                  <textarea
                    value={requestNote}
                    onChange={(event) => setRequestNote(event.target.value)}
                    placeholder="e.g., Could we find a time outside the usual grid?"
                    rows={2}
                    style={{ minHeight: 72 }}
                  />
                </label>
                <button className="btn btn-block" type="submit">
                  Send request to {provider.name.split(' ')[0]}
                </button>
              </form>
            )}
          </>
        ) : null}
      </div>
    </Modal>
  );
}
