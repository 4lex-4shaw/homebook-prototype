import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useOverlayStep } from '../lib/useFlowStep';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { PageHeader, useToast } from '../components/ui';
import { HomeTopBar } from '../components/V3Header';
import { BookVisitModal } from '../components/BookVisitModal';
import { ALEX_ID } from '../data/load';
import {
  addDays,
  addMonths,
  dateKey,
  eventIcs,
  icsFilename,
  eventsOnDay,
  monthGrid,
  sameDay,
  startOfMonth,
  startOfWeek,
  visitEvents,
  weekDays,
  type CalendarEvent,
} from '../lib/calendar';
import { useStore } from '../lib/store';
import { askForYes } from '../lib/confirmVisit';
import { visitClock, visitDateKey } from '../lib/visit';
import { firstContactProfile } from '../lib/inviteProfile';
import { useHousehold } from '../lib/householdContext';
import { formatLongDay, formatTime } from '../lib/time';
import type { AppointmentRecurrence } from '../lib/types';
import { CONFIRM_ON_PHONE, canMaintainHome } from '../lib/honest';
import { liveVisitLabel } from '../lib/visitLive';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function CalendarPage({ providerId = '' }: { providerId?: string }) {
  const { state, saveAppointment, deleteAppointment, markInvited, logSentText } = useStore();
  const { demo, name, address: homeAddress } = useHousehold();
  const toast = useToast();
  const [cursor, setCursor] = useState(() => startOfMonth(new Date()));
  const [mode, setMode] = useState<'month' | 'week' | 'agenda'>('month');
  const [selected, setSelected] = useState(() => new Date());
  const [editing, setEditing] = useState<null | { id?: string; date: string }>(null);
  const [bookingOpen, setBookingOpen] = useState(false);
  useOverlayStep(editing ? 'appointment-form' : bookingOpen ? 'book-confirm' : null);

  const maintain = canMaintainHome({ demo, persona: state.persona });
  const names = (id: string) => state.providers.find((provider) => provider.id === id)?.name ?? '';
  const rangeStart = mode === 'week' ? startOfWeek(cursor) : startOfMonth(cursor);
  const rangeEnd = mode === 'week' ? addDays(rangeStart, 6) : addDays(addMonths(cursor, 1), -1);
  const scopedVisits = useMemo(() => {
    if (providerId) return state.visits.filter((visit) => visit.spId === providerId);
    if (state.persona === 'customer' && demo) {
      return state.visits.filter((visit) => visit.clientId === ALEX_ID);
    }
    return state.visits;
  }, [state.visits, state.persona, demo, providerId]);
  const events = useMemo(() => {
    return visitEvents(scopedVisits, names, addDays(rangeStart, -40), addDays(rangeEnd, 40)).filter(
      (event) => !providerId || event.providerId === providerId,
    );
  }, [scopedVisits, state.providers, providerId, rangeStart.getTime(), rangeEnd.getTime()]);

  const openNew = (day: Date) => setEditing({ date: dateKey(day) });
  const canEditEvent = (event: CalendarEvent) => {
    if (!maintain) return false;
    const id = event.id.split('::')[0];
    const visit = state.visits.find((row) => row.id === id);
    if (!visit) return false;
    return Boolean(visit.title || visit.kind === 'adhoc' || visit.kind === 'recurring');
  };
  const openExisting = (event: CalendarEvent) => {
    const id = event.id.split('::')[0];
    const visit = state.visits.find((row) => row.id === id);
    if (!visit) return;
    if (!visit.title && visit.kind !== 'adhoc' && visit.kind !== 'recurring') return;
    setEditing({ id: visit.id, date: visitDateKey(visit) });
  };

  const title =
    mode === 'week'
      ? `${rangeStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${rangeEnd.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
      : cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  return (
    <div className="stack-lg">
      {!providerId ? <HomeTopBar /> : null}
      <PageHeader
        level={providerId ? 2 : 1}
        kicker="Schedule"
        title={providerId ? `${names(providerId) || 'Provider'}’s schedule` : 'Schedule'}
        lede="Visits and repeating work, in one place."
      >
        <div className="cluster">
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setCursor((day) => (mode === 'week' ? addDays(day, -7) : addMonths(day, -1)))}>
            Previous
          </button>
          <button type="button" className="btn btn-small" onClick={() => { const today = new Date(); setCursor(today); setSelected(today); }}>
            Today
          </button>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setCursor((day) => (mode === 'week' ? addDays(day, 7) : addMonths(day, 1)))}>
            Next
          </button>
        </div>
      </PageHeader>
      <div className="cluster">
        {(['month', 'week', 'agenda'] as const).map((item) => (
          <button
            key={item}
            type="button"
            className={`chip-button${mode === item ? ' chip-on' : ''}`}
            aria-pressed={mode === item}
            onClick={() => {
              setMode(item);
              if (item === 'week') setCursor(selected);
            }}
          >
            {item === 'month' ? 'Month' : item === 'week' ? 'Week' : 'Agenda'}
          </button>
        ))}
        {maintain && state.persona === 'customer' ? (
          <button type="button" className="btn btn-small" onClick={() => setBookingOpen(true)}>
            + Book a visit
          </button>
        ) : null}
        {maintain ? (
          <button type="button" className="btn btn-small btn-soft" onClick={() => openNew(selected)}>
            New event
          </button>
        ) : null}
        <strong>{title}</strong>
      </div>
      {mode === 'month' ? (
        <div className="cal-scroll">
        <div className="cal-month">
          {WEEKDAYS.map((day) => (
            <div key={day} className="cal-dow">{day}</div>
          ))}
          {monthGrid(cursor).map((day) => {
            const inMonth = day.getMonth() === cursor.getMonth();
            const dayEvents = eventsOnDay(events, day);
            return (
              <button
                type="button"
                key={dateKey(day)}
                className={`cal-day${inMonth ? '' : ' cal-muted'}${sameDay(day, selected) ? ' cal-selected' : ''}`}
                onClick={() => { setSelected(day); setCursor(day); }}
              >
                <span>{day.getDate()}</span>
                {dayEvents.slice(0, 3).map((event) => (
                  <em key={event.id} className={event.kind === 'visit' ? 'cal-pill cal-visit' : 'cal-pill'}>{event.title}</em>
                ))}
              </button>
            );
          })}
        </div>
        </div>
      ) : null}
      {mode === 'week' ? (
        <div className="cal-week">
          {weekDays(cursor).map((day) => (
            <section key={dateKey(day)} className="cal-week-col">
              <button type="button" className="btn btn-small btn-ghost" onClick={() => { setSelected(day); if (maintain) openNew(day); }}>
                {day.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' })}
              </button>
              {eventsOnDay(events, day).map((event) => (
                <EventRow key={event.id} event={event} providerName={names(event.providerId)} canEdit={canEditEvent(event)} onEdit={() => openExisting(event)} />
              ))}
            </section>
          ))}
        </div>
      ) : null}
      {mode === 'agenda' ? (
        <div className="stack">
          {Array.from({ length: 21 }, (_, index) => addDays(selected, index)).map((day) => {
            const dayEvents = eventsOnDay(events, day);
            if (!dayEvents.length) return null;
            return (
              <section key={dateKey(day)} className="stack">
                <h2 style={{ margin: 0, fontSize: 22 }}>{day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
                {dayEvents.map((event) => (
                  <EventRow key={event.id} event={event} providerName={names(event.providerId)} canEdit={canEditEvent(event)} onEdit={() => openExisting(event)} />
                ))}
              </section>
            );
          })}
        </div>
      ) : null}
      {mode !== 'agenda' ? (
      <section className="stack">
        <div className="split">
          <h2 style={{ margin: 0, fontSize: 22 }}>{selected.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
          <div className="cluster">
            {maintain && state.persona === 'customer' ? (
              <button type="button" className="btn btn-small" onClick={() => setBookingOpen(true)}>Book</button>
            ) : null}
            {maintain ? <button type="button" className="btn btn-small btn-soft" onClick={() => openNew(selected)}>Add</button> : null}
          </div>
        </div>
        {eventsOnDay(events, selected).length === 0 ? <p className="empty">Nothing this day.</p> : null}
        {eventsOnDay(events, selected).map((event) => (
          <EventRow key={event.id} event={event} providerName={names(event.providerId)} canEdit={canEditEvent(event)} onEdit={() => openExisting(event)} />
        ))}
      </section>
      ) : null}
      {bookingOpen ? (
        <BookVisitModal initialDate={dateKey(selected)} onClose={() => setBookingOpen(false)} />
      ) : null}
      {editing ? (
        <AppointmentForm
          key={editing.id ?? editing.date}
          id={editing.id}
          date={editing.date}
          providerId={providerId}
          onClose={() => setEditing(null)}
          onSave={(input) => {
            const previous = state.visits.find((row) => row.id === input.id);
            const timeChanged =
              !previous ||
              visitDateKey(previous) !== input.date ||
              visitClock(previous.start) !== input.startTime ||
              visitClock(previous.end) !== input.endTime ||
              previous.spId !== input.providerId;
            if (input.providerId && timeChanged) {
              const provider = state.providers.find((person) => person.id === input.providerId);
              const start = new Date(`${input.date}T${input.startTime}`);
              const end = new Date(`${input.date}T${input.endTime}`);
              const profile = provider ? firstContactProfile(provider, { name: demo ? 'Alex' : name, address: input.location || homeAddress }) : undefined;
              const ask = askForYes({
                provider,
                appointment: input.title,
                when: `${formatLongDay(start)} · ${formatTime(start)}–${formatTime(end)}`,
                place: input.location,
              });
              if (!ask.ok) {
                toast(ask.reason);
                return;
              }
              const result = saveAppointment({
                ...input,
                confirmToken: ask.token,
                confirmSummary: ask.summary,
                confirmProfile: profile,
              });
              if (!result.ok) {
                toast(result.reason);
                return;
              }
              if (profile && provider) markInvited(provider.id);
              if (provider) logSentText(provider.id, ask.message);
              toast(CONFIRM_ON_PHONE);
            } else {
              const result = saveAppointment(input);
              if (!result.ok) {
                toast(result.reason);
                return;
              }
              toast(input.id ? 'Event updated' : 'Event added');
            }
            setEditing(null);
            setSelected(new Date(`${input.date}T12:00:00`));
          }}
          onDelete={(id) => {
            deleteAppointment(id);
            toast('Event deleted');
            setEditing(null);
          }}
        />
      ) : null}
    </div>
  );
}

function EventRow({ event, providerName, canEdit, onEdit }: { event: CalendarEvent; providerName: string; canEdit: boolean; onEdit: () => void }) {
  const { state } = useStore();
  const toast = useToast();
  const visit = event.kind === 'visit' ? state.visits.find((row) => row.id === event.id.split('::')[0]) : undefined;
  const download = () => {
    const blob = new Blob([eventIcs(event)], { type: 'text/calendar' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = icsFilename(event.title);
    link.click();
    URL.revokeObjectURL(url);
    toast('Calendar file downloaded (.ics)');
  };
  return (
    <article className="card stack">
      <div className="split">
        <strong>{event.title}</strong>
        <span className="chip">{event.waiting ? 'Waiting on confirmation' : visit ? liveVisitLabel(visit) : event.kind === 'visit' ? 'Visit' : event.recurrence && event.recurrence !== 'none' ? event.recurrence : 'Event'}</span>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        {formatTime(event.start)}–{formatTime(event.end)}
        {providerName ? ` · ${providerName}` : ''}
        {event.location ? ` · ${event.location}` : ''}
      </p>
      {event.notes ? <p style={{ margin: 0 }}>{event.notes}</p> : null}
      <div className="cluster">
        {event.href ? <Link className="btn btn-small" to={event.href}>Open visit</Link> : null}
        {canEdit ? <button type="button" className="btn btn-small btn-ghost" onClick={onEdit}>Edit</button> : null}
        <button type="button" className="btn btn-small btn-ghost" onClick={download}>Add to my calendar</button>
      </div>
    </article>
  );
}

function AppointmentForm({
  id,
  date,
  providerId,
  onClose,
  onSave,
  onDelete,
}: {
  id?: string;
  date: string;
  providerId: string;
  onClose: () => void;
  onSave: (input: {
    id?: string;
    title: string;
    date: string;
    startTime: string;
    endTime: string;
    providerId: string;
    location: string;
    notes: string;
    recurrence: AppointmentRecurrence;
  }) => void;
  onDelete: (id: string) => void;
}) {
  const { state } = useStore();
  const { demo, address } = useHousehold();
  const existing = id ? state.visits.find((row) => row.id === id) : undefined;
  const [title, setTitle] = useState(existing?.title ?? '');
  const [day, setDay] = useState(existing ? visitDateKey(existing) : date);
  const [startTime, setStartTime] = useState(existing ? visitClock(existing.start) : '09:00');
  const [endTime, setEndTime] = useState(existing ? visitClock(existing.end) : '10:00');
  const [person, setPerson] = useState(existing?.spId ?? providerId);
  const [location, setLocation] = useState(existing?.location ?? (demo ? '412 West 22nd Street, Apt 4B' : address));
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [recurrence, setRecurrence] = useState<AppointmentRecurrence>(existing?.recurrence ?? 'none');
  return (
    <form
      className="card stack"
      onKeyDown={onFormKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ id, title, date: day, startTime, endTime, providerId: person, location, notes, recurrence });
      }}
    >
      <div className="split">
        <h2 style={{ margin: 0 }}>{id ? 'Edit event' : 'New event'}</h2>
        <button type="button" className="btn btn-small btn-ghost" onClick={onClose}>Close</button>
      </div>
      <label className="field">
        <span className="field-label">Title</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Boiler check" />
      </label>
      <label className="field">
        <span className="field-label">Date</span>
        <input type="date" value={day} onChange={(event) => setDay(event.target.value)} />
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
      <label className="field">
        <span className="field-label">Provider</span>
        <select value={person} onChange={(event) => setPerson(event.target.value)}>
          <option value="">No provider</option>
          {state.providers.filter((provider) => provider.active).map((provider) => (
            <option key={provider.id} value={provider.id}>{provider.name}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">Location</span>
        <input value={location} onChange={(event) => setLocation(event.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Notes</span>
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Repeats</span>
        <select value={recurrence} onChange={(event) => setRecurrence(event.target.value as AppointmentRecurrence)}>
          <option value="none">Does not repeat</option>
          <option value="weekly">Weekly</option>
          <option value="biweekly">Every two weeks</option>
          <option value="monthly">Monthly</option>
        </select>
      </label>
      <div className="cluster">
        <FormActions label={id ? 'Save event' : 'Add event'} />
        {id ? <button type="button" className="btn btn-danger" onClick={() => onDelete(id)}>Delete</button> : null}
      </div>
    </form>
  );
}
