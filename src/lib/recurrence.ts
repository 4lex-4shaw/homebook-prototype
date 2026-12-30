import type { OccurrenceException, RecurrenceSlot, Visit, VisitRecurrence } from './types';

function clockOf(iso: string): string {
  const date = new Date(iso);
  return `${`${date.getHours()}`.padStart(2, '0')}:${`${date.getMinutes()}`.padStart(2, '0')}`;
}

function dateKeyOfVisit(visit: Pick<Visit, 'start'>): string {
  return dateKeyFromDate(new Date(visit.start));
}

export const WEEKDAY_OPTIONS = [
  { id: 0, short: 'Sun', label: 'Sunday' },
  { id: 1, short: 'Mon', label: 'Monday' },
  { id: 2, short: 'Tue', label: 'Tuesday' },
  { id: 3, short: 'Wed', label: 'Wednesday' },
  { id: 4, short: 'Thu', label: 'Thursday' },
  { id: 5, short: 'Fri', label: 'Friday' },
  { id: 6, short: 'Sat', label: 'Saturday' },
] as const;

const TIME = /^\d{2}:\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface VisitOccurrence {
  visitId: string;
  slotId: string;
  date: string;
  start: string;
  end: string;
  spId?: string;
  originalDate: string;
}

export function dateKeyFromDate(date: Date): string {
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function parseLocalDate(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

export function addLocalDays(date: Date, count: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + count);
  return next;
}

export function startOfLocalWeek(date: Date): Date {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  day.setDate(day.getDate() - day.getDay());
  return day;
}

export function atLocalTime(day: Date, time: string): Date {
  const [hour, minute] = time.split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour || 0, minute || 0, 0, 0);
}

export function weekdayOfDateKey(key: string): number {
  return parseLocalDate(key).getDay();
}

export function slotFromVisit(visit: Pick<Visit, 'start' | 'end'>, id = 'slot-1'): RecurrenceSlot {
  const start = new Date(visit.start);
  return {
    id,
    weekday: Number.isFinite(+start) ? start.getDay() : 1,
    startTime: clockOf(visit.start),
    endTime: clockOf(visit.end),
  };
}

export function normalizeSlot(raw: Partial<RecurrenceSlot> | null | undefined, index: number): RecurrenceSlot | null {
  if (!raw || typeof raw !== 'object') return null;
  const weekday = Number(raw.weekday);
  const startTime = typeof raw.startTime === 'string' ? raw.startTime : '';
  const endTime = typeof raw.endTime === 'string' ? raw.endTime : '';
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return null;
  if (!TIME.test(startTime) || !TIME.test(endTime) || endTime <= startTime) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 40) : `slot-${index + 1}`;
  return { id, weekday, startTime, endTime };
}

export function slotsOf(visit: Pick<Visit, 'start' | 'end' | 'recurrence' | 'recurrenceSlots'>): RecurrenceSlot[] {
  const recurrence = visit.recurrence ?? 'none';
  if (recurrence === 'none') return [];
  const cleaned = (visit.recurrenceSlots ?? [])
    .map((slot, index) => normalizeSlot(slot, index))
    .filter((slot): slot is RecurrenceSlot => Boolean(slot));
  if (cleaned.length) return cleaned;
  return [slotFromVisit(visit)];
}

export function seriesDateOf(visit: Pick<Visit, 'start' | 'scheduleDate'>): string {
  if (visit.scheduleDate && DATE.test(visit.scheduleDate)) return visit.scheduleDate;
  if (!visit.start) return dateKeyFromDate(new Date());
  return dateKeyOfVisit(visit);
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

function validTimeZone(zone: string): boolean {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: zone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** Minutes west of UTC for an IANA zone, matching Date#getTimezoneOffset. */
export function zoneOffsetMinutes(timeZone: string, now = new Date()): number {
  const utc = new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }));
  const zoned = new Date(now.toLocaleString('en-US', { timeZone }));
  return Math.round((utc.getTime() - zoned.getTime()) / 60000);
}

/** Home zone from the pulled homes.timezone, then the address guess. */
export function homeTimeZone(address?: string | null, timezone?: string | null): string {
  const stored = timezone?.trim() ?? '';
  if (stored && validTimeZone(stored)) return stored;
  const text = address ?? '';
  if (/(denver|colorado|\bCO\b)/i.test(text)) return 'America/Denver';
  if (/(los angeles|california|\bCA\b|san francisco)/i.test(text)) return 'America/Los_Angeles';
  if (/(chicago|illinois|\bIL\b)/i.test(text)) return 'America/Chicago';
  return 'America/New_York';
}

export function stampSchedule(
  date: string,
  now = new Date(),
  zone = homeTimeZone(),
): { scheduleDate: string; tzOffsetMinutes: number; timezone: string } {
  return { scheduleDate: date, tzOffsetMinutes: zoneOffsetMinutes(zone, now), timezone: zone };
}

export function validateSlots(slots: RecurrenceSlot[]): { ok: true; value: RecurrenceSlot[] } | { ok: false; reason: string } {
  if (!slots.length) return { ok: false, reason: 'Add at least one repeating time.' };
  if (slots.length > 14) return { ok: false, reason: 'A repeating event can have up to 14 times.' };
  const cleaned: RecurrenceSlot[] = [];
  const seen = new Set<string>();
  for (const [index, slot] of slots.entries()) {
    const next = normalizeSlot(slot, index);
    if (!next) return { ok: false, reason: 'Each repeating time needs a day, a start, and an end after the start.' };
    const key = `${next.weekday}|${next.startTime}|${next.endTime}`;
    if (seen.has(key)) return { ok: false, reason: 'Each repeating time has to be unique.' };
    seen.add(key);
    cleaned.push(next);
  }
  for (let i = 0; i < cleaned.length; i += 1) {
    for (let j = i + 1; j < cleaned.length; j += 1) {
      if (cleaned[i].weekday !== cleaned[j].weekday) continue;
      if (cleaned[i].startTime < cleaned[j].endTime && cleaned[j].startTime < cleaned[i].endTime) {
        return { ok: false, reason: 'Two times on the same day cannot overlap.' };
      }
    }
  }
  return { ok: true, value: cleaned };
}

function monthlyDates(first: Date, rangeStart: Date, rangeEnd: Date): Date[] {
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

export function exceptionKey(date: string, slotId: string): string {
  return `${date}::${slotId}`;
}

export function exceptionFor(
  visit: Pick<Visit, 'occurrenceExceptions'>,
  date: string,
  slotId: string,
): OccurrenceException | undefined {
  return (visit.occurrenceExceptions ?? []).find((row) => row.date === date && row.slotId === slotId);
}

function applyException(occurrence: VisitOccurrence, exception?: OccurrenceException): VisitOccurrence | null {
  if (!exception) return occurrence;
  if (exception.cancelled) return null;
  const start = exception.start || occurrence.start;
  const end = exception.end || occurrence.end;
  return {
    ...occurrence,
    start,
    end,
    date: dateKeyFromDate(new Date(start)),
    spId: exception.spId ?? occurrence.spId,
  };
}

function inRange(occurrence: VisitOccurrence, startBound: Date, endBound: Date): boolean {
  const day = parseLocalDate(occurrence.date);
  return day >= startBound && day <= endBound;
}

export function expandVisit(
  visit: Pick<Visit, 'id' | 'start' | 'end' | 'recurrence' | 'recurrenceSlots' | 'scheduleDate' | 'status'> & Partial<Pick<Visit, 'spId' | 'occurrenceExceptions'>>,
  rangeStart: Date,
  rangeEnd: Date,
): VisitOccurrence[] {
  if (visit.status === 'cancelled') return [];
  const recurrence = visit.recurrence ?? 'none';
  const series = parseLocalDate(seriesDateOf(visit));
  const startBound = new Date(rangeStart.getFullYear(), rangeStart.getMonth(), rangeStart.getDate());
  const endBound = new Date(rangeEnd.getFullYear(), rangeEnd.getMonth(), rangeEnd.getDate(), 23, 59, 59, 999);
  const wideStart = addLocalDays(startBound, -14);
  const wideEnd = addLocalDays(endBound, 14);
  if (recurrence === 'none') {
    const day = parseLocalDate(dateKeyOfVisit(visit));
    if (day < startBound || day > endBound) return [];
    return [{
      visitId: visit.id,
      slotId: 'once',
      date: dateKeyFromDate(day),
      originalDate: dateKeyFromDate(day),
      start: visit.start,
      end: visit.end,
      spId: visit.spId,
    }];
  }
  const slots = slotsOf(visit);
  const occurrences: VisitOccurrence[] = [];
  const push = (day: Date, slot: RecurrenceSlot) => {
    const originalDate = dateKeyFromDate(day);
    const base: VisitOccurrence = {
      visitId: visit.id,
      slotId: slot.id,
      date: originalDate,
      originalDate,
      start: atLocalTime(day, slot.startTime).toISOString(),
      end: atLocalTime(day, slot.endTime).toISOString(),
      spId: visit.spId,
    };
    const next = applyException(base, exceptionFor(visit, originalDate, slot.id));
    if (next && inRange(next, startBound, endBound)) occurrences.push(next);
  };
  if (recurrence === 'monthly') {
    const slot = slots[0] ?? slotFromVisit(visit);
    for (const day of monthlyDates(series, wideStart, wideEnd)) push(day, slot);
    return occurrences.sort((a, b) => +new Date(a.start) - +new Date(b.start));
  }
  const stepDays = recurrence === 'biweekly' ? 14 : 7;
  const cursor = startOfLocalWeek(series);
  for (let step = 0; step < 400 && cursor <= wideEnd; step += 1) {
    for (const slot of slots) {
      const day = addLocalDays(cursor, slot.weekday);
      if (day < series || day < wideStart || day > wideEnd) continue;
      push(day, slot);
    }
    cursor.setDate(cursor.getDate() + stepDays);
  }
  return occurrences.sort((a, b) => +new Date(a.start) - +new Date(b.start));
}

export function firstOccurrence(
  visit: Pick<Visit, 'id' | 'start' | 'end' | 'recurrence' | 'recurrenceSlots' | 'scheduleDate' | 'status'> & Partial<Pick<Visit, 'spId' | 'occurrenceExceptions'>>,
  from = new Date(),
): VisitOccurrence | null {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const end = addLocalDays(start, 400);
  return expandVisit(visit, start, end)[0] ?? expandVisit(visit, parseLocalDate(seriesDateOf(visit)), end)[0] ?? null;
}

export function occurrenceVisit<T extends Visit>(visit: T, occurrence: VisitOccurrence): T & { occurrenceKey: string; occurrenceDate: string; slotId: string } {
  return {
    ...visit,
    start: occurrence.start,
    end: occurrence.end,
    occurrenceKey: `${visit.id}::${occurrence.date}::${occurrence.slotId}`,
    occurrenceDate: occurrence.date,
    slotId: occurrence.slotId,
  };
}

export function expandVisits(visits: Visit[], rangeStart: Date, rangeEnd: Date): Array<Visit & { occurrenceKey: string; occurrenceDate: string; slotId: string }> {
  const rows: Array<Visit & { occurrenceKey: string; occurrenceDate: string; slotId: string }> = [];
  for (const visit of visits) {
    if (visit.status === 'cancelled') continue;
    for (const occurrence of expandVisit(visit, rangeStart, rangeEnd)) {
      rows.push(occurrenceVisit(visit, occurrence));
    }
  }
  return rows.sort((a, b) => +new Date(a.start) - +new Date(b.start));
}

export function visitsOnDay(visits: Visit[], day: Date): Array<Visit & { occurrenceKey: string; occurrenceDate: string; slotId: string }> {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  return expandVisits(visits, start, start);
}

export function upcomingOccurrences(visits: Visit[], from = new Date(), days = 30, limit = 20) {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const end = addLocalDays(start, days);
  return expandVisits(
    visits.filter((visit) => visit.status === 'scheduled' || visit.status === 'awaiting'),
    start,
    end,
  ).filter((row) => +new Date(row.end) >= +from - 60 * 60_000).slice(0, limit);
}

export function nextOccurrenceForProvider(visits: Visit[], spId: string, from = new Date()) {
  return upcomingOccurrences(
    visits.filter((visit) => visit.spId === spId && visit.status === 'scheduled'),
    from,
    60,
    1,
  )[0];
}

export function expandedForConflict(visits: Visit[], aroundStart: string, aroundEnd: string): Visit[] {
  const start = new Date(aroundStart);
  const end = new Date(aroundEnd);
  if (!Number.isFinite(+start) || !Number.isFinite(+end)) return visits;
  const rangeStart = addLocalDays(start, -2);
  const rangeEnd = addLocalDays(end, 2);
  return expandVisits(visits, rangeStart, rangeEnd);
}

export function seriesBounds(
  date: string,
  startTime: string,
  endTime: string,
  recurrence: VisitRecurrence,
  slots: RecurrenceSlot[],
): { start: string; end: string; scheduleDate: string } {
  if (recurrence === 'none') {
    return {
      start: atLocalTime(parseLocalDate(date), startTime).toISOString(),
      end: atLocalTime(parseLocalDate(date), endTime).toISOString(),
      scheduleDate: date,
    };
  }
  const draft: Visit = {
    id: 'draft',
    spId: '',
    clientId: '',
    start: atLocalTime(parseLocalDate(date), startTime).toISOString(),
    end: atLocalTime(parseLocalDate(date), endTime).toISOString(),
    status: 'scheduled',
    paymentStatus: 'unpaid',
    amount: 0,
    recurrence,
    recurrenceSlots: slots,
    scheduleDate: date,
  };
  const first = expandVisit(draft, parseLocalDate(date), addLocalDays(parseLocalDate(date), 62))[0];
  if (!first) {
    return {
      start: draft.start,
      end: draft.end,
      scheduleDate: date,
    };
  }
  return { start: first.start, end: first.end, scheduleDate: date };
}

export function formatSlotLabel(slot: RecurrenceSlot): string {
  const day = WEEKDAY_OPTIONS.find((row) => row.id === slot.weekday)?.short ?? 'Day';
  return `${day} ${formatClock(slot.startTime)}–${formatClock(slot.endTime)}`;
}

export function formatClock(time: string): string {
  const [hourRaw, minute] = time.split(':').map(Number);
  const hour = hourRaw || 0;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const twelve = hour % 12 || 12;
  return `${twelve}:${`${minute || 0}`.padStart(2, '0')} ${suffix}`;
}

export function recurrenceSummary(visit: Pick<Visit, 'start' | 'end' | 'recurrence' | 'recurrenceSlots'>): string {
  const recurrence = visit.recurrence ?? 'none';
  if (recurrence === 'none') return '';
  const slots = slotsOf(visit);
  const cadence = recurrence === 'weekly' ? 'Weekly' : recurrence === 'biweekly' ? 'Every two weeks' : 'Monthly';
  if (!slots.length) return cadence;
  return `${cadence}: ${slots.map(formatSlotLabel).join(', ')}`;
}

export function occurrenceEventId(visitId: string, date: string, slotId: string): string {
  return `${visitId}::${date}::${slotId}`;
}

export function visitIdFromEventId(eventId: string): string {
  return eventId.split('::')[0] || eventId;
}

export function occurrenceFromEventId(eventId: string): { visitId: string; date: string; slotId: string } {
  const [visitId, date, slotId] = eventId.split('::');
  return { visitId: visitId || eventId, date: date || '', slotId: slotId || '' };
}

export function upsertException(
  current: OccurrenceException[] | undefined,
  next: OccurrenceException,
): OccurrenceException[] {
  const rows = (current ?? []).filter((row) => !(row.date === next.date && row.slotId === next.slotId));
  return [...rows, next];
}
