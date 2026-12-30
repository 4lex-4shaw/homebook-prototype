import { readMeta } from './householdCache';
import type { AppointmentRecurrence, RecurrenceSlot, State } from './types';

export interface ScheduleEventDraft {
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
}

export interface ScheduleOccurrenceDraft {
  visitId: string;
  date: string;
  slotId: string;
  startDate: string;
  startTime: string;
  endTime: string;
  providerId: string;
}

export interface ScheduleFormOpen {
  id?: string;
  date: string;
  slotId?: string;
  occurrenceDate?: string;
}

export interface ScheduleEditScope {
  id: string;
  date: string;
  slotId: string;
  occurrenceDate: string;
}

const DRAFT_PREFIX = 'homebook.scheduleDraft.';
const OCCURRENCE_PREFIX = 'homebook.scheduleOccurrenceDraft.';
const FORM_PREFIX = 'homebook.scheduleForm.';
const SCOPE_PREFIX = 'homebook.scheduleEditScope.';

function storage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/** Keep drafts on this home and this viewer so Owner and Provider copies cannot leak. */
export function scheduleDraftScope(input: {
  demo: boolean;
  persona: State['persona'];
  activeSpId: string;
  homeId?: string | null;
  role?: string | null;
}): string {
  const home = input.demo ? 'demo' : (input.homeId || readMeta()?.homeId || 'local');
  if (input.persona === 'provider') return `${home}:provider:${input.activeSpId || 'none'}`;
  const role = input.role ?? readMeta()?.role;
  if (role === 'co_owner' || readMeta()?.coOwner) return `${home}:co_owner`;
  return `${home}:owner`;
}

function draftKey(scope: string, eventId?: string): string {
  return `${DRAFT_PREFIX}${scope}.${eventId || 'new'}`;
}

function formKey(scope: string): string {
  return `${FORM_PREFIX}${scope}`;
}

function asSlots(value: unknown): RecurrenceSlot[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const slots = value.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const slot = row as Partial<RecurrenceSlot>;
    if (typeof slot.id !== 'string' || typeof slot.weekday !== 'number') return [];
    if (typeof slot.startTime !== 'string' || typeof slot.endTime !== 'string') return [];
    return [{ id: slot.id, weekday: slot.weekday, startTime: slot.startTime, endTime: slot.endTime }];
  });
  return slots.length ? slots : undefined;
}

function asDraft(value: unknown): ScheduleEventDraft | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<ScheduleEventDraft>;
  if (typeof row.title !== 'string' || typeof row.date !== 'string') return null;
  if (typeof row.startTime !== 'string' || typeof row.endTime !== 'string') return null;
  if (typeof row.providerId !== 'string' || typeof row.location !== 'string' || typeof row.notes !== 'string') return null;
  const recurrence = row.recurrence;
  if (recurrence !== 'none' && recurrence !== 'weekly' && recurrence !== 'biweekly' && recurrence !== 'monthly') return null;
  return {
    id: typeof row.id === 'string' ? row.id : undefined,
    title: row.title,
    date: row.date,
    startTime: row.startTime,
    endTime: row.endTime,
    providerId: row.providerId,
    location: row.location,
    notes: row.notes,
    recurrence,
    recurrenceSlots: asSlots(row.recurrenceSlots),
  };
}

export function draftsMatch(left: ScheduleEventDraft, right: ScheduleEventDraft): boolean {
  return left.title === right.title
    && left.date === right.date
    && left.startTime === right.startTime
    && left.endTime === right.endTime
    && left.providerId === right.providerId
    && left.location === right.location
    && left.notes === right.notes
    && left.recurrence === right.recurrence
    && JSON.stringify(left.recurrenceSlots ?? []) === JSON.stringify(right.recurrenceSlots ?? []);
}

export function readScheduleDraft(scope: string, eventId?: string): ScheduleEventDraft | null {
  const store = storage();
  if (!store) return null;
  try {
    return asDraft(JSON.parse(store.getItem(draftKey(scope, eventId)) || 'null'));
  } catch {
    return null;
  }
}

export function writeScheduleDraft(scope: string, draft: ScheduleEventDraft, baseline?: ScheduleEventDraft): void {
  const store = storage();
  if (!store) return;
  const key = draftKey(scope, draft.id);
  try {
    if (baseline && draftsMatch(draft, baseline)) {
      store.removeItem(key);
      return;
    }
    store.setItem(key, JSON.stringify(draft));
  } catch {
    /* Private mode can refuse storage. The open form still holds the fields. */
  }
}

export function clearScheduleDraft(scope: string, eventId?: string): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(draftKey(scope, eventId));
  } catch {
    /* ignore */
  }
}

function occurrenceKey(scope: string, visitId: string, date: string, slotId: string): string {
  return `${OCCURRENCE_PREFIX}${scope}.${visitId}.${date}.${slotId}`;
}

function asOccurrenceDraft(value: unknown): ScheduleOccurrenceDraft | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<ScheduleOccurrenceDraft>;
  if (typeof row.visitId !== 'string' || typeof row.date !== 'string' || typeof row.slotId !== 'string') return null;
  if (typeof row.startDate !== 'string' || typeof row.startTime !== 'string' || typeof row.endTime !== 'string') return null;
  if (typeof row.providerId !== 'string') return null;
  return {
    visitId: row.visitId,
    date: row.date,
    slotId: row.slotId,
    startDate: row.startDate,
    startTime: row.startTime,
    endTime: row.endTime,
    providerId: row.providerId,
  };
}

export function readOccurrenceDraft(scope: string, visitId: string, date: string, slotId: string): ScheduleOccurrenceDraft | null {
  const store = storage();
  if (!store) return null;
  try {
    return asOccurrenceDraft(JSON.parse(store.getItem(occurrenceKey(scope, visitId, date, slotId)) || 'null'));
  } catch {
    return null;
  }
}

export function writeOccurrenceDraft(scope: string, draft: ScheduleOccurrenceDraft, baseline?: ScheduleOccurrenceDraft): void {
  const store = storage();
  if (!store) return;
  const key = occurrenceKey(scope, draft.visitId, draft.date, draft.slotId);
  try {
    if (
      baseline
      && draft.startDate === baseline.startDate
      && draft.startTime === baseline.startTime
      && draft.endTime === baseline.endTime
      && draft.providerId === baseline.providerId
    ) {
      store.removeItem(key);
      return;
    }
    store.setItem(key, JSON.stringify(draft));
  } catch {
    /* Private mode can refuse storage. The open form still holds the fields. */
  }
}

export function clearOccurrenceDraft(scope: string, visitId: string, date: string, slotId: string): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(occurrenceKey(scope, visitId, date, slotId));
  } catch {
    /* ignore */
  }
}

export function readScheduleFormOpen(scope: string): ScheduleFormOpen | null {
  const store = storage();
  if (!store) return null;
  try {
    const parsed = JSON.parse(store.getItem(formKey(scope)) || 'null') as Partial<ScheduleFormOpen> | null;
    if (!parsed || typeof parsed.date !== 'string' || !parsed.date) return null;
    return {
      id: typeof parsed.id === 'string' ? parsed.id : undefined,
      date: parsed.date,
      slotId: typeof parsed.slotId === 'string' ? parsed.slotId : undefined,
      occurrenceDate: typeof parsed.occurrenceDate === 'string' ? parsed.occurrenceDate : undefined,
    };
  } catch {
    return null;
  }
}

export function readScheduleEditScope(scope: string): ScheduleEditScope | null {
  const store = storage();
  if (!store) return null;
  try {
    const parsed = JSON.parse(store.getItem(`${SCOPE_PREFIX}${scope}`) || 'null') as Partial<ScheduleEditScope> | null;
    if (!parsed || typeof parsed.id !== 'string' || typeof parsed.date !== 'string') return null;
    if (typeof parsed.slotId !== 'string' || typeof parsed.occurrenceDate !== 'string') return null;
    return { id: parsed.id, date: parsed.date, slotId: parsed.slotId, occurrenceDate: parsed.occurrenceDate };
  } catch {
    return null;
  }
}

export function writeScheduleEditScope(scope: string, open: ScheduleEditScope | null): void {
  const store = storage();
  if (!store) return;
  try {
    if (!open) store.removeItem(`${SCOPE_PREFIX}${scope}`);
    else store.setItem(`${SCOPE_PREFIX}${scope}`, JSON.stringify(open));
  } catch {
    /* ignore */
  }
}

export function writeScheduleFormOpen(scope: string, open: ScheduleFormOpen | null): void {
  const store = storage();
  if (!store) return;
  try {
    if (!open) store.removeItem(formKey(scope));
    else store.setItem(formKey(scope), JSON.stringify(open));
  } catch {
    /* ignore */
  }
}
