import { describe, expect, it } from 'vitest';
import { keystrokeIsTap } from './tap';

describe('typing does not buzz', () => {
  it('treats letters, spaces, and enter inside a text field as typing', () => {
    expect(keystrokeIsTap({ key: 'a', repeat: false, targetIsText: true, focusIsText: true })).toBe(false);
    expect(keystrokeIsTap({ key: ' ', repeat: false, targetIsText: true, focusIsText: true })).toBe(false);
    expect(keystrokeIsTap({ key: 'Enter', repeat: false, targetIsText: true, focusIsText: true })).toBe(false);
    expect(keystrokeIsTap({ key: ' ', repeat: false, targetIsText: false, focusIsText: true })).toBe(false);
  });

  it('still taps once for space or enter on a button', () => {
    expect(keystrokeIsTap({ key: ' ', repeat: false, targetIsText: false, focusIsText: false })).toBe(true);
    expect(keystrokeIsTap({ key: 'Enter', repeat: false, targetIsText: false, focusIsText: false })).toBe(true);
    expect(keystrokeIsTap({ key: 'Enter', repeat: true, targetIsText: false, focusIsText: false })).toBe(false);
    expect(keystrokeIsTap({ key: 'a', repeat: false, targetIsText: false, focusIsText: false })).toBe(false);
  });
});
