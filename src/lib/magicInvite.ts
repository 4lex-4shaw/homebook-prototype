import { inviteContactProblem, type InviteChannel } from './inviteContact';
import { helperInviteShareText } from './inviteSender';
import { isHelperLanguage, type HelperLanguage } from './languages';

export const MAGIC_INVITE_KEY = 'homebook.magicInvites.v1';
export const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export interface MagicInvite {
  token: string;
  homeName: string;
  address: string;
  helperName: string;
  role: string;
  language: HelperLanguage;
  contact: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt?: string;
  spId?: string;
  homeId?: string;
  inviteKind?: 'owner' | 'co_owner' | 'provider';
  inviteeEmail?: string;
  inviteePhone?: string;
  delivery?: 'email' | 'sms' | 'whatsapp' | 'qr' | 'link';
}

export function randomToken(bytes = 18): string {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return [...buffer].map((value) => value.toString(16).padStart(2, '0')).join('');
}

export const PUBLIC_INVITE_ORIGIN = 'https://4lex-4shaw.github.io/homebook-prototype/';

/** Public invite links must open on GitHub Pages or the installed app, never a Capacitor localhost shell. */
export function publicInviteOrigin(
  location: Pick<Location, 'origin' | 'pathname' | 'protocol' | 'hostname'> | null = typeof window === 'undefined' ? null : window.location,
): string {
  if (!location) return PUBLIC_INVITE_ORIGIN;
  const host = location.hostname.toLowerCase();
  const native = location.protocol === 'capacitor:' || location.protocol === 'ionic:' || host === 'localhost' || host === '127.0.0.1';
  const capacitor = typeof window !== 'undefined' && Boolean((window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
  if (native && capacitor) return PUBLIC_INVITE_ORIGIN;
  if (location.protocol === 'capacitor:' || location.protocol === 'ionic:') return PUBLIC_INVITE_ORIGIN;
  const path = location.pathname.endsWith('/') ? location.pathname : `${location.pathname}/`;
  return `${location.origin}${path === '//' ? '/' : path}`;
}

export function inviteUrl(token: string, origin = publicInviteOrigin()): string {
  const base = origin.endsWith('/') ? origin : `${origin}/`;
  return `${base}#/invite/${token}`;
}

export function inviteProblem(input: { name: string; role: string; language: string; contact: string; channel?: InviteChannel }): string | null {
  if (input.name.trim().length < 2) return 'Add their name.';
  if (!input.role.trim()) return 'Choose a role.';
  if (!isHelperLanguage(input.language)) return 'Choose a language.';
  const channel = input.channel ?? (input.contact.startsWith('qr-') ? 'qr' : input.contact.includes('@') ? 'email' : 'whatsapp');
  if (channel === 'qr') return null;
  return inviteContactProblem(channel, input.contact);
}

export function makeMagicInvite(input: {
  homeName: string;
  address: string;
  helperName: string;
  role: string;
  language: string;
  contact: string;
  now?: number;
  token?: string;
  createdAt?: string;
  expiresAt?: string;
  spId?: string;
  homeId?: string;
  inviteKind?: 'owner' | 'co_owner' | 'provider';
  inviteeEmail?: string;
  inviteePhone?: string;
  delivery?: MagicInvite['delivery'];
}): MagicInvite {
  const now = input.now ?? Date.now();
  const language = isHelperLanguage(input.language) ? input.language : 'en';
  const createdAt = input.createdAt && Number.isFinite(Date.parse(input.createdAt)) ? input.createdAt : new Date(now).toISOString();
  const expiresAt = input.expiresAt && Number.isFinite(Date.parse(input.expiresAt)) ? input.expiresAt : new Date(now + INVITE_TTL_MS).toISOString();
  return {
    token: input.token ?? randomToken(),
    homeName: input.homeName.trim() || 'Home',
    address: input.address.trim(),
    helperName: input.helperName.trim(),
    role: input.role.trim(),
    language,
    contact: input.contact.trim(),
    createdAt,
    expiresAt,
    ...(input.spId ? { spId: input.spId } : {}),
    ...(input.homeId ? { homeId: input.homeId } : {}),
    ...(input.inviteKind ? { inviteKind: input.inviteKind } : {}),
    ...(input.inviteeEmail ? { inviteeEmail: input.inviteeEmail } : {}),
    ...(input.inviteePhone ? { inviteePhone: input.inviteePhone } : {}),
    ...(input.delivery ? { delivery: input.delivery } : {}),
  };
}

export function inviteKindOf(invite: Pick<MagicInvite, 'role' | 'inviteKind' | 'homeId'> | null | undefined): 'owner' | 'co_owner' | 'provider' {
  if (!invite) return 'provider';
  if (invite.inviteKind === 'owner' || invite.role === 'owner') return 'owner';
  if (invite.inviteKind === 'co_owner' || invite.role === 'co_owner') return 'co_owner';
  return 'provider';
}

export function inviteIsOpen(invite: MagicInvite, now = Date.now()): boolean {
  return Date.parse(invite.expiresAt) > now;
}

/** A live invite can still be accepted. Accepted tokens stay readable but must not reopen the join form. */
export function inviteCanBeAccepted(invite: MagicInvite, now = Date.now()): boolean {
  return inviteIsOpen(invite, now) && !invite.acceptedAt;
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Demo/local magic invites are stored in localStorage. Native app should keep invite state on the server.
export function readMagicInvites(storage: Pick<Storage, 'getItem'> = localStorage): MagicInvite[] {
  try {
    const parsed = JSON.parse(storage.getItem(MAGIC_INVITE_KEY) ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((row): row is MagicInvite => Boolean(row && typeof row === 'object' && typeof (row as MagicInvite).token === 'string')) : [];
  } catch {
    return [];
  }
}

export function writeMagicInvites(rows: MagicInvite[], storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(MAGIC_INVITE_KEY, JSON.stringify(rows));
}

export function saveMagicInvite(invite: MagicInvite, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): MagicInvite {
  const rows = readMagicInvites(storage).filter((row) => row.token !== invite.token);
  writeMagicInvites([invite, ...rows], storage);
  return invite;
}

/** Drop helper invites for one provider on this device so a removal cannot look like a still-accepted join. */
export function forgetHelperInvitesForProvider(
  provider: { id: string; email?: string; phone?: string },
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
): void {
  const email = (provider.email ?? '').trim().toLowerCase();
  const phone = (provider.phone ?? '').replace(/\D/g, '');
  const next = readMagicInvites(storage).filter((invite) => {
    if (invite.role === 'co_owner') return true;
    if (invite.spId && invite.spId === provider.id) return false;
    const contact = invite.contact.trim().toLowerCase();
    if (email && contact === email) return false;
    const contactPhone = invite.contact.replace(/\D/g, '');
    if (phone && contactPhone && (contactPhone === phone || contactPhone.endsWith(phone) || phone.endsWith(contactPhone))) return false;
    return true;
  });
  writeMagicInvites(next, storage);
}

export function findMagicInvite(token: string, storage: Pick<Storage, 'getItem'> = localStorage): MagicInvite | null {
  return readMagicInvites(storage).find((row) => row.token === token) ?? demoInvite(token);
}

export function demoInvite(token: string): MagicInvite | null {
  if (token === 'demo-helper-maria') {
    return {
      token,
      homeName: 'Chelsea apartment',
      address: '412 West 22nd Street, Apt 4B',
      helperName: 'Maria Alvarez',
      role: 'Cleaner',
      language: 'es',
      contact: 'maria@cleanpro.co',
      createdAt: '2026-12-21T00:00:00.000Z',
      expiresAt: '2027-12-21T00:00:00.000Z',
    };
  }
  if (token === 'demo-helper-sms') {
    return {
      token,
      homeName: 'Chelsea apartment',
      address: '412 West 22nd Street, Apt 4B',
      helperName: 'Jordan Hale',
      role: 'Dog walker',
      language: 'en',
      contact: '+15550109999',
      createdAt: '2026-12-21T00:00:00.000Z',
      expiresAt: '2027-12-21T00:00:00.000Z',
    };
  }
  if (token === 'demo-co-owner') {
    return {
      token,
      homeName: 'Chelsea apartment',
      address: '412 West 22nd Street, Apt 4B',
      helperName: 'Jamie Chen',
      role: 'co_owner',
      language: 'en',
      contact: 'jamie@example.com',
      createdAt: '2026-12-21T00:00:00.000Z',
      expiresAt: '2027-12-21T00:00:00.000Z',
    };
  }
  if (token === 'demo-helper-expired') {
    return {
      token,
      homeName: 'Chelsea apartment',
      address: '412 West 22nd Street, Apt 4B',
      helperName: 'Maria Alvarez',
      role: 'Cleaner',
      language: 'es',
      contact: 'maria@example.com',
      createdAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2026-01-02T00:00:00.000Z',
    };
  }
  return null;
}

export function inviteShareText(sender = 'I'): string {
  return helperInviteShareText(sender);
}
