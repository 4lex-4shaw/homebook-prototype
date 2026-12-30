import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { assignedProviderId } from './calendar';
import { applyProviderView, recordsFromState, type RemoteRecord } from './household';
import type { Provider, Visit } from './types';

const helper = {
  id: 'sp-pat',
  name: 'Pat',
  kind: 'cleaner',
} as Provider;

const ownerEvent: Visit = {
  id: 'visit-owner-only',
  spId: '',
  clientId: 'self',
  start: '2026-12-30T15:00:00.000Z',
  end: '2026-12-30T16:00:00.000Z',
  status: 'scheduled',
  paymentStatus: 'unpaid',
  amount: 0,
  title: 'Piano tuner',
  notes: 'Leave the bench key on the piano.',
  kind: 'adhoc',
};

const helperVisit: Visit = {
  ...ownerEvent,
  id: 'visit-pat',
  spId: helper.id,
  title: 'Clean',
  notes: 'Kitchen first',
};

describe('no-provider events stay with owners', () => {
  it('treats blank provider ids as unassigned', () => {
    expect(assignedProviderId('')).toBe('');
    expect(assignedProviderId('  ')).toBe('');
    expect(assignedProviderId(null)).toBe('');
    expect(assignedProviderId('sp-pat')).toBe('sp-pat');
  });

  it('stores a no-provider event with a null provider id', () => {
    const packed = recordsFromState({
      ...emptyHomeState(),
      visits: [ownerEvent, helperVisit],
    }, [], ownerEvent.start);
    const ownerRow = packed.records.find((row) => row.id === ownerEvent.id);
    const helperRow = packed.records.find((row) => row.id === helperVisit.id);
    expect(ownerRow?.payload.spId).toBeNull();
    expect(ownerRow?.payload.notes).toBe(ownerEvent.notes);
    expect(helperRow?.payload.spId).toBe(helper.id);
  });

  it('hides no-provider events and their notes from a provider view', () => {
    const remote: RemoteRecord[] = [
      { kind: 'provider', id: helper.id, payload: { ...helper }, updated_at: helperVisit.start, deleted_at: null },
      { kind: 'visit', id: ownerEvent.id, payload: { ...ownerEvent, spId: null }, updated_at: ownerEvent.start, deleted_at: null },
      { kind: 'visit', id: helperVisit.id, payload: { ...helperVisit }, updated_at: helperVisit.start, deleted_at: null },
    ];
    const view = applyProviderView(
      { ...emptyHomeState(), persona: 'provider', activeSpId: helper.id, providers: [helper] },
      remote,
      helper,
    );
    expect(view.visits.map((visit) => visit.id)).toEqual([helperVisit.id]);
    expect(view.visits.some((visit) => visit.notes === ownerEvent.notes)).toBe(false);
  });

  it('keeps no-provider privacy in the local migration and does not apply it live', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261229180234_no_provider_event_privacy.sql', import.meta.url), 'utf8');
    const calendar = readFileSync(new URL('../pages/calendar.tsx', import.meta.url), 'utf8');
    const home = readFileSync(new URL('../pages/home.tsx', import.meta.url), 'utf8');
    const house = readFileSync(new URL('../pages/houseHome.tsx', import.meta.url), 'utf8');
    const modal = readFileSync(new URL('../components/BookVisitModal.tsx', import.meta.url), 'utf8');
    expect(sql).toContain('NOT applied live');
    expect(sql).toContain('household.assigned_event_provider');
    expect(sql).toContain("jsonb_set(coalesce(new.payload, '{}'::jsonb), '{spId}', 'null'::jsonb, true)");
    expect(sql).toContain("household.assigned_event_provider('visit', r.payload) = v_sp");
    expect(sql).toContain("p_kind in ('visit', 'appointment')");
    expect(calendar).toContain('Request a visit');
    expect(calendar).toContain('data-testid="schedule-new-event"');
    expect(calendar).toContain('className="btn btn-small" data-testid="schedule-new-event"');
    expect(calendar).toContain('No provider');
    expect(calendar).not.toContain('Book a visit');
    expect(calendar).not.toContain('btn-soft');
    expect(home).toContain('Request a visit');
    expect(house).toContain('Request a visit');
    expect(modal).toContain('Request a visit');
  });
});
