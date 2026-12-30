import { describe, expect, it } from 'vitest';
import {
  eventDecisionSentence,
  eventRequestSentence,
  eventRequestSms,
  formatOneTimeWhen,
  formatRecurringWhen,
  parseEventReply,
} from './eventRequestCopy';

describe('event request wording', () => {
  it('writes the one-time request and phone draft', () => {
    const visit = {
      start: new Date(2027, 0, 4, 13, 0).toISOString(),
      end: new Date(2027, 0, 4, 15, 0).toISOString(),
      recurrence: 'none' as const,
      kind: 'booking' as const,
    };
    expect(formatOneTimeWhen(visit.start, visit.end)).toBe('Mon, Jan 4, 1 to 3 PM');
    const sentence = eventRequestSentence({ providerName: 'Lena QA', ownerName: 'Alex', visit });
    expect(sentence).toBe('Lena, Alex has requested a one-time appointment for Mon, Jan 4, 1 to 3 PM. Please reply YES to confirm, or NO to reject.');
    expect(eventRequestSms(sentence, 'https://example.test/#/yes/abc')).toBe(`${sentence}\nhttps://example.test/#/yes/abc`);
    expect(eventDecisionSentence({ providerName: 'Lena QA', visit, status: 'confirmed' })).toBe(
      'Lena confirmed the one-time appointment for Mon, Jan 4, 1 to 3 PM.',
    );
  });

  it('covers every slot of a multi-slot series', () => {
    const visit = {
      start: new Date(2027, 0, 4, 13, 0).toISOString(),
      end: new Date(2027, 0, 4, 15, 0).toISOString(),
      recurrence: 'weekly' as const,
      scheduleDate: '2027-01-04',
      recurrenceSlots: [
        { id: 'slot-1', weekday: 1, startTime: '13:00', endTime: '15:00' },
        { id: 'slot-2', weekday: 3, startTime: '14:00', endTime: '16:00' },
      ],
      kind: 'recurring' as const,
    };
    expect(formatRecurringWhen(visit)).toBe('Mondays 1 to 3 PM and Wednesdays 2 to 4 PM starting Jan 4');
    expect(eventRequestSentence({ providerName: 'Lena', ownerName: 'Sam', visit })).toContain('recurring appointment');
    expect(formatRecurringWhen({ ...visit, recurrence: 'biweekly' })).toBe('every other Monday 1 to 3 PM and every other Wednesday 2 to 4 PM starting Jan 4');
    expect(formatRecurringWhen({
      ...visit,
      recurrence: 'monthly',
      recurrenceSlots: [{ id: 'slot-1', weekday: 1, startTime: '13:00', endTime: '15:00' }],
    })).toBe('monthly on the 4th, 1 to 3 PM starting Jan 4');
  });

  it('accepts YES and NO replies and ignores ordinary chat', () => {
    expect(parseEventReply(' YES ')).toBe('confirm');
    expect(parseEventReply('y')).toBe('confirm');
    expect(parseEventReply('yes!')).toBe('confirm');
    expect(parseEventReply('No.')).toBe('reject');
    expect(parseEventReply('n')).toBe('reject');
    expect(parseEventReply('yes please')).toBeNull();
  });

  it('labels a date after the DST change in the saved IANA zone', () => {
    expect(formatOneTimeWhen('2027-03-16T17:00:00.000Z', '2027-03-16T18:00:00.000Z', 'America/New_York')).toBe('Tue, Mar 16, 1 to 2 PM');
  });
});
