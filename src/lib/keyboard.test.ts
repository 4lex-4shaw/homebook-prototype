import { describe, expect, it } from 'vitest';
import { fieldShouldMove, shouldScrollField } from './keyboard';

describe('keyboard placement', () => {
  const band = { limitTop: 12, limitBottom: 400 };

  it('leaves a field that already fits above the keyboard', () => {
    expect(shouldScrollField({ top: 40, bottom: 90 }, band.limitTop, band.limitBottom)).toBe(false);
  });

  it('moves a short field that is hidden behind the keyboard', () => {
    expect(shouldScrollField({ top: 420, bottom: 470 }, band.limitTop, band.limitBottom)).toBe(true);
  });

  it('does not keep scrolling a note that is taller than the visible band', () => {
    expect(shouldScrollField({ top: 20, bottom: 520 }, band.limitTop, band.limitBottom)).toBe(false);
  });

  it('does not scroll feedback fields, which sit in the sheet', () => {
    expect(fieldShouldMove({
      inFeedback: true,
      rect: { top: 420, bottom: 470 },
      limitTop: band.limitTop,
      limitBottom: band.limitBottom,
    })).toBe(false);
  });
});
