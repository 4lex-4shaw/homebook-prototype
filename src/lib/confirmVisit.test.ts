import { describe, expect, it } from 'vitest';
import { applyYes, askForYes, yesLink } from './confirmVisit';
import type { State } from './types';

const empty = { visits: [], appointments: [] } as unknown as State;

describe('provider YES', () => {
  it('keeps the visit unbooked until that token is answered YES', () => {
    const ask = askForYes({
      provider: {
        id: 'sp-1',
        name: 'Jordan Hale',
        kind: 'cleaner',
        service: 'Cleaner',
        bio: '',
        rate: 0,
        durationMin: 60,
        venmo: '',
        zelle: '',
        phone: '917-555-0100',
        active: true,
        bookable: true,
        color: '#1f4d3c',
        slotTemplates: [],
      },
      when: 'Thu, Dec 17, 9:00–10:00 AM',
      place: '12 Oak',
      pageUrl: 'https://4lex-4shaw.github.io/homebook-prototype/',
    });
    expect(ask.ok).toBe(true);
    if (!ask.ok) return;
    const link = yesLink(ask.token, 'https://4lex-4shaw.github.io/homebook-prototype/');
    const body = decodeURIComponent(ask.href.split(/[?&]body=/)[1] ?? '');
    expect(body).toContain('please confirm');
    expect(body.toLowerCase()).not.toContain('reply yes');
    expect(body.match(/https?:\/\/\S+/g)).toEqual([link]);
    expect(ask.href).toContain(encodeURIComponent(link));
    const waiting = {
      ...empty,
      visits: [
        {
          id: 'visit-1',
          spId: 'sp-1',
          clientId: 'home',
          start: '2026-12-17T14:00:00.000Z',
          end: '2026-12-17T15:00:00.000Z',
          status: 'awaiting' as const,
          paymentStatus: 'unpaid' as const,
          amount: 0,
          confirmToken: ask.token,
          confirmSummary: ask.summary,
        },
      ],
    };
    expect(applyYes(waiting, 'other-token').visits[0].status).toBe('awaiting');
    expect(applyYes(waiting, ask.token).visits[0].status).toBe('scheduled');
  });

  it('marks the chat request confirmed when the phone token is answered yes', () => {
    const waiting = {
      ...empty,
      visits: [
        {
          id: 'visit-1',
          spId: 'sp-1',
          clientId: 'home',
          start: '2026-12-17T14:00:00.000Z',
          end: '2026-12-17T15:00:00.000Z',
          status: 'awaiting' as const,
          paymentStatus: 'unpaid' as const,
          amount: 0,
          confirmToken: 'token-1',
          confirmSummary: 'Piano',
          eventStatus: 'pending' as const,
          confirmStatus: 'awaiting' as const,
        },
      ],
      messages: [
        {
          id: 'er-visit-1',
          threadId: 'thread-sp-1',
          from: 'customer' as const,
          body: 'Jordan, Alex has requested a one-time appointment for Thu, Dec 17, 9 to 10 AM. Please reply YES to confirm, or NO to reject.',
          createdAt: '2026-12-17T12:00:00.000Z',
          proposal: { kind: 'event_request' as const, status: 'pending' as const, visitId: 'visit-1', slots: [] },
        },
      ],
    };
    const next = applyYes(waiting, 'token-1', '2026-12-17T15:00:00.000Z');
    expect(next.visits[0]?.eventStatus).toBe('confirmed');
    expect(next.visits[0]?.confirmStatus).toBe('yes');
    expect(next.messages[0]?.proposal?.status).toBe('accepted');
  });
});
