import { HOME_SCREEN_APP_URL } from './inviteHomeScreen';
import { needsSafariHomeScreenHandoff } from './install';

export const COPY_INVITE_FOR_SAFARI_LABEL = 'Copy invite link for Safari';
export const COPY_HOMEBOOK_LINK_LABEL = 'Copy Homebook link';

export const PRE_ACCEPT_SAFARI_NOTE =
  'On iPhone, open Homebook in Safari to add it to the Home Screen. Copy this invite link, switch to Safari, paste it, and finish joining there.';

export const POST_ACCEPT_SAFARI_STEPS = [
  'Tap Copy Homebook link below.',
  'Open Safari and paste the link into the address bar.',
  'Sign in with the phone number or email you just registered.',
  'Tap the Share button at the bottom of Safari, then Add to Home Screen, then Add.',
];

/** Current invite URL, including the unused token, for pasting into Safari before join. */
export function inviteLinkForSafari(
  href = typeof window === 'undefined' ? '' : window.location.href,
): string {
  return href.trim();
}

/**
 * Clean app URL with invite query and hash stripped.
 * After signup the invite token is consumed, so Safari must open this URL instead of the used invite link.
 */
export function cleanHomebookAppUrl(
  href = typeof window === 'undefined' ? HOME_SCREEN_APP_URL : window.location.href,
): string {
  try {
    const url = new URL(href, HOME_SCREEN_APP_URL);
    url.search = '';
    url.hash = '';
    if (!url.pathname.endsWith('/')) url.pathname = `${url.pathname}/`;
    return url.toString();
  } catch {
    return HOME_SCREEN_APP_URL;
  }
}

export function safariHandoffUrl(phase: 'pre-accept' | 'post-accept', href?: string): string {
  return phase === 'pre-accept' ? inviteLinkForSafari(href) : cleanHomebookAppUrl(href);
}

export function shouldShowSafariHandoff(input?: Parameters<typeof needsSafariHomeScreenHandoff>[0]): boolean {
  return needsSafariHomeScreenHandoff(input);
}
