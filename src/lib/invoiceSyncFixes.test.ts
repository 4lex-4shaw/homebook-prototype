import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { homeSignature, mergeHousehold } from './household';
import { preferInvoice } from './v3State';
import { visitSectionLabel } from './visitLive';
import type { HomeInvoice } from './v3State';
import type { Visit } from './types';

const draft: HomeInvoice = {
  id: 'inv-visit-1',
  spId: 'sp-1',
  status: 'draft',
  lines: [{ id: 'ln-1', kind: 'session', label: 'Visit', amount: 11.25, visitId: 'visit-1' }],
  createdAt: '2026-12-23T21:00:00.000Z',
  updatedAt: '2026-12-23T21:00:00.000Z',
};

const sent: HomeInvoice = {
  ...draft,
  status: 'sent',
  updatedAt: '2026-12-23T21:05:00.000Z',
};

describe('invoice send sync', () => {
  it('changes the home signature when only an invoice status changes', () => {
    const before = { ...emptyHomeState(), invoices: [draft] };
    const after = { ...emptyHomeState(), invoices: [sent] };
    expect(homeSignature(before)).not.toBe(homeSignature(after));
  });

  it('keeps a sent invoice when a later draft copy arrives', () => {
    expect(preferInvoice(sent, { ...draft, updatedAt: '2026-12-23T21:06:00.000Z' }).status).toBe('sent');
    const local = { ...emptyHomeState(), invoices: [sent] };
    const merged = mergeHousehold(local, [
      {
        kind: 'note',
        id: draft.id,
        payload: { ...draft, recordType: 'invoice', updatedAt: '2026-12-23T21:06:00.000Z', status: 'draft' },
        updated_at: '2026-12-23T21:06:00.000Z',
        deleted_at: null,
      },
    ]);
    expect(merged.invoices?.[0]?.status).toBe('sent');
  });

  it('takes a sent invoice over a local draft', () => {
    const local = { ...emptyHomeState(), invoices: [draft] };
    const merged = mergeHousehold(local, [
      {
        kind: 'note',
        id: sent.id,
        payload: { ...sent, recordType: 'invoice' },
        updated_at: sent.updatedAt!,
        deleted_at: null,
      },
    ]);
    expect(merged.invoices?.[0]?.status).toBe('sent');
  });
});

describe('visit section label', () => {
  const base: Visit = {
    id: 'visit-1',
    spId: 'sp-1',
    clientId: 'home',
    start: '2026-12-24T14:00:00.000Z',
    end: '2026-12-24T17:00:00.000Z',
    status: 'scheduled',
    paymentStatus: 'unpaid',
    amount: 45,
  };

  it('uses the visit state instead of a Live visit heading after checkout', () => {
    expect(visitSectionLabel(base)).toBe('Scheduled');
    expect(visitSectionLabel({ ...base, checkedInAt: '2026-12-23T21:04:00.000Z' })).toBe('Live visit');
    expect(visitSectionLabel({ ...base, checkedInAt: '2026-12-23T21:04:00.000Z', checkedOutAt: '2026-12-23T21:05:00.000Z', status: 'completed' })).toBe('Checked out');
  });
});
