import { describe, expect, it } from 'vitest';
import { visualViewportBox } from './visualViewport';

describe('visual viewport box', () => {
  it('reports the keyboard inset when the visible screen shrinks', () => {
    expect(visualViewportBox({ innerHeight: 844, visualHeight: 844, visualOffsetTop: 0 })).toEqual({
      top: 0,
      height: 844,
      keyboard: 0,
    });
    expect(visualViewportBox({ innerHeight: 844, visualHeight: 508, visualOffsetTop: 0 })).toEqual({
      top: 0,
      height: 508,
      keyboard: 336,
    });
    expect(visualViewportBox({ innerHeight: 844, visualHeight: 500, visualOffsetTop: 40 })).toEqual({
      top: 40,
      height: 500,
      keyboard: 304,
    });
  });
});
