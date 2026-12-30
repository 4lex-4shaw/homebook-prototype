import { slotsOf } from './recurrence';
import type { RecurrenceSlot, Visit } from './types';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function providerFirstName(name: string | undefined): string {
  const first = (name ?? '').trim().split(/\s+/)[0] ?? '';
  return first || 'there';
}

export function parseEventReply(body: string): 'confirm' | 'reject' | null {
  const text = body.trim().toLowerCase().replace(/[.!]+$/g, '');
  if (text === 'yes' || text === 'y') return 'confirm';
  if (text === 'no' || text === 'n') return 'reject';
  return null;
}

function clockParts(date: Date): { hour: number; minute: number; suffix: 'AM' | 'PM' } {
  const hour24 = date.getHours();
  return {
    hour: hour24 % 12 || 12,
    minute: date.getMinutes(),
    suffix: hour24 >= 12 ? 'PM' : 'AM',
  };
}

function clockLabel(hour: number, minute: number, suffix: 'AM' | 'PM', withSuffix: boolean): string {
  const time = minute ? `${hour}:${`${minute}`.padStart(2, '0')}` : `${hour}`;
  return withSuffix ? `${time} ${suffix}` : time;
}

export function formatClockRange(start: Date, end: Date): string {
  const from = clockParts(start);
  const to = clockParts(end);
  if (from.suffix === to.suffix) {
    return `${clockLabel(from.hour, from.minute, from.suffix, false)} to ${clockLabel(to.hour, to.minute, to.suffix, true)}`;
  }
  return `${clockLabel(from.hour, from.minute, from.suffix, true)} to ${clockLabel(to.hour, to.minute, to.suffix, true)}`;
}

function slotClockRange(slot: RecurrenceSlot): string {
  const [startHour, startMinute] = slot.startTime.split(':').map(Number);
  const [endHour, endMinute] = slot.endTime.split(':').map(Number);
  const start = new Date(2026, 0, 1, startHour || 0, startMinute || 0);
  const end = new Date(2026, 0, 1, endHour || 0, endMinute || 0);
  return formatClockRange(start, end);
}

export function formatOneTimeWhen(startIso: string, endIso: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  return `${SHORT_DAYS[start.getDay()]}, ${MONTHS[start.getMonth()]} ${start.getDate()}, ${formatClockRange(start, end)}`;
}

function ordinalDay(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  if (day % 10 === 1) return `${day}st`;
  if (day % 10 === 2) return `${day}nd`;
  if (day % 10 === 3) return `${day}rd`;
  return `${day}th`;
}

function seriesStart(visit: Pick<Visit, 'start' | 'scheduleDate'>): Date {
  const startKey = visit.scheduleDate || visit.start.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(startKey)
    ? new Date(Number(startKey.slice(0, 4)), Number(startKey.slice(5, 7)) - 1, Number(startKey.slice(8, 10)))
    : new Date(visit.start);
}

export function formatRecurringWhen(visit: Pick<Visit, 'start' | 'end' | 'recurrence' | 'recurrenceSlots' | 'scheduleDate'>): string {
  const slots = slotsOf(visit);
  const start = seriesStart(visit);
  const parts = slots.map((slot) => {
    const time = slotClockRange(slot);
    if (visit.recurrence === 'biweekly') return `every other ${WEEKDAYS[slot.weekday] ?? 'Day'} ${time}`;
    if (visit.recurrence === 'monthly') return `monthly on the ${ordinalDay(start.getDate())}, ${time}`;
    return `${WEEKDAYS[slot.weekday] ?? 'Day'}s ${time}`;
  });
  const unique = visit.recurrence === 'monthly' ? [...new Set(parts)] : parts;
  const joined = unique.length <= 1
    ? (unique[0] ?? '')
    : `${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`;
  return `${joined} starting ${MONTHS[start.getMonth()]} ${start.getDate()}`;
}

export function eventWhenLabel(visit: Pick<Visit, 'start' | 'end' | 'recurrence' | 'recurrenceSlots' | 'scheduleDate' | 'kind'>): string {
  if (visit.recurrence && visit.recurrence !== 'none') return formatRecurringWhen(visit);
  return formatOneTimeWhen(visit.start, visit.end);
}

export function eventKindWord(visit: Pick<Visit, 'recurrence' | 'kind'>): 'one-time' | 'recurring' {
  return visit.recurrence && visit.recurrence !== 'none' ? 'recurring' : 'one-time';
}

export function eventRequestSentence(input: {
  providerName?: string;
  ownerName?: string;
  visit: Pick<Visit, 'start' | 'end' | 'recurrence' | 'recurrenceSlots' | 'scheduleDate' | 'kind'>;
}): string {
  const provider = providerFirstName(input.providerName);
  const owner = (input.ownerName ?? '').trim();
  return `${provider}, ${owner} has requested a ${eventKindWord(input.visit)} appointment for ${eventWhenLabel(input.visit)}. Please reply YES to confirm, or NO to reject.`;
}

export function eventDecisionSentence(input: {
  providerName?: string;
  visit: Pick<Visit, 'start' | 'end' | 'recurrence' | 'recurrenceSlots' | 'scheduleDate' | 'kind'>;
  status: 'confirmed' | 'rejected';
}): string {
  const provider = providerFirstName(input.providerName);
  const verb = input.status === 'confirmed' ? 'confirmed' : 'rejected';
  return `${provider} ${verb} the ${eventKindWord(input.visit)} appointment for ${eventWhenLabel(input.visit)}.`;
}

export function eventRequestSms(sentence: string, link: string): string {
  return `${sentence}\n${link}`;
}

export function eventDecisionMessageId(visitId: string): string {
  return `ed-${visitId}`.slice(0, 80);
}
