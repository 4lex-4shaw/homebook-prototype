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
    expect(ask.summary).toBe(
      'Hi Jordan Hale, please confirm a Cleaner appointment for Thu, Dec 17, 9:00–10:00 AM at 12 Oak. Reply YES to confirm.',
    );
    expect(ask.href).toContain(encodeURIComponent(yesLink(ask.token, 'https://4lex-4shaw.github.io/homebook-prototype/')));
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
