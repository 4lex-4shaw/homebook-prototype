import { HOME_SCREEN_APP_URL } from './inviteHomeScreen';
import { needsSafariHomeScreenHandoff } from './install';

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Safari-to-PWA handoff exists because iOS browser storage is isolated from the Home Screen app. Native app should use one install with shared secure storage.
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

function inviteTokenFromHref(href: string): { kind: 'invite' | 'provider-invite'; token: string } | null {
  try {
    const url = new URL(href, HOME_SCREEN_APP_URL);
    const hashPath = (url.hash.replace(/^#/, '').split('?')[0] ?? '').trim();
    const hashMatch = hashPath.match(/^\/(invite|i|provider-invite)\/([^/]+)$/);
    if (hashMatch?.[2]) {
      return {
        kind: hashMatch[1] === 'provider-invite' ? 'provider-invite' : 'invite',
        token: decodeURIComponent(hashMatch[2]),
      };
    }
    const pathMatch = url.pathname.match(/\/(invite|i|provider-invite)\/([^/]+)\/?$/);
    if (pathMatch?.[2]) {
      return {
        kind: pathMatch[1] === 'provider-invite' ? 'provider-invite' : 'invite',
        token: decodeURIComponent(pathMatch[2]),
      };
    }
  } catch {
    return null;
  }
  return null;
}

/** Current invite URL, including the unused token, for pasting into Safari before join. */
export function inviteLinkForSafari(
  href = typeof window === 'undefined' ? '' : window.location.href,
): string {
  const trimmed = href.trim();
  if (!trimmed) return trimmed;
  const found = inviteTokenFromHref(trimmed);
  if (!found?.token) return trimmed;
  try {
    const url = new URL(trimmed, HOME_SCREEN_APP_URL);
    url.search = '';
    url.pathname = url.pathname.replace(/\/(invite|i|provider-invite)\/[^/]+\/?$/, '/');
    if (!url.pathname.endsWith('/')) url.pathname = `${url.pathname}/`;
    url.hash = `#/${found.kind}/${found.token}`;
    return url.toString();
  } catch {
    return trimmed;
  }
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
