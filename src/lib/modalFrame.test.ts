import { describe, expect, it } from 'vitest';
import { modalFrame } from './modalFrame';

describe('modal frame', () => {
  it('fits a phone sheet to the visible screen, including when the browser chrome shifts it', () => {
    expect(modalFrame({ width: 390, visualHeight: 844, visualOffsetTop: 0 })).toEqual({ layout: 'sheet', top: 0, height: 844 });
    expect(modalFrame({ width: 390, visualHeight: 520, visualOffsetTop: 140 })).toEqual({ layout: 'sheet', top: 140, height: 520 });
    expect(modalFrame({ width: 390, visualHeight: 844, visualOffsetTop: 0, navInset: 68 })).toEqual({ layout: 'sheet', top: 0, height: 776 });
  });

  it('centers a dialog on a desktop window', () => {
    expect(modalFrame({ width: 1100, visualHeight: 800, visualOffsetTop: 0 }).layout).toBe('dialog');
  });
});
