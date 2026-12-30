import { type HelperInviteRow } from './coOwner';
import { inviteIsOpen, readMagicInvites, type MagicInvite } from './magicInvite';
import { phoneDigits } from './providers';
import { lookupMagicInvite, listLiveHelperInvites, magicInviteHasEnded } from './inviteRemote';
import { loadThreadGate } from './homeMessages';

export function inviteContactKey(contact: string): string {
  const trimmed = contact.trim().toLowerCase();
  if (trimmed.includes('@')) return trimmed;
  const digits = phoneDigits(trimmed);
  return digits || trimmed;
}

export function inviteMatchesProvider(
  invite: { contact?: string; spId?: string },
  provider: { id: string; email?: string; phone?: string },
): boolean {
  if (invite.spId && invite.spId === provider.id) return true;
  const contact = inviteContactKey(invite.contact ?? '');
  if (!contact) return false;
  const email = inviteContactKey(provider.email ?? '');
  const phone = inviteContactKey(provider.phone ?? '');
  return Boolean((email && contact === email) || (phone && contact === phone));
}

export function localHelperInvitesFor(provider: { id: string; email?: string; phone?: string }): MagicInvite[] {
  return readMagicInvites().filter((invite) => invite.role !== 'co_owner' && inviteMatchesProvider(invite, provider));
}

export function dedupeHelperInvites(rows: HelperInviteRow[]): HelperInviteRow[] {
  const seen = new Set<string>();
  const next: HelperInviteRow[] = [];
  for (const row of rows) {
    const key = inviteContactKey(row.contact) || row.id;
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(row);
  }
  return next;
}

export function pendingInvitesForOpenHelpers(
  rows: HelperInviteRow[],
  accepted: { contacts: Set<string>; spIds: Set<string> },
): HelperInviteRow[] {
  return dedupeHelperInvites(rows.filter((row) => {
    const contact = inviteContactKey(row.contact);
    if (contact && accepted.contacts.has(contact)) return false;
    return true;
  }));
}

async function refreshLocalInvite(invite: MagicInvite): Promise<MagicInvite | null> {
  if (!invite.token || invite.token.startsWith('demo-')) return invite;
  try {
    if (await magicInviteHasEnded(invite.token)) return null;
    return (await lookupMagicInvite(invite.token)) ?? invite;
  } catch {
    return invite;
  }
}

export async function acceptedHelperKeys(): Promise<{ contacts: Set<string>; spIds: Set<string> }> {
  const contacts = new Set<string>();
  const spIds = new Set<string>();
  const locals = readMagicInvites().filter((invite) => invite.role !== 'co_owner');
  for (const invite of locals) {
    const remote = await refreshLocalInvite(invite);
    if (!remote?.acceptedAt) continue;
    const contact = inviteContactKey(remote.contact);
    if (contact) contacts.add(contact);
    if (remote.spId) spIds.add(remote.spId);
  }
  return { contacts, spIds };
}

export function providerHasAcceptedInvite(
  provider: { id: string; email?: string; phone?: string },
  accepted: { contacts: Set<string>; spIds: Set<string> },
): boolean {
  if (accepted.spIds.has(provider.id)) return true;
  const email = inviteContactKey(provider.email ?? '');
  const phone = inviteContactKey(provider.phone ?? '');
  return Boolean((email && accepted.contacts.has(email)) || (phone && accepted.contacts.has(phone)));
}

export async function listOpenHelperInvites(): Promise<HelperInviteRow[]> {
  const live = await listLiveHelperInvites();
  const accepted = await acceptedHelperKeys();
  return pendingInvitesForOpenHelpers(live, accepted);
}

export async function helperAlreadyJoined(provider: { id: string; email?: string; phone?: string; removedAt?: string; leftAt?: string; directoryHidden?: boolean; active?: boolean }): Promise<boolean> {
  if (provider.removedAt || provider.leftAt || provider.directoryHidden || provider.active === false) return false;
  try {
    const gate = await loadThreadGate(provider.id);
    if (gate.member) return true;
    if (gate.code === 'ok' || gate.code === 'invite' || gate.code === 'no_email') return false;
  } catch {
    /* Fall through to invite lookup when the home gate is unavailable. */
  }
  const accepted = await acceptedHelperKeys();
  if (providerHasAcceptedInvite(provider, accepted)) return true;
  for (const invite of localHelperInvitesFor(provider)) {
    const remote = await refreshLocalInvite(invite);
    if (remote?.acceptedAt) return true;
  }
  return false;
}

export function reusableOpenInvite(provider: { id: string; email?: string; phone?: string }): MagicInvite | null {
  return localHelperInvitesFor(provider).find((invite) => !invite.acceptedAt && inviteIsOpen(invite) && !invite.token.startsWith('demo-')) ?? null;
}
