import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useOverlayStep } from '../lib/useFlowStep';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { Modal, PageHeader, useToast } from '../components/ui';
import { HomeTopBar } from '../components/V3Header';
import { BookVisitModal } from '../components/BookVisitModal';
import { ALEX_ID } from '../data/load';
import {
  addDays,
  assignedProviderId,
  dateKey,
  eventIcs,
  icsFilename,
  eventsOnDay,
  sameDay,
  visitEvents,
  type CalendarEvent,
} from '../lib/calendar';
import { useStore } from '../lib/store';
import { askForYes } from '../lib/confirmVisit';
import { visitClock, visitDateKey } from '../lib/visit';
import {
  WEEKDAY_OPTIONS,
  addLocalDays,
  expandVisit,
  parseLocalDate,
  recurrenceSummary,
  slotsOf,
  occurrenceFromEventId,
  visitIdFromEventId,
  weekdayOfDateKey,
} from '../lib/recurrence';
import type { RecurrenceSlot } from '../lib/types';
import { firstContactProfile } from '../lib/inviteProfile';
import { visitAccessRefused } from '../lib/household';
import { useHousehold } from '../lib/householdContext';
import { formatLongDay, formatTime } from '../lib/time';
import type { AppointmentRecurrence } from '../lib/types';
import { CONFIRM_ON_PHONE, canMaintainHome } from '../lib/honest';
import { eventRequestLabel, eventRequestStatusOf } from '../lib/eventRequest';
import { eventRequestSentence } from '../lib/eventRequestCopy';
import { EventRequestActions } from '../components/EventRequestActions';
import { liveVisitLabel } from '../lib/visitLive';
import { useProviderBusySlots } from '../lib/useProviderBusySlots';
import { useProviderAccess } from '../lib/useProviderAccess';
import { AccessLookupNotice } from '../components/AccessLookupNotice';
import { OwnerBusySlots } from '../components/OwnerBusySlots';
import { readMeta } from '../lib/householdCache';
import { isPrimaryOwnerAccount, isPhoneBrowser, loadPersonName, personNameLoaded, personNameNow, savePersonName } from '../lib/personName';
import { pushSharedHomeNow } from '../lib/sharedPhoto';
import { browserTimeZone } from '../lib/recurrence';
import {
  clearOccurrenceDraft,
  clearScheduleDraft,
  readOccurrenceDraft,
  readScheduleDraft,
  readScheduleEditScope,
  readScheduleFormOpen,
  scheduleDraftScope,
  writeOccurrenceDraft,
  writeScheduleDraft,
  writeScheduleEditScope,
  writeScheduleFormOpen,
  type ScheduleEventDraft,
  type ScheduleOccurrenceDraft,
} from '../lib/scheduleDraft';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

type ScheduleView = 'list' | 'calendar';
type CalendarRange = '7d' | '30d';

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function CalendarPage({ providerId = '' }: { providerId?: string }) {
  const { state, replaceState, saveAppointment, saveOccurrence, cancelOccurrence, deleteAppointment, markInvited } = useStore();
  const { demo, address: homeAddress } = useHousehold();
  const [creatorName, setCreatorName] = useState(() => demo ? 'Alex' : personNameNow());
  const [nameReady, setNameReady] = useState(() => demo || personNameLoaded());
  const [phoneDraft, setPhoneDraft] = useState('');
  const toast = useToast();
  useEffect(() => {
    if (demo) return;
    setNameReady(false);
    void loadPersonName().then((name) => {
      setCreatorName(name);
      setNameReady(true);
    });
  }, [demo]);
  const [params, setParams] = useSearchParams();
  const today = useMemo(() => startOfDay(new Date()), []);
  const view: ScheduleView = params.get('view') === 'calendar' ? 'calendar' : 'list';
  const calendarRange: CalendarRange = params.get('range') === '7d' ? '7d' : '30d';
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [selected, setSelected] = useState(() => startOfDay(new Date()));
  const draftScope = scheduleDraftScope({
    demo,
    persona: state.persona,
    activeSpId: state.activeSpId,
    homeId: readMeta()?.homeId,
    role: readMeta()?.role,
  });
  const [editing, setEditing] = useState<null | { id?: string; date: string; slotId?: string; occurrenceDate?: string }>(() => readScheduleFormOpen(draftScope));
  const [editScope, setEditScope] = useState<null | { id: string; date: string; slotId: string; occurrenceDate: string }>(() => readScheduleEditScope(draftScope));
  const [bookingOpen, setBookingOpen] = useState(false);
  useOverlayStep(editing || editScope ? 'appointment-form' : bookingOpen ? 'book-confirm' : null);

  useEffect(() => {
    setEditing(readScheduleFormOpen(draftScope));
    setEditScope(readScheduleEditScope(draftScope));
  }, [draftScope]);

  const setView = (nextView: ScheduleView) => {
    const next = new URLSearchParams(params);
    if (nextView === 'list') {
      next.delete('view');
      next.delete('range');
    } else {
      next.set('view', 'calendar');
      if (!next.get('range')) next.set('range', calendarRange);
    }
    setParams(next);
  };

  const setCalendarRange = (nextRange: CalendarRange) => {
    const next = new URLSearchParams(params);
    next.set('view', 'calendar');
    next.set('range', nextRange);
    setParams(next);
  };

  const maintain = canMaintainHome({ demo, persona: state.persona });
  const busySlots = useProviderBusySlots(providerId);
  const names = (id: string) => state.providers.find((provider) => provider.id === id)?.name ?? '';
  const rangeCount = calendarRange === '30d' ? 30 : 7;
  const windowDays = useMemo(
    () => Array.from({ length: rangeCount }, (_, index) => addDays(anchor, index)),
    [anchor.getTime(), rangeCount],
  );
  const listDays = useMemo(
    () => Array.from({ length: 30 }, (_, index) => addDays(today, index)),
    [today.getTime()],
  );
  const rangeStart = view === 'calendar' ? anchor : today;
  const rangeEnd = view === 'calendar' ? addDays(anchor, rangeCount - 1) : addDays(today, 29);

  const scopedVisits = useMemo(() => {
    const viewerSpId = assignedProviderId(providerId) || (state.persona === 'provider' ? assignedProviderId(state.activeSpId) : '');
    if (viewerSpId) {
      return state.visits.filter((visit) => (
        assignedProviderId(visit.spId) === viewerSpId
        || (visit.occurrenceExceptions ?? []).some((row) => assignedProviderId(row.spId) === viewerSpId && !row.cancelled)
      ));
    }
    if (state.persona === 'customer' && demo) {
      return state.visits.filter((visit) => visit.clientId === ALEX_ID);
    }
    return state.visits;
  }, [state.visits, state.persona, state.activeSpId, demo, providerId]);

  const events = useMemo(() => {
    return visitEvents(scopedVisits, names, addDays(rangeStart, -7), addDays(rangeEnd, 7)).filter(
      (event) => !providerId || event.providerId === providerId,
    );
  }, [scopedVisits, state.providers, providerId, rangeStart.getTime(), rangeEnd.getTime()]);

  const listGroups = useMemo(() => {
    return listDays
      .map((day) => ({ day, events: eventsOnDay(events, day) }))
      .filter((group) => group.events.length > 0);
  }, [listDays, events]);

  const openNew = (day: Date) => {
    const next = { date: dateKey(day) };
    writeScheduleEditScope(draftScope, null);
    writeScheduleFormOpen(draftScope, next);
    setEditScope(null);
    setEditing(next);
  };
  const canEditEvent = (event: CalendarEvent) => {
    if (!maintain) return false;
    const id = visitIdFromEventId(event.id);
    const visit = state.visits.find((row) => row.id === id);
    if (!visit) return false;
    return Boolean(visit.title || visit.kind === 'adhoc' || visit.kind === 'recurring');
  };
  const openExisting = (event: CalendarEvent) => {
    const id = visitIdFromEventId(event.id);
    const visit = state.visits.find((row) => row.id === id);
    if (!visit) return;
    if (!visit.title && visit.kind !== 'adhoc' && visit.kind !== 'recurring') return;
    const occurrence = occurrenceFromEventId(event.id);
    if (visit.recurrence && visit.recurrence !== 'none' && occurrence.date && occurrence.slotId) {
      const nextScope = {
        id: visit.id,
        date: visit.scheduleDate || visitDateKey(visit),
        slotId: occurrence.slotId,
        occurrenceDate: occurrence.date,
      };
      writeScheduleFormOpen(draftScope, null);
      writeScheduleEditScope(draftScope, nextScope);
      setEditing(null);
      setEditScope(nextScope);
      return;
    }
    const next = { id: visit.id, date: visit.scheduleDate || visitDateKey(visit) };
    writeScheduleEditScope(draftScope, null);
    writeScheduleFormOpen(draftScope, next);
    setEditScope(null);
    setEditing(next);
  };

  const rangeLabel = `${rangeStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${rangeEnd.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  const leadingSpacers = windowDays[0] ? windowDays[0].getDay() : 0;

  return (
    <div className="stack-lg" data-testid="schedule-page">
      {!providerId ? <HomeTopBar /> : null}
      <PageHeader
        level={providerId ? 2 : 1}
        kicker="Schedule"
        title={providerId ? `${names(providerId) || 'Provider'}’s schedule` : 'Schedule'}
        lede="Visits and repeating work, in one place."
      >
        <div className="cluster">
          {maintain && state.persona === 'customer' ? (
            <button type="button" className="btn btn-small" data-testid="schedule-request-visit" onClick={() => setBookingOpen(true)}>
              Request visit
            </button>
          ) : null}
          {maintain && state.persona === 'customer' ? (
            <button type="button" className="btn btn-small" data-testid="schedule-new-event" onClick={() => openNew(selected)}>
              New event
            </button>
          ) : null}
        </div>
      </PageHeader>

      {editScope ? (
        <Modal title="Edit repeating event" onClose={() => {
          writeScheduleEditScope(draftScope, null);
          setEditScope(null);
        }}>
          <section className="stack" data-testid="edit-scope">
            <h2 style={{ margin: 0 }}>Edit repeating event</h2>
            <p className="muted" style={{ margin: 0 }}>Change only this day, or every event in the series.</p>
            <button
              type="button"
              className="btn"
              data-testid="edit-this-event"
              onClick={() => {
                const next = {
                  id: editScope.id,
                  date: editScope.occurrenceDate,
                  slotId: editScope.slotId,
                  occurrenceDate: editScope.occurrenceDate,
                };
                writeScheduleEditScope(draftScope, null);
                writeScheduleFormOpen(draftScope, next);
                setEditing(next);
                setEditScope(null);
              }}
            >
              This event only
            </button>
            <button
              type="button"
              className="btn"
              data-testid="edit-all-events"
              onClick={() => {
                const next = { id: editScope.id, date: editScope.date };
                writeScheduleEditScope(draftScope, null);
                writeScheduleFormOpen(draftScope, next);
                setEditing(next);
                setEditScope(null);
              }}
            >
              All events in series
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => {
              writeScheduleEditScope(draftScope, null);
              setEditScope(null);
            }}>Close</button>
          </section>
        </Modal>
      ) : null}
      {editing?.slotId && editing.occurrenceDate && editing.id ? (
        <Modal title="This event only" onClose={() => {
          writeScheduleFormOpen(draftScope, null);
          setEditing(null);
        }}>
          <OccurrenceForm
            visitId={editing.id}
            date={editing.occurrenceDate}
            slotId={editing.slotId}
            draftScope={draftScope}
            onClose={() => {
              writeScheduleFormOpen(draftScope, null);
              setEditing(null);
            }}
            onSave={(input) => {
              const result = saveOccurrence(input);
              if (!result.ok) {
                toast(result.reason);
                return;
              }
              clearOccurrenceDraft(draftScope, input.visitId, input.date, input.slotId);
              writeScheduleFormOpen(draftScope, null);
              toast('This event updated');
              setEditing(null);
              setSelected(new Date(`${input.startDate}T12:00:00`));
            }}
            onCancelDay={() => {
              const result = cancelOccurrence(editing.id!, editing.occurrenceDate!, editing.slotId!);
              if (!result.ok) {
                toast(result.reason);
                return;
              }
              clearOccurrenceDraft(draftScope, editing.id!, editing.occurrenceDate!, editing.slotId!);
              writeScheduleFormOpen(draftScope, null);
              toast('This event cancelled');
              setEditing(null);
            }}
          />
        </Modal>
      ) : null}

      <div className="schedule-toolbar">
        <div className="hb-seg schedule-view-seg" data-testid="schedule-view-toggle">
          <button
            type="button"
            className={`hb-seg-item${view === 'list' ? ' on' : ''}`}
            aria-pressed={view === 'list'}
            onClick={() => setView('list')}
          >
            List
          </button>
          <button
            type="button"
            className={`hb-seg-item${view === 'calendar' ? ' on' : ''}`}
            aria-pressed={view === 'calendar'}
            onClick={() => setView('calendar')}
          >
            Calendar
          </button>
        </div>

        {view === 'calendar' ? (
          <div className="hb-seg schedule-range-seg" data-testid="calendar-range-toggle">
            <button
              type="button"
              className={`hb-seg-item${calendarRange === '7d' ? ' on' : ''}`}
              aria-pressed={calendarRange === '7d'}
              onClick={() => setCalendarRange('7d')}
            >
              Next 7 days
            </button>
            <button
              type="button"
              className={`hb-seg-item${calendarRange === '30d' ? ' on' : ''}`}
              aria-pressed={calendarRange === '30d'}
              onClick={() => setCalendarRange('30d')}
            >
              Next 30 days
            </button>
          </div>
        ) : null}
      </div>

      {providerId && state.persona === 'customer' ? <OwnerBusySlots slots={busySlots} /> : null}

      {view === 'list' ? (
        <section className="stack" data-testid="schedule-list">
          {listGroups.length === 0 ? (
            <div className="card stack">
              <p className="muted" style={{ margin: 0 }}>No upcoming visits scheduled in the next 30 days.</p>
              {maintain && state.persona === 'customer' ? (
                <div className="cluster">
                  <button type="button" className="btn btn-small" onClick={() => setBookingOpen(true)}>
                    Request visit
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => openNew(selected)}>
                    New event
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            listGroups.map(({ day, events: dayEvents }) => (
              <section key={dateKey(day)} className="stack">
                <h2 style={{ margin: 0, fontSize: 18 }}>
                  {sameDay(day, today) ? 'Today · ' : ''}
                  {day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                </h2>
                {dayEvents.map((event) => (
                  <EventRow
                    key={event.id}
                    event={event}
                    providerName={names(event.providerId)}
                    canEdit={canEditEvent(event)}
                    onEdit={() => openExisting(event)}
                  />
                ))}
              </section>
            ))
          )}
        </section>
      ) : null}

      {view === 'calendar' ? (
        <div className="stack-lg" data-testid="schedule-calendar">
          <div className="split">
            <strong>{rangeLabel}</strong>
            <div className="cluster">
              <button
                type="button"
                className="btn btn-small btn-ghost"
                onClick={() => setAnchor((day) => addDays(day, -rangeCount))}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => {
                  const now = startOfDay(new Date());
                  setAnchor(now);
                  setSelected(now);
                }}
              >
                Today
              </button>
              <button
                type="button"
                className="btn btn-small btn-ghost"
                onClick={() => setAnchor((day) => addDays(day, rangeCount))}
              >
                Next
              </button>
            </div>
          </div>

          {calendarRange === '7d' ? (
            <div className="cal-7d" data-testid="calendar-7d">
              {windowDays.map((day) => {
                const dayEvents = eventsOnDay(events, day);
                const isSelected = sameDay(day, selected);
                const isToday = sameDay(day, today);
                return (
                  <button
                    type="button"
                    key={dateKey(day)}
                    data-testid="calendar-day-cell"
                    className={`cal-day cal-day-7d${isSelected ? ' cal-selected' : ''}${isToday ? ' cal-today' : ''}`}
                    onClick={() => setSelected(day)}
                  >
                    <span className="cal-day-dow">{day.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                    <strong className="cal-day-num">{day.getDate()}</strong>
                    {dayEvents.slice(0, 2).map((event) => (
                      <em key={event.id} className={event.kind === 'visit' ? 'cal-pill cal-visit' : 'cal-pill'}>{event.title}</em>
                    ))}
                    {dayEvents.length > 0 ? (
                      <span className="cal-dots" aria-label={`${dayEvents.length} scheduled`}>
                        {dayEvents.slice(0, 3).map((event) => <i key={event.id} className="cal-dot" />)}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="cal-scroll" data-testid="calendar-30d">
              <div className="cal-month">
                {WEEKDAYS.map((day) => (
                  <div key={day} className="cal-dow">{day}</div>
                ))}
                {Array.from({ length: leadingSpacers }, (_, index) => (
                  <div key={`spacer-${index}`} className="cal-spacer" aria-hidden="true" />
                ))}
                {windowDays.map((day, index) => {
                  const dayEvents = eventsOnDay(events, day);
                  const isSelected = sameDay(day, selected);
                  const isToday = sameDay(day, today);
                  const showMonth = index === 0 || day.getDate() === 1;
                  return (
                    <button
                      type="button"
                      key={dateKey(day)}
                      data-testid="calendar-day-cell"
                      className={`cal-day${isSelected ? ' cal-selected' : ''}${isToday ? ' cal-today' : ''}`}
                      onClick={() => setSelected(day)}
                    >
                      <span>
                        {showMonth ? `${day.toLocaleDateString('en-US', { month: 'short' })} ` : ''}
                        {day.getDate()}
                      </span>
                      {dayEvents.slice(0, 2).map((event) => (
                        <em key={event.id} className={event.kind === 'visit' ? 'cal-pill cal-visit' : 'cal-pill'}>{event.title}</em>
                      ))}
                      {dayEvents.length > 0 ? (
                        <span className="cal-dots" aria-label={`${dayEvents.length} scheduled`}>
                          {dayEvents.slice(0, 3).map((event) => <i key={event.id} className="cal-dot" />)}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <section className="stack">
            <div className="split">
              <h2 style={{ margin: 0, fontSize: 18 }}>
                {sameDay(selected, today) ? 'Today · ' : ''}
                {selected.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
              </h2>
              <div className="cluster">
                {maintain && state.persona === 'customer' ? (
                  <button type="button" className="btn btn-small" onClick={() => setBookingOpen(true)}>Request visit</button>
                ) : null}
                {maintain && state.persona === 'customer' ? (
                  <button type="button" className="btn btn-small" onClick={() => openNew(selected)}>New event</button>
                ) : null}
              </div>
            </div>
            {eventsOnDay(events, selected).length === 0 ? <p className="empty">Nothing this day.</p> : null}
            {eventsOnDay(events, selected).map((event) => (
              <EventRow
                key={event.id}
                event={event}
                providerName={names(event.providerId)}
                canEdit={canEditEvent(event)}
                onEdit={() => openExisting(event)}
              />
            ))}
          </section>
        </div>
      ) : null}

      {bookingOpen ? (
        <BookVisitModal initialDate={dateKey(selected)} onClose={() => setBookingOpen(false)} />
      ) : null}
      {phoneDraft ? (
        <Modal title="Confirmation text" onClose={() => setPhoneDraft('')}>
          <div className="stack" data-testid="desktop-sms-draft">
            <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{phoneDraft}</p>
            <button
              type="button"
              className="btn"
              onClick={() => {
                void navigator.clipboard?.writeText(phoneDraft);
                toast('Confirmation text copied');
              }}
            >
              Copy text
            </button>
          </div>
        </Modal>
      ) : null}
      {editing && !editing.slotId ? (
        <Modal title={editing.id ? 'Edit event' : 'New event'} onClose={() => {
          writeScheduleFormOpen(draftScope, null);
          setEditing(null);
        }}>
        <AppointmentForm
          key={editing.id ?? editing.date}
          id={editing.id}
          date={editing.date}
          providerId={providerId}
          draftScope={draftScope}
          onClose={() => {
            writeScheduleFormOpen(draftScope, null);
            setEditing(null);
          }}
          namePrompt={!demo && nameReady && !creatorName}
          onNameSaved={(name) => {
            setCreatorName(name);
            if (isPrimaryOwnerAccount()) {
              const now = new Date().toISOString();
              const nextProfile = {
                ...(state.ownerProfile ?? { name: '', phone: '', email: '', venmo: '', zelle: '', nickname: '', entryNote: '' }),
                name,
                updatedAt: now,
              };
              replaceState({ ...state, ownerProfile: nextProfile });
              void pushSharedHomeNow({ ...state, ownerProfile: nextProfile }).catch(() => undefined);
            }
          }}
          onSave={(input) => {
            const previous = state.visits.find((row) => row.id === input.id);
            const timeChanged =
              !previous ||
              visitDateKey(previous) !== input.date ||
              visitClock(previous.start) !== input.startTime ||
              visitClock(previous.end) !== input.endTime ||
              previous.spId !== input.providerId ||
              previous.recurrence !== input.recurrence ||
              JSON.stringify(previous.recurrenceSlots ?? []) !== JSON.stringify(input.recurrenceSlots ?? []);
            if (input.providerId && !demo && nameReady && !creatorName) {
              toast('Add your name before asking a provider to confirm.');
              return;
            }
            if (input.providerId && !demo && !nameReady) {
              toast('Still loading your name.');
              return;
            }
            if (input.providerId && timeChanged) {
              const provider = state.providers.find((person) => person.id === input.providerId);
              const seriesStart = parseLocalDate(input.date);
              const first = expandVisit({
                id: input.id || 'draft',
                start: new Date(`${input.date}T${input.startTime}`).toISOString(),
                end: new Date(`${input.date}T${input.endTime}`).toISOString(),
                recurrence: input.recurrence,
                recurrenceSlots: input.recurrenceSlots,
                scheduleDate: input.date,
                status: 'scheduled',
              }, seriesStart, addLocalDays(seriesStart, 62))[0];
              const start = first ? new Date(first.start) : new Date(`${input.date}T${input.startTime}`);
              const end = first ? new Date(first.end) : new Date(`${input.date}T${input.endTime}`);
              const profile = provider ? firstContactProfile(provider, { name: creatorName, address: input.location || homeAddress }) : undefined;
              const requestText = eventRequestSentence({
                providerName: provider?.name,
                ownerName: creatorName,
                visit: {
                  start: start.toISOString(),
                  end: end.toISOString(),
                  recurrence: input.recurrence,
                  recurrenceSlots: input.recurrenceSlots,
                  scheduleDate: input.date,
                  kind: input.recurrence !== 'none' ? 'recurring' : 'booking',
                  timezone: browserTimeZone(),
                },
              });
              const ask = askForYes({
                provider,
                appointment: input.title,
                when: `${formatLongDay(start)} · ${formatTime(start)}–${formatTime(end)}`,
                place: input.location,
                requestText,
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
              if (ask.href && isPhoneBrowser()) window.location.href = ask.href;
              else if (ask.message) setPhoneDraft(ask.message);
              toast(CONFIRM_ON_PHONE);
            } else {
              const result = saveAppointment(input);
              if (!result.ok) {
                toast(result.reason);
                return;
              }
              toast(input.id ? 'Event updated' : 'Event added');
            }
            clearScheduleDraft(draftScope, input.id);
            writeScheduleFormOpen(draftScope, null);
            setEditing(null);
            setSelected(new Date(`${input.date}T12:00:00`));
          }}
          onDelete={(id) => {
            deleteAppointment(id);
            clearScheduleDraft(draftScope, id);
            writeScheduleFormOpen(draftScope, null);
            toast('Event deleted');
            setEditing(null);
          }}
        />
        </Modal>
      ) : null}
    </div>
  );
}

function EventRow({ event, providerName, canEdit, onEdit }: { event: CalendarEvent; providerName: string; canEdit: boolean; onEdit: () => void }) {
  const { state } = useStore();
  const toast = useToast();
  const visit = event.kind === 'visit' ? state.visits.find((row) => row.id === visitIdFromEventId(event.id)) : undefined;
  const requestStatus = visit ? eventRequestStatusOf(visit) : null;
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
        <span className="chip">{requestStatus ? eventRequestLabel(requestStatus) : event.waiting ? 'Waiting on confirmation' : visit ? liveVisitLabel(visit) : event.kind === 'visit' ? 'Visit' : event.recurrence && event.recurrence !== 'none' ? event.recurrence : 'Event'}</span>
      </div>
      {visit && visit.recurrence && visit.recurrence !== 'none' ? (
        <p className="muted" style={{ margin: 0 }} data-testid="recurrence-summary">{recurrenceSummary(visit)}</p>
      ) : null}
      <p className="muted" style={{ margin: 0 }}>
        {formatTime(event.start)}–{formatTime(event.end)}
        {providerName ? ` · ${providerName}` : ' · No provider'}
        {event.location ? ` · ${event.location}` : ''}
      </p>
      {event.notes ? <p style={{ margin: 0 }}>{event.notes}</p> : null}
      {visit && visitAccessRefused(visit) ? <p className="notice notice-bad" role="alert" data-testid="visit-access-refused">The provider doesn't have access.</p> : null}
      {visit && requestStatus ? <EventRequestActions visit={visit} hideStatus /> : null}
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
  draftScope,
  onClose,
  onSave,
  onDelete,
  namePrompt = false,
  onNameSaved,
}: {
  id?: string;
  date: string;
  providerId: string;
  draftScope: string;
  namePrompt?: boolean;
  onNameSaved?: (name: string) => void;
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
    recurrenceSlots?: RecurrenceSlot[];
  }) => void;
  onDelete: (id: string) => void;
}) {
  const { state } = useStore();
  const { demo, address } = useHousehold();
  const access = useProviderAccess(demo);
  const existing = id ? state.visits.find((row) => row.id === id) : undefined;
  const baselineSlots = existing && existing.recurrence && existing.recurrence !== 'none'
    ? slotsOf(existing)
    : [{ id: 'slot-1', weekday: weekdayOfDateKey(date), startTime: '09:00', endTime: '10:00' }];
  const baseline: ScheduleEventDraft = {
    id,
    title: existing?.title ?? '',
    date: existing ? (existing.scheduleDate || visitDateKey(existing)) : date,
    startTime: existing ? visitClock(existing.start) : '09:00',
    endTime: existing ? visitClock(existing.end) : '10:00',
    providerId: existing?.spId ?? providerId,
    location: existing?.location ?? (demo ? '412 West 22nd Street, Apt 4B' : address),
    notes: existing?.notes ?? '',
    recurrence: existing?.recurrence ?? 'none',
    recurrenceSlots: baselineSlots,
  };
  const restored = readScheduleDraft(draftScope, id);
  const [title, setTitle] = useState(restored?.title ?? baseline.title);
  const [day, setDay] = useState(restored?.date ?? baseline.date);
  const [startTime, setStartTime] = useState(restored?.startTime ?? baseline.startTime);
  const [endTime, setEndTime] = useState(restored?.endTime ?? baseline.endTime);
  const [person, setPerson] = useState(restored?.providerId ?? baseline.providerId);
  const [location, setLocation] = useState(restored?.location ?? baseline.location);
  const [notes, setNotes] = useState(restored?.notes ?? baseline.notes);
  const [recurrence, setRecurrence] = useState<AppointmentRecurrence>(restored?.recurrence ?? baseline.recurrence);
  const [slots, setSlots] = useState<RecurrenceSlot[]>(() => restored?.recurrenceSlots ?? baselineSlots);
  const [draftName, setDraftName] = useState('');
  const [nameError, setNameError] = useState('');
  const draft: ScheduleEventDraft = {
    id,
    title,
    date: day,
    startTime,
    endTime,
    providerId: person,
    location,
    notes,
    recurrence,
    recurrenceSlots: slots,
  };

  useEffect(() => {
    writeScheduleDraft(draftScope, draft, baseline);
  }, [draftScope, draft.title, draft.date, draft.startTime, draft.endTime, draft.providerId, draft.location, draft.notes, draft.recurrence, JSON.stringify(draft.recurrenceSlots ?? []), baseline.title, baseline.date, baseline.startTime, baseline.endTime, baseline.providerId, baseline.location, baseline.notes, baseline.recurrence, JSON.stringify(baseline.recurrenceSlots ?? [])]);
  const multiSlot = recurrence === 'weekly' || recurrence === 'biweekly';
  const changeRecurrence = (next: AppointmentRecurrence) => {
    setRecurrence(next);
    if (next === 'weekly' || next === 'biweekly') {
      setSlots((current) => current.length ? current : [{
        id: 'slot-1',
        weekday: weekdayOfDateKey(day),
        startTime,
        endTime,
      }]);
    }
  };
  return (
    <form
      className="stack"
      data-testid="appointment-form"
      onKeyDown={onFormKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        const nextSlots = multiSlot ? slots : undefined;
        const first = nextSlots?.[0];
        onSave({
          id,
          title,
          date: day,
          startTime: first?.startTime ?? startTime,
          endTime: first?.endTime ?? endTime,
          providerId: person,
          location,
          notes,
          recurrence,
          recurrenceSlots: nextSlots,
        });
      }}
    >
      <div className="split appointment-form-head">
        <h2 style={{ margin: 0 }}>{id ? 'Edit event' : 'New event'}</h2>
        <button type="button" className="btn btn-small btn-ghost" onClick={onClose}>Close</button>
      </div>
      {namePrompt && person ? (
        <div className="notice" data-testid="event-name-prompt">
          <p style={{ margin: 0 }}>Add your name before this event can ask the provider to confirm.</p>
          <label className="field">
            <span className="field-label">Your name</span>
            <input data-testid="event-name-input" value={draftName} onChange={(event) => setDraftName(event.target.value)} />
          </label>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              void savePersonName(draftName).then((saved) => {
                setNameError('');
                onNameSaved?.(saved);
              }).catch((caught: unknown) => setNameError(caught instanceof Error ? caught.message : 'Add your name.'));
            }}
          >
            Save name
          </button>
          {nameError ? <p className="notice notice-bad" style={{ margin: 0 }}>{nameError}</p> : null}
        </div>
      ) : null}
      <label className="field">
        <span className="field-label">Title</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Boiler check" />
      </label>
      <label className="field">
        <span className="field-label">{multiSlot ? 'Series starts' : 'Date'}</span>
        <input
          type="date"
          value={day}
          onChange={(event) => {
            const nextDay = event.target.value;
            const previousWeekday = weekdayOfDateKey(day);
            setDay(nextDay);
            if (multiSlot && nextDay) {
              const nextWeekday = weekdayOfDateKey(nextDay);
              setSlots((current) => current.map((slot, index) => (
                index === 0 && slot.weekday === previousWeekday ? { ...slot, weekday: nextWeekday } : slot
              )));
            }
          }}
        />
      </label>
      {multiSlot ? (
        <div className="stack" data-testid="recurrence-slots">
          <span className="field-label">Repeating times</span>
          <p className="muted" style={{ margin: 0 }}>Add every weekday and time that belongs to this one series.</p>
          {slots.map((slot, index) => (
            <div key={slot.id} className="recurrence-slot" data-testid="recurrence-slot">
              <label className="field">
                <span className="field-label">Day</span>
                <select
                  value={slot.weekday}
                  onChange={(event) => {
                    const weekday = Number(event.target.value);
                    setSlots((current) => current.map((row) => row.id === slot.id ? { ...row, weekday } : row));
                  }}
                >
                  {WEEKDAY_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Start</span>
                <input
                  type="time"
                  value={slot.startTime}
                  onChange={(event) => {
                    const startTime = event.target.value;
                    setSlots((current) => current.map((row) => row.id === slot.id ? { ...row, startTime } : row));
                  }}
                />
              </label>
              <label className="field">
                <span className="field-label">End</span>
                <input
                  type="time"
                  value={slot.endTime}
                  onChange={(event) => {
                    const endTime = event.target.value;
                    setSlots((current) => current.map((row) => row.id === slot.id ? { ...row, endTime } : row));
                  }}
                />
              </label>
              {slots.length > 1 ? (
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() => setSlots((current) => current.filter((row) => row.id !== slot.id))}
                >
                  Remove
                </button>
              ) : null}
              <span className="faint">Time {index + 1}</span>
            </div>
          ))}
          <button
            type="button"
            className="btn btn-small"
            data-testid="add-recurrence-slot"
            onClick={() => setSlots((current) => [
              ...current,
              {
                id: `slot-${current.length + 1}-${Date.now().toString(36)}`,
                weekday: (current[current.length - 1]?.weekday ?? weekdayOfDateKey(day) + 2) % 7,
                startTime: current[current.length - 1]?.startTime ?? startTime,
                endTime: current[current.length - 1]?.endTime ?? endTime,
              },
            ])}
          >
            Add another time
          </button>
        </div>
      ) : (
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
      )}
      <label className="field">
        <span className="field-label">Provider</span>
        <select value={person} onChange={(event) => setPerson(event.target.value)} data-testid="event-provider-picker">
          <option value="">No provider</option>
          {state.providers.filter((provider) => provider.active && !provider.removedAt && (demo || access.canBook(provider.id) || (Boolean(existing) && provider.id === person))).map((provider) => (
            <option key={provider.id} value={provider.id}>{provider.name}</option>
          ))}
        </select>
        {!person ? <span className="faint">Owners only. This note stays with the home, not a provider.</span> : null}
      </label>
      {!demo && access.error ? <AccessLookupNotice message={access.error} onRetry={access.retry} /> : null}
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
        <select value={recurrence} onChange={(event) => changeRecurrence(event.target.value as AppointmentRecurrence)}>
          <option value="none">Does not repeat</option>
          <option value="weekly">Weekly</option>
          <option value="biweekly">Every two weeks</option>
          <option value="monthly">Monthly</option>
        </select>
      </label>
      <div className="cluster">
        <FormActions label={id ? 'Save event' : 'Add event'} showDone={false} />
        {id ? <button type="button" className="btn btn-danger" onClick={() => onDelete(id)}>Delete</button> : null}
      </div>
    </form>
  );
}

function OccurrenceForm({
  visitId,
  date,
  slotId,
  draftScope,
  onClose,
  onSave,
  onCancelDay,
}: {
  visitId: string;
  date: string;
  slotId: string;
  draftScope: string;
  onClose: () => void;
  onSave: (input: { visitId: string; date: string; slotId: string; startDate: string; startTime: string; endTime: string; providerId: string }) => void;
  onCancelDay: () => void;
}) {
  const { state } = useStore();
  const { demo } = useHousehold();
  const access = useProviderAccess(demo);
  const visit = state.visits.find((row) => row.id === visitId);
  const occurrence = visit
    ? expandVisit(visit, parseLocalDate(date), parseLocalDate(date)).find((row) => row.originalDate === date && row.slotId === slotId)
      ?? expandVisit(visit, addLocalDays(parseLocalDate(date), -14), addLocalDays(parseLocalDate(date), 14)).find((row) => row.originalDate === date && row.slotId === slotId)
    : undefined;
  const baseline: ScheduleOccurrenceDraft = {
    visitId,
    date,
    slotId,
    startDate: occurrence?.date ?? date,
    startTime: occurrence ? visitClock(occurrence.start) : '09:00',
    endTime: occurrence ? visitClock(occurrence.end) : '10:00',
    providerId: occurrence?.spId ?? visit?.spId ?? '',
  };
  const restored = readOccurrenceDraft(draftScope, visitId, date, slotId);
  const [startDate, setStartDate] = useState(restored?.startDate ?? baseline.startDate);
  const [startTime, setStartTime] = useState(restored?.startTime ?? baseline.startTime);
  const [endTime, setEndTime] = useState(restored?.endTime ?? baseline.endTime);
  const [person, setPerson] = useState(restored?.providerId ?? baseline.providerId);
  const draft: ScheduleOccurrenceDraft = { visitId, date, slotId, startDate, startTime, endTime, providerId: person };

  useEffect(() => {
    writeOccurrenceDraft(draftScope, draft, baseline);
  }, [draftScope, draft.startDate, draft.startTime, draft.endTime, draft.providerId, baseline.startDate, baseline.startTime, baseline.endTime, baseline.providerId]);

  if (!visit) return null;
  return (
    <form
      className="stack"
      data-testid="occurrence-form"
      onKeyDown={onFormKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ visitId, date, slotId, startDate, startTime, endTime, providerId: person });
      }}
    >
      <div className="split appointment-form-head">
        <h2 style={{ margin: 0 }}>This event only</h2>
        <button type="button" className="btn btn-small btn-ghost" onClick={onClose}>Close</button>
      </div>
      <p className="muted" style={{ margin: 0 }}>The rest of {visit.title || 'this series'} stays the same.</p>
      <label className="field">
        <span className="field-label">Date</span>
        <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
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
          {state.providers.filter((provider) => provider.active && !provider.removedAt && (demo || access.canBook(provider.id) || provider.id === person)).map((provider) => (
            <option key={provider.id} value={provider.id}>{provider.name}</option>
          ))}
        </select>
      </label>
      {!demo && access.error ? <AccessLookupNotice message={access.error} onRetry={access.retry} /> : null}
      <div className="cluster">
        <FormActions label="Save this event" showDone={false} />
        <button type="button" className="btn btn-danger" data-testid="cancel-this-event" onClick={onCancelDay}>Cancel this day</button>
      </div>
    </form>
  );
}
