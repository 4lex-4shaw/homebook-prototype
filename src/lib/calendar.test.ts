import { describe, expect, it } from 'vitest';
import { appointmentEvents, assignedProviderId, dateKey, eventIcs, foldIcsLine, icsFilename, monthGrid, validateAppointment, type CalendarEvent } from './calendar';
import type { Appointment } from './types';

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

function utcStamp(date: Date): string {
  const pad = (value: number) => `${value}`.padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}
