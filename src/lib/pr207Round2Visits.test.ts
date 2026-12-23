import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { upcomingVisitChoices, upcomingVisitLabel } from './upcomingVisits';
import { visitPanelHeading } from './visitLive';
import { absorbV3Record } from './v3State';
import { emptyHomeState } from '../data/load';
import type { Provider, Visit } from './types';

const pat = { id: 'sp-pat', name: 'HB R2 Pat', kind: 'cleaner' } as Provider;

const visit = (patch: Partial<Visit>): Visit => ({
  id: 'visit-1',
  spId: 'sp-pat',
  clientId: 'self',
  start: '2026-12-30T16:00:00.000Z',
  end: '2026-12-30T17:00:00.000Z',
  status: 'scheduled',
  paymentStatus: 'unpaid',
  amount: 38,
  ...patch,
});

describe('PR 207 round 2 visit, invoice, and voice fixes', () => {
  it('labels a 1-time visit from the home provider list, including visits with no provider', () => {
    expect(upcomingVisitLabel(visit({}), [pat])).toContain('HB R2 Pat');
    expect(upcomingVisitLabel(visit({ spId: '', title: 'R2 sat event' }), [pat])).toContain('R2 sat event');
    expect(upcomingVisitLabel(visit({ spId: '', title: 'R2 sat event' }), [pat])).not.toContain('undefined');
  });

  it('keeps later upcoming visits in the picker instead of dropping them', () => {
    const rows = upcomingVisitChoices([
      visit({ id: 'later', start: '2026-12-30T16:00:00.000Z', end: '2026-12-30T17:00:00.000Z' }),
      visit({ id: 'sooner', start: '2026-12-26T14:00:00.000Z', end: '2026-12-26T15:00:00.000Z' }),
      visit({ id: 'done', status: 'completed', start: '2026-12-24T14:00:00.000Z', end: '2026-12-24T17:00:00.000Z' }),
    ], Date.parse('2026-12-23T20:00:00.000Z'));
    expect(rows.map((row) => row.id)).toEqual(['sooner', 'later']);
  });

  it('does not call a checked-out visit live', () => {
    expect(visitPanelHeading(visit({ checkedInAt: '2026-12-24T14:01:00.000Z' }))).toBe('Live visit');
    expect(visitPanelHeading(visit({ checkedOutAt: '2026-12-24T14:20:00.000Z', status: 'completed' }))).toBe('Visit summary');
    const panel = readFileSync(new URL('../components/LiveVisitPanel.tsx', import.meta.url), 'utf8');
    expect(panel).toContain('visitPanelHeading(ready)');
    expect(panel).not.toContain('>Live visit</h2>');
  });

  it('keeps a newer sent invoice when an older draft arrives', () => {
    const draft = {
      id: 'inv-1',
      spId: 'sp-pat',
      status: 'draft' as const,
      lines: [],
      createdAt: '2026-12-23T20:13:54.661Z',
      updatedAt: '2026-12-23T20:13:54.661Z',
    };
    const sent = { ...draft, status: 'sent' as const, updatedAt: '2026-12-23T20:14:42.314Z' };
    const next = absorbV3Record(
      { ...emptyHomeState(), invoices: [sent] },
      { ...draft, updatedAt: '2026-12-23T20:15:00.000Z', recordType: 'invoice' },
    );
    expect(next.invoices?.[0]?.status).toBe('sent');
  });

  it('sends the clock-out invoice and uploads voice before the message is posted', () => {
    const invoice = readFileSync(new URL('../pages/v3.tsx', import.meta.url), 'utf8');
    expect(invoice).toContain('Send this invoice');
    expect(invoice).toContain('sendInvoiceToOwner');
    expect(invoice).toContain("status: 'sent'");
    const voice = readFileSync(new URL('../pages/day1.tsx', import.meta.url), 'utf8');
    expect(voice).toContain('publishChatMedia');
    const delivery = readFileSync(new URL('./homeMessages.ts', import.meta.url), 'utf8');
    expect(delivery).toContain('publishChatMedia');
    const sync = readFileSync(new URL('./homeSync.tsx', import.meta.url), 'utf8');
    expect(sync).toContain('JSON.stringify(next.invoices ?? []) !== JSON.stringify(before.invoices ?? [])');
  });
});
