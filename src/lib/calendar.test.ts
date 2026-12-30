import { describe, expect, it } from 'vitest';
import { appointmentEvents, assignedProviderId, dateKey, eventIcs, foldIcsLine, icsFilename, monthGrid, validateAppointment, visitEvents, visitOnConfirmedCalendar, type CalendarEvent } from './calendar';
import { applyEventRequestDecision } from './eventRequest';
import { emptyHomeState } from '../data/load';
import type { Appointment, Visit } from './types';

const weekly: Appointment = {
  id: 'apt-1',
  title: 'Filter change',
  date: '2026-11-02',
  startTime: '09:00',
  endTime: '10:00',
  providerId: 'sp-maria',
  location: 'Apt 4B',
  notes: 'HVAC filters',
  recurrence: 'weekly',
  createdAt: '2026-11-01T00:00:00.000Z',
};

describe('calendar', () => {
  it('builds a six-week month and expands a weekly appointment inside the range', () => {
    const november = new Date(2026, 10, 1);
    expect(monthGrid(november)).toHaveLength(42);
    const events = appointmentEvents([weekly], new Date(2026, 10, 1), new Date(2026, 10, 30));
    expect(events.map((event) => dateKey(event.start))).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    expect(events[0].providerId).toBe('sp-maria');
  });

  it('accepts an event with no provider', () => {
    const saved = validateAppointment({
      title: 'Piano tuner',
      date: '2026-11-27',
      startTime: '15:00',
      endTime: '16:00',
      providerId: '',
      location: 'Apt 4B',
      notes: 'Leave the bench key',
      recurrence: 'none',
    });
    expect(saved.ok).toBe(true);
    if (saved.ok) expect(assignedProviderId(saved.value.providerId)).toBe('');
  });

  it('rejects an end time that is not after the start', () => {
    const bad = validateAppointment({
      title: 'Boiler check',
      date: '2026-11-27',
      startTime: '15:00',
      endTime: '14:00',
      providerId: '',
      location: '',
      notes: '',
      recurrence: 'none',
    });
    expect(bad.ok).toBe(false);
  });

  it('writes an ics file a calendar app can open', () => {
    const event: CalendarEvent = {
      id: 'e1',
      kind: 'appointment',
      title: 'Boiler check',
      start: new Date(2026, 10, 27, 9, 30),
      end: new Date(2026, 10, 27, 10, 0),
      providerId: 'sp-rita',
      location: '412 West 22nd Street',
      notes: 'Bring a wrench',
      recurrence: 'none',
    };
    const stamped = new Date(Date.UTC(2026, 10, 27, 14, 0, 0));
    const ics = eventIcs(event, stamped);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('SUMMARY:Boiler check');
    expect(ics).toContain(`UID:${event.id}@homebook`);
    expect(ics).toContain('DTSTAMP:20261127T140000Z');
    expect(ics).toContain(`DTSTART:${utcStamp(event.start)}`);
    expect(ics).toContain(`DTEND:${utcStamp(event.end)}`);
    expect(ics).not.toMatch(/DTSTART:\d{8}T\d{6}(?!Z)/);
    expect(ics).toContain('LOCATION:412 West 22nd Street');
    for (const line of ics.split('\r\n')) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
  });

  it('folds a long summary and keeps the download name short', () => {
    const title = `w${'w'.repeat(399)}`;
    const event: CalendarEvent = {
      id: 'e-long',
      kind: 'appointment',
      title,
      start: new Date(Date.UTC(2026, 11, 17, 16, 0, 0)),
      end: new Date(Date.UTC(2026, 11, 17, 17, 0, 0)),
      providerId: '',
      location: '',
      notes: '',
      recurrence: 'none',
    };
    const ics = eventIcs(event, new Date(Date.UTC(2026, 11, 17, 15, 0, 0)));
    const summary = ics.split('\r\n').filter((line) => line.startsWith('SUMMARY:') || line.startsWith(' '));
    expect(summary.length).toBeGreaterThan(1);
    expect(ics.replace(/\r\n /g, '')).toContain(`SUMMARY:${title}`);
    expect(foldIcsLine(`SUMMARY:${title}`).split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
    expect(icsFilename(title).endsWith('.ics')).toBe(true);
    expect(icsFilename(title).length).toBeLessThanOrEqual(44);
    expect(icsFilename('   ')).toBe('event.ics');
  });
});

describe('confirmed visits on the in-app calendar', () => {
  const pending: Visit = {
    id: 'visit-piano1',
    spId: 'sp-lena',
    clientId: 'home',
    start: '2026-12-30T18:00:00.000Z',
    end: '2026-12-30T19:00:00.000Z',
    status: 'awaiting',
    paymentStatus: 'unpaid',
    amount: 0,
    title: 'Piano lesson',
    kind: 'booking',
    eventStatus: 'pending',
    confirmStatus: 'awaiting',
  };

  it('keeps a pending visit off the confirmed calendar and puts it on after confirm', () => {
    expect(visitOnConfirmedCalendar(pending)).toBe(false);
    const waiting = visitEvents([pending], () => 'Lena');
    expect(waiting).toHaveLength(1);
    expect(waiting[0]?.confirmed).toBe(false);
    expect(waiting[0]?.waiting).toBe(true);

    const confirmed = applyEventRequestDecision({ ...emptyHomeState(), visits: [pending] }, pending.id, 'confirmed', '2026-12-29T18:00:00.000Z');
    expect(visitOnConfirmedCalendar(confirmed.visits[0]!)).toBe(true);
    const events = visitEvents(confirmed.visits, () => 'Lena');
    expect(events[0]?.confirmed).toBe(true);
    expect(events[0]?.waiting).toBe(false);
  });

  it('does not treat a rejected visit as confirmed', () => {
    const rejected = applyEventRequestDecision({ ...emptyHomeState(), visits: [pending] }, pending.id, 'rejected', '2026-12-29T18:00:00.000Z');
    expect(visitOnConfirmedCalendar(rejected.visits[0]!)).toBe(false);
    expect(visitEvents(rejected.visits, () => 'Lena')[0]?.confirmed).toBe(false);
  });

  it('puts every remaining occurrence of a confirmed multi-slot series on the calendar', () => {
    const series: Visit = {
      ...pending,
      id: 'visit-series',
      status: 'scheduled',
      eventStatus: 'confirmed',
      confirmStatus: 'yes',
      recurrence: 'weekly',
      scheduleDate: '2026-12-28',
      start: new Date('2026-12-28T13:00:00').toISOString(),
      end: new Date('2026-12-28T15:00:00').toISOString(),
      recurrenceSlots: [
        { id: 'mon', weekday: 1, startTime: '13:00', endTime: '15:00' },
        { id: 'wed', weekday: 3, startTime: '14:00', endTime: '16:00' },
      ],
      occurrenceExceptions: [{ date: '2026-12-30', slotId: 'wed', cancelled: true }],
    };
    const events = visitEvents([series], () => 'Lena', new Date(2026, 11, 28), new Date(2027, 0, 3));
    expect(events.map((event) => event.id)).toEqual(['visit-series::2026-12-28::mon']);
    expect(events.every((event) => event.confirmed)).toBe(true);
  });
});

function utcStamp(date: Date): string {
  const pad = (value: number) => `${value}`.padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}
