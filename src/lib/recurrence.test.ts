import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { visitEvents } from './calendar';
import { expandVisit, recurrenceSummary, slotsOf, validateSlots } from './recurrence';
import { overlapProblem } from './schedule';
import type { Visit } from './types';

const series: Visit = {
  id: 'visit-piano',
  spId: 'sp-lena',
  clientId: 'home-1',
  start: new Date('2026-12-28T13:00:00').toISOString(),
  end: new Date('2026-12-28T15:00:00').toISOString(),
  status: 'scheduled',
  paymentStatus: 'unpaid',
  amount: 0,
  title: 'Piano practice coverage',
  recurrence: 'weekly',
  scheduleDate: '2026-12-28',
  recurrenceSlots: [
    { id: 'mon', weekday: 1, startTime: '13:00', endTime: '15:00' },
    { id: 'wed', weekday: 3, startTime: '14:00', endTime: '16:00' },
    { id: 'fri', weekday: 5, startTime: '13:30', endTime: '15:30' },
  ],
};

describe('multi-slot recurrence', () => {
  it('expands Monday, Wednesday, and Friday as one series', () => {
    const rows = expandVisit(series, new Date(2026, 11, 28), new Date(2027, 0, 3));
    expect(rows.map((row) => `${row.date} ${row.slotId}`)).toEqual([
      '2026-12-28 mon',
      '2026-12-30 wed',
      '2027-01-01 fri',
    ]);
    expect(new Date(rows[1].start).getHours()).toBe(14);
    expect(new Date(rows[2].start).getMinutes()).toBe(30);
  });

  it('migrates a legacy weekly visit into one slot', () => {
    const legacy: Visit = {
      ...series,
      recurrenceSlots: undefined,
      start: new Date('2026-11-02T09:00:00').toISOString(),
      end: new Date('2026-11-02T10:00:00').toISOString(),
      scheduleDate: '2026-11-02',
    };
    expect(slotsOf(legacy)).toEqual([
      { id: 'slot-1', weekday: 1, startTime: '09:00', endTime: '10:00' },
    ]);
    const events = visitEvents([legacy], () => 'Maria', new Date(2026, 10, 1), new Date(2026, 10, 16));
    expect(events.map((event) => event.start.getDate())).toEqual([2, 9, 16]);
  });

  it('rejects overlapping times on the same weekday', () => {
    const bad = validateSlots([
      { id: 'a', weekday: 1, startTime: '13:00', endTime: '15:00' },
      { id: 'b', weekday: 1, startTime: '14:00', endTime: '16:00' },
    ]);
    expect(bad.ok).toBe(false);
  });

  it('treats a later Wednesday slot as busy for the same provider', () => {
    const problem = overlapProblem(
      [series],
      new Date('2026-12-30T14:30:00').toISOString(),
      new Date('2026-12-30T15:00:00').toISOString(),
    );
    expect(problem).toMatch(/overlaps/);
  });

  it('summarizes every slot in the series', () => {
    expect(recurrenceSummary(series)).toContain('Mon 1:00 PM');
    expect(recurrenceSummary(series)).toContain('Wed 2:00 PM');
    expect(recurrenceSummary(series)).toContain('Fri 1:30 PM');
  });

  it('moves only the edited Wednesday occurrence', () => {
    const moved: Visit = {
      ...series,
      occurrenceExceptions: [{
        date: '2026-12-30',
        slotId: 'wed',
        start: new Date('2026-12-31T16:00:00').toISOString(),
        end: new Date('2026-12-31T18:00:00').toISOString(),
      }],
    };
    const rows = expandVisit(moved, new Date(2026, 11, 28), new Date(2027, 0, 3));
    expect(rows.map((row) => `${row.date} ${row.slotId}`)).toEqual([
      '2026-12-28 mon',
      '2026-12-31 wed',
      '2027-01-01 fri',
    ]);
    expect(rows.find((row) => row.slotId === 'mon')?.date).toBe('2026-12-28');
  });

  it('hides a cancelled Wednesday and leaves the other slots', () => {
    const cancelled: Visit = {
      ...series,
      occurrenceExceptions: [{ date: '2026-12-30', slotId: 'wed', cancelled: true }],
    };
    const rows = expandVisit(cancelled, new Date(2026, 11, 28), new Date(2027, 0, 3));
    expect(rows.map((row) => row.slotId)).toEqual(['mon', 'fri']);
  });

  it('ships a local-only migration that stores slots on one visit', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261229190000_multi_slot_recurrence.sql', import.meta.url), 'utf8');
    expect(sql).toContain('create table if not exists household.visit_recurrence_slots');
    expect(sql).toContain('household.expand_visit_windows');
    expect(sql).toContain('grant select on table household.visit_recurrence_slots to authenticated');
    expect(sql).toContain('alter publication supabase_realtime add table household.visit_recurrence_slots');
    expect(sql).toContain('replica identity full');
    expect(sql).toContain('Do not apply this from the coding agent against production');
    expect(sql).toContain('provider_busy_slots');
    expect(sql).toContain('household.assigned_event_provider');
    expect(sql).not.toContain('20261127000000_feedback_baseline');
  });

  it('ships a local-only migration for one-occurrence exceptions', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261229193000_visit_occurrence_exceptions.sql', import.meta.url), 'utf8');
    expect(sql).toContain('create table if not exists household.visit_occurrence_exceptions');
    expect(sql).toContain('grant select on table household.visit_occurrence_exceptions to authenticated');
    expect(sql).toContain('alter publication supabase_realtime add table household.visit_occurrence_exceptions');
    expect(sql).toContain('Do not apply this from the coding agent against production');
    expect(sql).toContain('household.assigned_event_provider');
  });
});
