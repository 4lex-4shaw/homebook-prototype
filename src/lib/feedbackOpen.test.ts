import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FEEDBACK_SUBMITTED_NOTICE, OPEN_APP_FEEDBACK } from './feedbackOpen';

describe('app feedback entry points', () => {
  it('keeps a stable open event for Settings and the header', () => {
    expect(OPEN_APP_FEEDBACK).toBe('homebook-open-feedback');
  });

  it('mounts the composer on onboarding and inside the signed-in shell', () => {
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
    const shell = readFileSync(new URL('../components/Shell.tsx', import.meta.url), 'utf8');
    expect(app).toContain('<AppFeedback dock="page" />');
    expect(app).toContain('<FeedbackThanks />');
    expect(shell).toContain('<AppFeedback />');
    expect(shell).toContain('<FeedbackThanks />');
    expect(shell).toContain('openAppFeedback');
  });

  it('keeps a Settings Feedback button that opens the same composer', () => {
    const settings = readFileSync(new URL('../pages/settings.tsx', import.meta.url), 'utf8');
    expect(settings).toContain('openAppFeedback');
    expect(settings).toContain('Feedback');
    expect(settings).not.toContain('submitToSupabase');
  });

  it('thanks the user after a successful Feedback submission', () => {
    expect(FEEDBACK_SUBMITTED_NOTICE).toBe(
      "Thanks! Your feedback has been submitted to Homebook's review queue.",
    );
    const page = readFileSync(new URL('../pages/day1.tsx', import.meta.url), 'utf8');
    const composer = readFileSync(new URL('../components/AppFeedback.tsx', import.meta.url), 'utf8');
    expect(page).toContain('FEEDBACK_SUBMITTED_NOTICE');
    expect(composer).toContain('FEEDBACK_SUBMITTED_NOTICE');
    expect(page).not.toContain('Sent to the review queue.');
    expect(composer).not.toContain('Sent to the review queue.');
    expect(page).toContain("'Queued, will send'");
    expect(composer).toContain('Queued, will send');
  });
});
