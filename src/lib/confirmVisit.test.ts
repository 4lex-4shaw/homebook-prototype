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
    expect(body).toContain('tap the link below to confirm');
    expect(body.toLowerCase()).not.toContain('reply yes');
    expect(body.match(/https?:\/\/\S+/g)).toEqual([link]);
    expect(body).not.toContain('Dec 17');
    expect(body).not.toContain('9:00');
    expect(body).not.toContain('12 Oak');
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
});
