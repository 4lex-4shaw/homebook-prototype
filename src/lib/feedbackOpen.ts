export const OPEN_APP_FEEDBACK = 'homebook-open-feedback';

/** Shown after a successful Feedback submission. */
export const FEEDBACK_SUBMITTED_NOTICE =
  "Thanks! Your feedback has been submitted to Homebook's review queue.";

/** Open the app feedback composer from Settings, the header, or any other entry point. */
export function openAppFeedback() {
  window.location.hash = '#/feedback';
}
