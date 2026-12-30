import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import {
  collectTombstones,
  convergeHousehold,
  markAccessRefused,
  recordsFromState,
  recordsNeedPush,
  settleAccessPush,
  visitAccessRefused,
} from './household';
import { normalizeHomeState } from './homeStateGuard';
import type { Visit } from './types';

const calendar = readFileSync(new URL('../pages/calendar.tsx', import.meta.url), 'utf8');

function visit(id: string, extra: Partial<Visit> = {}): Visit {
  return {
    id,
    spId: 'sp-gail',
    clientId: 'home',
    start: '2026-12-31T14:00:00.000Z',
    end: '2026-12-31T15:00:00.000Z',
    status: 'scheduled',
    paymentStatus: 'unpaid',
    amount: 40,
    updatedAt: '2026-12-30T12:00:00.000Z',
    ...extra,
  };
}

describe('provider access refusal on the phone', () => {
  it('stops pushing a refused visit and keeps it after a pull', () => {
    const local = {
      ...emptyHomeState(),
      visits: [visit('visit-refused', { accessRefused: true }), visit('visit-ok', { spId: 'sp-active' })],
    };
    const built = recordsFromState(local, [], '2026-12-30T12:00:00.000Z');
    expect(built.records.filter((row) => row.kind === 'visit').map((row) => row.id)).toEqual(['visit-ok']);
    expect(built.records.some((row) => row.id === 'visit-refused')).toBe(false);
    expect(recordsNeedPush(
      built.records.filter((row) => row.kind === 'visit'),
      [{
        kind: 'visit',
        id: 'visit-ok',
        payload: { ...visit('visit-ok', { spId: 'sp-active' }), updatedAt: '2026-12-30T12:00:00.000Z' },
        updated_at: '2026-12-30T12:00:00.000Z',
        deleted_at: null,
      }],
    )).toBe(false);

    const marked = markAccessRefused({ ...emptyHomeState(), visits: [visit('visit-refused')] }, ['visit-refused']);
    expect(marked.visits[0]?.accessRefused).toBe(true);
    expect(marked.visits[0]?.accessRefusedKey).toBeTruthy();
    expect(visitAccessRefused(marked.visits[0]!)).toBe(true);

    const pulled = convergeHousehold(marked, [], [], '2026-12-30T13:00:00.000Z');
    expect(pulled.visits.map((row) => row.id)).toEqual(['visit-refused']);
    expect(pulled.visits[0]?.accessRefused).toBe(true);
    expect(normalizeHomeState(marked).visits[0]?.accessRefused).toBe(true);
    expect(normalizeHomeState(marked).visits[0]?.accessRefusedKey).toBe(marked.visits[0]?.accessRefusedKey);
  });

  it('re-sends a refused visit after cancel, delete, provider change, or reverting the occurrence', () => {
    const series = visit('visit-series', {
      spId: 'sp-active',
      recurrence: 'weekly',
      occurrenceExceptions: [{ date: '2026-12-31', slotId: 'slot-1', spId: 'sp-gail' }],
    });
    const refused = markAccessRefused({ ...emptyHomeState(), visits: [series] }, ['visit-series']);
    expect(recordsFromState(refused, [], '2026-12-30T12:00:00.000Z').records.some((row) => row.id === 'visit-series')).toBe(false);

    const cancelled = {
      ...refused,
      visits: refused.visits.map((row) => ({ ...row, status: 'cancelled' as const, updatedAt: '2026-12-30T13:00:00.000Z' })),
    };
    expect(visitAccessRefused(cancelled.visits[0]!)).toBe(false);
    expect(recordsFromState(cancelled, [], '2026-12-30T13:00:00.000Z').records.some((row) => row.id === 'visit-series')).toBe(true);

    const providerChanged = {
      ...refused,
      visits: refused.visits.map((row) => ({
        ...row,
        occurrenceExceptions: [{ date: '2026-12-31', slotId: 'slot-1', spId: 'sp-active' }],
        updatedAt: '2026-12-30T13:00:00.000Z',
      })),
    };
    expect(recordsFromState(providerChanged, [], '2026-12-30T13:00:00.000Z').records.some((row) => row.id === 'visit-series')).toBe(true);

    const reverted = {
      ...refused,
      visits: refused.visits.map((row) => ({
        ...row,
        occurrenceExceptions: [],
        updatedAt: '2026-12-30T13:00:00.000Z',
      })),
    };
    expect(recordsFromState(reverted, [], '2026-12-30T13:00:00.000Z').records.some((row) => row.id === 'visit-series')).toBe(true);

    const deleted = { ...refused, visits: [] };
    const tombs = collectTombstones(refused, deleted, '2026-12-30T13:00:00.000Z');
    expect(tombs).toEqual([{ kind: 'visit', id: 'visit-series', updatedAt: '2026-12-30T13:00:00.000Z' }]);
    expect(recordsFromState(deleted, tombs, '2026-12-30T13:00:00.000Z').records.some((row) => row.id === 'visit-series' && row.deleted_at)).toBe(true);

    const accepted = settleAccessPush(cancelled, ['visit-series'], []);
    expect(accepted.visits[0]?.accessRefused).toBeUndefined();
    expect(accepted.visits[0]?.status).toBe('cancelled');
  });

  it('keeps the calendar access notice outside the Provider select', () => {
    const selects = [...calendar.matchAll(/<select[\s\S]*?<\/select>/g)].map((match) => match[0]);
    expect(selects.some((block) => block.includes('AccessLookupNotice'))).toBe(false);
    expect(calendar).toContain('<AccessLookupNotice');
  });
});
