/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearScheduleDraft,
  draftsMatch,
  readScheduleDraft,
  readScheduleFormOpen,
  scheduleDraftScope,
  writeScheduleDraft,
  writeScheduleFormOpen,
  type ScheduleEventDraft,
} from './scheduleDraft';

const sample: ScheduleEventDraft = {
  title: 'Boiler check',
  date: '2026-12-30',
  startTime: '09:00',
  endTime: '10:00',
  providerId: '',
  location: '12 Oak Street',
  notes: 'Side door',
  recurrence: 'none',
};

describe('schedule drafts', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('namespaces drafts per home and viewer', () => {
    expect(scheduleDraftScope({ demo: false, persona: 'customer', activeSpId: '', homeId: 'home-a' })).toBe('home-a:owner');
    expect(scheduleDraftScope({ demo: false, persona: 'customer', activeSpId: '', homeId: 'home-a', role: 'co_owner' })).toBe('home-a:co_owner');
    expect(scheduleDraftScope({ demo: false, persona: 'provider', activeSpId: 'sp-1', homeId: 'home-a' })).toBe('home-a:provider:sp-1');
    expect(scheduleDraftScope({ demo: true, persona: 'customer', activeSpId: '' })).toBe('demo:owner');
  });

  it('keeps typed event fields across a reload and drops them after save', () => {
    const scope = 'home-a:owner';
    writeScheduleDraft(scope, { ...sample, recurrenceSlots: [{ id: 'slot-1', weekday: 1, startTime: '13:00', endTime: '15:00' }] });
    writeScheduleFormOpen(scope, { date: sample.date });
    expect(readScheduleDraft(scope)?.title).toBe('Boiler check');
    expect(readScheduleDraft(scope)?.recurrenceSlots?.[0]?.weekday).toBe(1);
    expect(readScheduleFormOpen(scope)).toEqual({ date: sample.date });
    clearScheduleDraft(scope);
    writeScheduleFormOpen(scope, null);
    expect(readScheduleDraft(scope)).toBeNull();
    expect(readScheduleFormOpen(scope)).toBeNull();
  });

  it('does not keep a draft that still matches the saved event', () => {
    const scope = 'home-a:owner';
    const saved = { ...sample, id: 'visit-1' };
    writeScheduleDraft(scope, saved, saved);
    expect(readScheduleDraft(scope, 'visit-1')).toBeNull();
    expect(draftsMatch(saved, saved)).toBe(true);
  });
});
