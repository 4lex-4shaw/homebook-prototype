export type FeedbackKind = 'selection' | 'success' | 'warning' | 'error' | 'record';

export const FEEDBACK_KEY = 'homebook.feedback';

export function feedbackKind(className: string, explicit: string | null): FeedbackKind {
  if (explicit === 'success' || explicit === 'warning' || explicit === 'error' || explicit === 'record' || explicit === 'selection') {
    return explicit;
  }
  if (/(^|\s)btn-danger(\s|$)/.test(className)) return 'warning';
  if (/(^|\s)bn-link(\s|$)/.test(className) || /(^|\s)side-link(\s|$)/.test(className) || /(^|\s)chip-button(\s|$)/.test(className)) {
    return 'selection';
  }
  if (/(^|\s)btn(\s|$)/.test(className) && !/(^|\s)btn-ghost(\s|$)/.test(className)) return 'success';
  return 'selection';
}

/** Milliseconds. Error is a double tap. Anything unsupported should ignore the pattern. */
export function vibrationPattern(kind: FeedbackKind): number | number[] {
  if (kind === 'success') return 20;
  if (kind === 'warning') return 40;
  if (kind === 'error') return [15, 40, 15];
  if (kind === 'record') return 25;
  return 15;
}

export function shouldPlayFeedback(input: { muted: boolean; reducedMotion: boolean }): boolean {
  return !input.muted && !input.reducedMotion;
}

export function readMuted(storage: { getItem: (key: string) => string | null } | null): boolean {
  return storage?.getItem(FEEDBACK_KEY) === 'off';
}
