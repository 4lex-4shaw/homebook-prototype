import { describe, expect, it } from 'vitest';
import { feedbackKind, readMuted, shouldPlayFeedback, vibrationPattern } from './feedback';
import { shareInFlight } from './feedbackRemote';

describe('feedback map', () => {
  it('treats navigation as a light selection and a filled button as success', () => {
    expect(feedbackKind('bn-link active', null)).toBe('selection');
    expect(feedbackKind('btn', null)).toBe('success');
    expect(feedbackKind('btn btn-danger', null)).toBe('warning');
    expect(feedbackKind('btn', 'error')).toBe('error');
  });

  it('uses a pattern long enough for Android and a double tap for errors', () => {
    expect(vibrationPattern('selection')).toBe(15);
    expect(vibrationPattern('error')).toEqual([15, 40, 15]);
  });

  it('stays silent when muted or when motion is reduced', () => {
    expect(shouldPlayFeedback({ muted: true, reducedMotion: false })).toBe(false);
    expect(shouldPlayFeedback({ muted: false, reducedMotion: true })).toBe(false);
    expect(shouldPlayFeedback({ muted: false, reducedMotion: false })).toBe(true);
  });

  it('reads the mute flag', () => {
    expect(readMuted({ getItem: () => 'off' })).toBe(true);
    expect(readMuted({ getItem: () => 'on' })).toBe(false);
    expect(readMuted(null)).toBe(false);
  });
});

describe('reviewer lookup', () => {
  it('runs one request when the shell and the feedback button ask together', async () => {
    let calls = 0;
    const lookup = shareInFlight(async () => {
      calls += 1;
      await Promise.resolve();
      return 'reviewer';
    });
    const [first, second] = await Promise.all([lookup(), lookup()]);
    expect(calls).toBe(1);
    expect(first).toBe('reviewer');
    expect(second).toBe(first);
    await lookup();
    expect(calls).toBe(2);
  });
});
