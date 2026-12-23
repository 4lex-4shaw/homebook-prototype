import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyProviderView, providerVisibleToMember } from './household';
import { keepUnsyncedProviderVisits, materializeAcceptedVisits, providerHourlyRate } from './acceptedVisits';
import { emptyHomeState } from '../data/load';
import { leaveReady, markLeaveChecklistDone, checkInVisit } from './visitLive';
import { mergePhase4 } from './providerRemote';
import type { Provider, Visit } from './types';

const helper = {
  id: 'sp-pat',
  name: 'Pat',
  kind: 'cleaner',
  rate: 42,
  venmo: 'pat-pay',
  zelle: 'pat@pay.test',
} as Provider;

const visit: Visit = {
  id: 'visit-accept',
  spId: 'sp-pat',
  clientId: 'self',
  start: '2026-12-24T14:00:00.000Z',
  end: '2026-12-24T15:00:00.000Z',
  status: 'scheduled',
  paymentStatus: 'unpaid',
  amount: 42,
};

describe('PR 207 visit, rate, restock, and proof fixes', () => {
  it('keeps a provider’s own rate and payout handles', () => {
    expect(providerVisibleToMember(helper, 'sp-pat').rate).toBe(42);
    expect(providerVisibleToMember(helper, 'sp-pat').venmo).toBe('pat-pay');
    expect(providerVisibleToMember(helper, 'sp-other').rate).toBe(0);
    const view = applyProviderView(
      { ...emptyHomeState(), persona: 'provider', activeSpId: helper.id },
      [{ kind: 'provider', id: helper.id, payload: { ...helper }, updated_at: visit.start, deleted_at: null }],
      helper,
    );
    expect(view.providers[0]?.rate).toBe(42);
  });

  it('falls back to the visit rate when the profile rate is still empty', () => {
    expect(providerHourlyRate({ ...helper, rate: 0 }, [visit])).toBe(42);
  });

  it('puts an accepted different-time request on the calendar', () => {
    const state = {
      ...emptyHomeState(),
      providers: [helper],
      threads: [{ id: 'thread-sp-pat', spId: 'sp-pat', clientId: 'self' }],
      messages: [{
        id: 'msg-accept',
        threadId: 'thread-sp-pat',
        from: 'customer' as const,
        body: 'Could we book Thursday?',
        createdAt: visit.start,
        proposal: {
          kind: 'booking' as const,
          status: 'accepted' as const,
          chosen: 0,
          visitId: visit.id,
          slots: [{ start: visit.start, end: visit.end }],
        },
      }],
    };
    const next = materializeAcceptedVisits(state);
    expect(next.visits[0]?.id).toBe(visit.id);
    expect(next.visits[0]?.start).toBe(visit.start);
  });

  it('keeps a locally accepted visit until the server has seen it', () => {
    expect(keepUnsyncedProviderVisits([visit], [], 'sp-pat', new Set()).map((row) => row.id)).toEqual([visit.id]);
    expect(keepUnsyncedProviderVisits([visit], [], 'sp-pat', new Set([visit.id]))).toEqual([]);
  });

  it('marks leave tasks done at check-in so clock-out can enable', () => {
    const arrived = markLeaveChecklistDone(checkInVisit(visit, '2026-12-24T14:01:00.000Z'));
    expect(leaveReady(arrived)).toBe(true);
  });

  it('overlays live checklist and proof from phase4_pull', () => {
    const next = mergePhase4({ ...emptyHomeState(), visits: [visit] }, {
      visits: [{
        visit_id: visit.id,
        checked_in_at: '2026-12-24T14:01:00.000Z',
        checklist: [{ id: 'task-1', label: 'Kitchen', done: true }],
        leave_checklist: [{ id: 'leave-1', label: 'Lock the door', done: true }],
        proof: [{ id: 'proof-1', photoSrc: 'storage:home/visits/p.jpg', caption: 'Visit photo', createdAt: visit.start }],
      }],
      issues: [],
    });
    expect(next.visits[0]?.checkedInAt).toBe('2026-12-24T14:01:00.000Z');
    expect(next.visits[0]?.leaveChecklist?.[0]?.done).toBe(true);
    expect(next.visits[0]?.proof?.[0]?.photoSrc).toContain('storage:');
    expect(next.issues).toEqual([]);
  });

  it('ships the provider rate and accepted-visit migration', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261223182000_provider_rate_accepted_visit.sql', import.meta.url), 'utf8');
    expect(sql).toContain("when r.kind = 'provider' then r.payload - 'notes'");
    expect(sql).not.toContain("r.payload - 'notes' - 'rate' - 'venmo' - 'zelle' - 'bio'");
    expect(sql).not.toContain("r.payload - 'notes' - 'bio'");
    expect(sql).toContain('insert into household.records');
    expect(sql).toContain('Apply after 20261223160000_e2e_sync_confirm_invoice_proposal.sql');
    const camera = readFileSync(new URL('./native/camera.ts', import.meta.url), 'utf8');
    expect(camera).toContain('if (!isNativePlatform()) return pickWebPhoto();');
    const visitPage = readFileSync(new URL('../pages/visits.tsx', import.meta.url), 'utf8');
    expect(visitPage).toContain('Cancelled');
    expect(visitPage).toContain('Checked out');
    const voice = readFileSync(new URL('../pages/day1.tsx', import.meta.url), 'utf8');
    expect(voice).toContain('saveClip');
    expect(voice).toContain('Attach audio');
  });
});
