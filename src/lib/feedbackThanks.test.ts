import { describe, expect, it } from 'vitest';
import { thanksFor } from './feedbackThanks';

describe('thanksFor', () => {
  it('thanks only for notes this device sent that have shipped', () => {
    const due = thanksFor(
      ['mine-shipped', 'mine-open'],
      [
        { id: 'mine-shipped', pr: 'https://example.test/pull/1' },
        { id: 'someone-else', pr: 'https://example.test/pull/2' },
      ],
      [],
    );
    expect(due.map((item) => item.id)).toEqual(['mine-shipped']);
  });

  it('shows a thank-you once', () => {
    expect(thanksFor(['mine-shipped'], [{ id: 'mine-shipped' }], ['mine-shipped'])).toEqual([]);
  });
});
