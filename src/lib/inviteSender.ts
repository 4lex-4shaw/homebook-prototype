import { alex } from '../data/load';
import { supabase } from './supabaseClient';

export const INVITE_SENDER_FALLBACK = 'I';

export interface InviteSenderUser {
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
}

export function explicitDisplayName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.includes('@')) return null;
  return name;
}

export function nameFromUserMetadata(metadata: Record<string, unknown> | null | undefined): string | null {
  if (!metadata) return null;
  return explicitDisplayName(metadata.full_name)
    ?? explicitDisplayName(metadata.name)
    ?? explicitDisplayName(metadata.display_name);
}

function titleCaseToken(token: string): string {
  return token.charAt(0).toUpperCase() + token.slice(1).toLowerCase();
}

function looksLikeNameToken(token: string): boolean {
  return /^[A-Za-z]+$/.test(token);
}

/** Title-case a human-looking email local-part such as alex.forshaw → Alex Forshaw. */
export function nameFromEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0) return null;
  let local = trimmed.slice(0, at);
  const plus = local.indexOf('+');
  if (plus >= 0) local = local.slice(0, plus);
  const tokens = local.split(/[._-]+/).filter(Boolean);
  if (tokens.length === 0 || !tokens.every(looksLikeNameToken)) return null;
  if (!tokens.some((token) => token.length >= 2)) return null;
  return tokens.map(titleCaseToken).join(' ');
}

export function inviteSenderName(input: {
  demo?: boolean;
  demoOwnerName?: string | null;
  profileName?: string | null;
  user?: InviteSenderUser | null;
} = {}): string {
  if (input.demo) {
    return explicitDisplayName(input.demoOwnerName) ?? INVITE_SENDER_FALLBACK;
  }
  return nameFromUserMetadata(input.user?.user_metadata)
    ?? explicitDisplayName(input.profileName)
    ?? nameFromEmail(input.user?.email)
    ?? INVITE_SENDER_FALLBACK;
}

export function coOwnerInviteShareText(sender: string): string {
  const who = sender.trim() || INVITE_SENDER_FALLBACK;
  return `${who} invited you to share Homebook as a co-owner. A co-owner can manage the home and can delete or transfer it.`;
}

export function helperInviteShareText(sender: string): string {
  const who = sender.trim() || INVITE_SENDER_FALLBACK;
  return `${who} invited you to Homebook. Open this link to see the home packet. No password needed.`;
}

export async function resolveInviteSender(input: { demo: boolean; profileName?: string | null }): Promise<string> {
  if (input.demo) {
    return inviteSenderName({ demo: true, demoOwnerName: alex.name });
  }
  try {
    const { data } = await supabase.auth.getSession();
    return inviteSenderName({
      user: data.session?.user ?? null,
      profileName: input.profileName,
    });
  } catch {
    return inviteSenderName({ profileName: input.profileName });
  }
}
