export const OPEN_APP_FEEDBACK = 'homebook-open-feedback';

/** Open the app feedback composer from Settings, the header, or any other entry point. */
export function openAppFeedback() {
  window.location.hash = '#/feedback';
}
