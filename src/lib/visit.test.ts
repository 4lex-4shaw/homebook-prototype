import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { appointmentToVisit, migrateAppointments } from './visit';
import type { Appointment } from './types';

const appointment: Appointment = {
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

describe('unified visits', () => {
  it('turns a repeating appointment into a recurring visit', () => {
    const visit = appointmentToVisit(appointment, 'self');
    expect(visit.title).toBe('Filter change');
    expect(visit.kind).toBe('recurring');
    expect(visit.recurrence).toBe('weekly');
    expect(visit.spId).toBe('sp-maria');
  });

  it('migrates leftover appointments and clears the duplicate list', () => {
    const state = emptyHomeState();
    state.appointments = [appointment];
    const next = migrateAppointments(state, 'self');
    expect(next.appointments).toEqual([]);
    expect(next.visits).toHaveLength(1);
    expect(next.visits[0]?.title).toBe('Filter change');
  });
});
