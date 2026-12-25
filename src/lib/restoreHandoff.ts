import { supabase } from './supabaseClient';
import {
  clearHeldAuthCode,
  decodeRestoreTicket,
  encodeRestoreTicket,
  readHeldAuthCode,
} from './restoreHold';
import { HOME_SCREEN_INVITE_LINK_PASTE_COPY } from './restoreHoldCopy';

export {
  APP_CLAIM_COPY,
  BROWSER_HANDOFF_COPY,
  HOME_SCREEN_INVITE_LINK_PASTE_COPY,
} from './restoreHoldCopy';

export {
  clearHeldAuthCode,
  decodeRestoreTicket,
  encodeRestoreTicket,
  nativeRestoreUrl,
  readHeldAuthCode,
  ticketFromNativeUrl,
} from './restoreHold';

export async function buildRestoreTicket(next: string | null): Promise<string | null> {
  const held = readHeldAuthCode();
  if (held) return encodeRestoreTicket({ kind: 'pkce', code: held.code, next: held.next ?? next });
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session?.access_token || !session.refresh_token) return null;
  return encodeRestoreTicket({
    kind: 'session',
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    next,
  });
}

export function looksLikeInviteLink(raw: string): boolean {
  const text = raw.trim().toLowerCase();
  if (!text) return false;
  return text.includes('#/invite/')
    || text.includes('/invite/')
    || text.includes('/i/')
    || text.includes('http');
}

export async function claimRestoreTicket(raw: string): Promise<{ next: string | null }> {
  const ticket = decodeRestoreTicket(raw);
  if (!ticket) {
    if (looksLikeInviteLink(raw)) throw new Error(HOME_SCREEN_INVITE_LINK_PASTE_COPY);
    throw new Error('That restore ticket did not work. Copy it again from the browser page.');
  }
  if (ticket.kind === 'pkce') {
    const exchanged = await supabase.auth.exchangeCodeForSession(ticket.code);
    if (exchanged.error || !exchanged.data.session) {
      throw new Error('That restore ticket could not finish in this app. Request a new email from the app and open the new link.');
    }
    clearHeldAuthCode();
    return { next: ticket.next };
  }
  const session = await supabase.auth.setSession({
    access_token: ticket.access_token,
    refresh_token: ticket.refresh_token,
  });
  if (session.error || !session.data.session) {
    throw new Error('That restore ticket could not finish in this app. Request a new email from the app and open the new link.');
  }
  return { next: ticket.next };
}
