import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mergeRemoteMessages } from './homeMessages';
import { homeTimeZone, stampSchedule, zoneOffsetMinutes } from './recurrence';
import { liveVisitLabel } from './visitLive';
import type { Message, Visit } from './types';

const failed: Message = {
  id: 'er-visit-failed',
  threadId: 'thread-sp-clean',
  from: 'customer',
  body: 'Riley, Owner has requested a one-time appointment. Please reply YES to confirm, or NO to reject.',
  createdAt: '2026-12-31T16:00:00.000Z',
  pending: false,
  sendError: 'Could not send that request. Try again.',
  proposal: {
    kind: 'event_request',
    status: 'pending',
    visitId: 'visit-failed',
    slots: [{ start: '2026-12-31T16:00:00.000Z', end: '2026-12-31T17:00:00.000Z' }],
  },
};

describe('failed request delivery', () => {
  it('keeps a failed er- message marked unsent and does not treat it as delivered', () => {
    const merged = mergeRemoteMessages([failed], []);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.id).toBe('er-visit-failed');
    expect(merged[0]?.pending).toBe(false);
    expect(merged[0]?.sendError).toMatch(/Try again/);
  });

  it('does not deliver er- messages through the pending chat path', () => {
    const sync = readFileSync(new URL('./homeSync.tsx', import.meta.url), 'utf8');
    const messages = readFileSync(new URL('./homeMessages.ts', import.meta.url), 'utf8');
    expect(sync).toContain("message.id.startsWith('er-')");
    expect(messages).toContain("!message.id.startsWith('er-')");
    const sql = readFileSync(new URL('../../supabase/migrations/20261230181000_event_request_every_booking.sql', import.meta.url), 'utf8');
    expect(sql).toContain("p_id like 'er-%' or p_id like 'ed-%' or p_id like 'ep-%'");
  });
});

describe('home zone and visit labels', () => {
  it('prefers the pulled home time zone over the address guess', () => {
    expect(homeTimeZone('12 Oak Street, Denver, CO', 'America/New_York')).toBe('America/New_York');
    const stamp = stampSchedule('2026-12-31', new Date('2026-12-31T17:00:00.000Z'), 'America/New_York');
    expect(stamp.timezone).toBe('America/New_York');
    expect(stamp.tzOffsetMinutes).toBe(zoneOffsetMinutes('America/New_York', new Date('2026-12-31T17:00:00.000Z')));
    expect(stamp.tzOffsetMinutes).toBe(300);
  });

  it('labels a cancelled visit Cancelled before Rejected', () => {
    const visit = {
      id: 'visit-cancelled',
      spId: 'sp-clean',
      clientId: 'self',
      start: '2026-12-31T16:00:00.000Z',
      end: '2026-12-31T17:00:00.000Z',
      status: 'cancelled',
      paymentStatus: 'unpaid',
      amount: 0,
      eventStatus: 'rejected',
      confirmStatus: 'no',
    } as Visit;
    expect(liveVisitLabel(visit)).toBe('Cancelled');
  });
});
