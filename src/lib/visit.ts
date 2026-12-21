import type { Appointment, State, Visit, VisitRecurrence } from './types';

export function appointmentToVisit(appointment: Appointment, clientId: string): Visit {
  const start = new Date(`${appointment.date}T${appointment.startTime}:00`);
  const end = new Date(`${appointment.date}T${appointment.endTime}:00`);
  const awaiting = appointment.confirmStatus === 'awaiting';
  return {
    id: appointment.id.startsWith('visit-') ? appointment.id : `visit-${appointment.id}`,
    spId: appointment.providerId,
    clientId,
    start: start.toISOString(),
    end: end.toISOString(),
    status: awaiting ? 'awaiting' : 'scheduled',
    paymentStatus: 'unpaid',
    amount: 0,
    title: appointment.title,
    location: appointment.location,
    notes: appointment.notes,
    recurrence: appointment.recurrence ?? 'none',
    kind: appointment.recurrence && appointment.recurrence !== 'none' ? 'recurring' : 'adhoc',
    confirmToken: appointment.confirmToken,
    confirmSummary: appointment.confirmSummary,
    confirmProfile: appointment.confirmProfile,
    confirmStatus: appointment.confirmStatus,
    createdAt: appointment.createdAt,
    updatedAt: appointment.updatedAt,
  };
}

/** Fold leftover Appointment rows into Visit and drop the duplicate list. */
export function migrateAppointments(state: State, clientId: string): State {
  const leftover = Array.isArray(state.appointments) ? state.appointments : [];
  if (!leftover.length) {
    return { ...state, appointments: [], visits: (state.visits ?? []).map(normalizeVisit) };
  }
  const existing = new Set((state.visits ?? []).map((visit) => visit.id));
  const migrated = leftover
    .map((row) => appointmentToVisit(row, clientId))
    .filter((visit) => !existing.has(visit.id) && !existing.has(visit.id.replace(/^visit-/, '')));
  return {
    ...state,
    visits: [...(state.visits ?? []).map(normalizeVisit), ...migrated],
    appointments: [],
  };
}

export function normalizeVisit(visit: Visit): Visit {
  return {
    ...visit,
    recurrence: visit.recurrence ?? 'none',
    kind: visit.kind ?? (visit.recurrence && visit.recurrence !== 'none' ? 'recurring' : visit.spId ? 'booking' : 'adhoc'),
  };
}

export function visitDateKey(visit: Visit): string {
  const date = new Date(visit.start);
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function visitClock(iso: string): string {
  const date = new Date(iso);
  return `${`${date.getHours()}`.padStart(2, '0')}:${`${date.getMinutes()}`.padStart(2, '0')}`;
}

export function recurrenceOf(visit: Visit): VisitRecurrence {
  return visit.recurrence ?? 'none';
}
