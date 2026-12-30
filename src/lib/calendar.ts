import { expandVisit, occurrenceEventId, seriesBounds, slotsOf, validateSlots } from './recurrence';
import type { Appointment, AppointmentRecurrence, RecurrenceSlot, Visit } from './types';

export interface CalendarEvent {
  id: string;
  kind: 'visit' | 'appointment';
  title: string;
  start: Date;
  end: Date;
  providerId: string;
  location: string;
  notes: string;
  href?: string;
  recurrence?: AppointmentRecurrence;
  waiting?: boolean;
  confirmed?: boolean;
}

/** Confirmed visits belong on every owner's calendar and the assigned provider's calendar. */
export function visitOnConfirmedCalendar(visit: Pick<Visit, 'status' | 'eventStatus' | 'confirmStatus'>): boolean {
  if (visit.status === 'cancelled' || visit.status === 'awaiting') return false;
  if (visit.eventStatus === 'pending' || visit.eventStatus === 'rejected') return false;
  if (visit.confirmStatus === 'awaiting' || visit.confirmStatus === 'no') return false;
  return visit.eventStatus === 'confirmed' || visit.confirmStatus === 'yes' || visit.status === 'scheduled' || visit.status === 'completed';
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function addMonths(date: Date, count: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + count, 1);
}

export function startOfWeek(date: Date): Date {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  day.setDate(day.getDate() - day.getDay());
  return day;
}

export function addDays(date: Date, count: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function monthGrid(anchor: Date): Date[] {
  const start = startOfWeek(startOfMonth(anchor));
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

export function weekDays(anchor: Date): Date[] {
  const start = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

/** Empty, missing, and blank ids mean the event has no provider. */
export function assignedProviderId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function dateKey(date: Date): string {
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function parseDateKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

function atTime(day: Date, time: string): Date {
  const [hour, minute] = time.split(':').map(Number);
  const next = new Date(day);
  next.setHours(hour || 0, minute || 0, 0, 0);
  return next;
}

function occurrenceDates(appointment: Appointment, rangeStart: Date, rangeEnd: Date): Date[] {
  const first = parseDateKey(appointment.date);
  if (!appointment.recurrence || appointment.recurrence === 'none') {
    return first >= rangeStart && first <= rangeEnd ? [first] : [];
  }
  if (appointment.recurrence === 'monthly') {
    const dates: Date[] = [];
    let year = first.getFullYear();
    let month = first.getMonth();
    for (let step = 0; step < 240; step += 1) {
      const last = new Date(year, month + 1, 0).getDate();
      const date = new Date(year, month, Math.min(first.getDate(), last));
      if (date > rangeEnd) break;
      if (date >= first && date >= rangeStart) dates.push(date);
      month += 1;
      if (month > 11) {
        month = 0;
        year += 1;
      }
    }
    return dates;
  }
  const stepDays = appointment.recurrence === 'biweekly' ? 14 : 7;
  const dates: Date[] = [];
  const cursor = new Date(first);
  for (let step = 0; step < 400 && cursor <= rangeEnd; step += 1) {
    if (cursor >= rangeStart) dates.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + stepDays);
  }
  return dates;
}

export function appointmentEvents(appointments: Appointment[], rangeStart: Date, rangeEnd: Date): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  for (const appointment of appointments) {
    for (const day of occurrenceDates(appointment, rangeStart, rangeEnd)) {
      events.push({
        id: `${appointment.id}::${dateKey(day)}`,
        kind: 'appointment',
        title: appointment.title,
        start: atTime(day, appointment.startTime),
        end: atTime(day, appointment.endTime),
        providerId: assignedProviderId(appointment.providerId),
        location: appointment.location,
        notes: appointment.confirmStatus === 'awaiting' ? 'Waiting on confirmation' : appointment.notes,
        recurrence: appointment.recurrence,
        waiting: appointment.confirmStatus === 'awaiting',
      });
    }
  }
  return events;
}

export function visitEvents(visits: Visit[], names: (id: string) => string, rangeStart?: Date, rangeEnd?: Date): CalendarEvent[] {
  const start = rangeStart ?? new Date(Date.now() - 60 * 86_400_000);
  const end = rangeEnd ?? new Date(Date.now() + 120 * 86_400_000);
  const events: CalendarEvent[] = [];
  for (const visit of visits) {
    if (visit.status === 'cancelled') continue;
    const recurrence = visit.recurrence ?? 'none';
    if (recurrence === 'none') {
      events.push(visitToEvent(visit, names, new Date(visit.start), new Date(visit.end)));
      continue;
    }
    for (const occurrence of expandVisit(visit, start, end)) {
      events.push({
        ...visitToEvent(visit, names, new Date(occurrence.start), new Date(occurrence.end)),
        id: occurrenceEventId(visit.id, occurrence.originalDate, occurrence.slotId),
        providerId: occurrence.spId ?? visit.spId,
      });
    }
  }
  return events;
}

function visitToEvent(visit: Visit, names: (id: string) => string, start: Date, end: Date): CalendarEvent {
  return {
    id: visit.id,
    kind: 'visit',
    title: visit.title || names(visit.spId) || 'Visit',
    start,
    end,
    providerId: assignedProviderId(visit.spId),
    location: visit.location ?? '',
    notes: visit.eventStatus === 'rejected' || visit.confirmStatus === 'no'
      ? (visit.notes || '')
      : visit.eventStatus === 'pending'
        ? (visit.notes || '')
        : visit.status === 'awaiting'
          ? 'Waiting on confirmation'
          : visit.notes || (visit.status === 'completed' ? 'Completed visit' : 'Scheduled visit'),
    waiting: visit.eventStatus === 'pending' || visit.status === 'awaiting',
    confirmed: visitOnConfirmedCalendar(visit),
    href: `/visits/${visit.id}`,
    recurrence: visit.recurrence,
  };
}

export function eventsOnDay(events: CalendarEvent[], day: Date): CalendarEvent[] {
  return events.filter((event) => sameDay(event.start, day)).sort((a, b) => +a.start - +b.start);
}

export function validateAppointment(input: {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  providerId: string;
  location: string;
  notes: string;
  recurrence: AppointmentRecurrence;
  recurrenceSlots?: RecurrenceSlot[];
}): { ok: true; value: Omit<Appointment, 'id' | 'createdAt'> } | { ok: false; reason: string } {
  const title = input.title.replace(/\s+/g, ' ').trim();
  if (title.length < 2) return { ok: false, reason: 'Add a title.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { ok: false, reason: 'Choose a date.' };
  const repeatingWeekly = input.recurrence === 'weekly' || input.recurrence === 'biweekly';
  let slots = input.recurrenceSlots;
  let startTime = input.startTime;
  let endTime = input.endTime;
  if (repeatingWeekly) {
    const seeded = slots?.length
      ? slots
      : [{ id: 'slot-1', weekday: new Date(`${input.date}T12:00:00`).getDay(), startTime: input.startTime, endTime: input.endTime }];
    const checked = validateSlots(seeded);
    if (!checked.ok) return checked;
    slots = checked.value;
    startTime = slots[0].startTime;
    endTime = slots[0].endTime;
  } else if (!/^\d{2}:\d{2}$/.test(input.startTime) || !/^\d{2}:\d{2}$/.test(input.endTime)) {
    return { ok: false, reason: 'Choose a start and end time.' };
  } else if (input.endTime <= input.startTime) {
    return { ok: false, reason: 'End time has to be after the start.' };
  }
  if (input.recurrence === 'monthly') {
    slots = slotsOf({
      start: seriesBounds(input.date, startTime, endTime, 'none', []).start,
      end: seriesBounds(input.date, startTime, endTime, 'none', []).end,
      recurrence: 'monthly',
    });
  }
  return {
    ok: true,
    value: {
      title,
      date: input.date,
      startTime,
      endTime,
      providerId: assignedProviderId(input.providerId),
      location: input.location.trim(),
      notes: input.notes.trim(),
      recurrence: input.recurrence,
      recurrenceSlots: input.recurrence === 'none' ? undefined : slots,
    },
  };
}

function icsStamp(date: Date): string {
  const pad = (value: number) => `${value}`.padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function icsText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

/** RFC 5545 folds a content line at 75 octets. Continuation lines start with a space. */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let chunk = '';
  let size = 0;
  let budget = 75;
  for (const ch of line) {
    const chSize = encoder.encode(ch).length;
    if (chunk && size + chSize > budget) {
      parts.push(chunk);
      chunk = ch;
      size = chSize;
      budget = 74;
    } else {
      chunk += ch;
      size += chSize;
    }
  }
  if (chunk) parts.push(chunk);
  return parts.map((part, index) => (index === 0 ? part : ` ${part}`)).join('\r\n');
}

export function icsFilename(title: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `${slug || 'event'}.ics`;
}

export function eventIcs(event: CalendarEvent, stampedAt = new Date()): string {
  const rule =
    event.recurrence === 'weekly'
      ? 'RRULE:FREQ=WEEKLY'
      : event.recurrence === 'biweekly'
        ? 'RRULE:FREQ=WEEKLY;INTERVAL=2'
        : event.recurrence === 'monthly'
          ? 'RRULE:FREQ=MONTHLY'
          : '';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Homebook//Calendar//EN',
    'BEGIN:VEVENT',
    `UID:${icsText(event.id)}@homebook`,
    `DTSTAMP:${icsStamp(stampedAt)}`,
    `DTSTART:${icsStamp(event.start)}`,
    `DTEND:${icsStamp(event.end)}`,
    `SUMMARY:${icsText(event.title)}`,
    event.location ? `LOCATION:${icsText(event.location)}` : '',
    event.notes ? `DESCRIPTION:${icsText(event.notes)}` : '',
    rule,
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  return lines.map(foldIcsLine).join('\r\n');
}
