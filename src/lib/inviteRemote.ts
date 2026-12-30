import { clearCoOwners, coOwnersFromRemote, helperInvitesFromRemote, pendingCoOwnersFromRemote, type CoOwnerInvite, type HelperInviteRow } from './coOwner';
import { isHelperLanguage } from './languages';
import { inviteKindOf, inviteUrl, makeMagicInvite, saveMagicInvite, type MagicInvite } from './magicInvite';
import { friendlyHomeError } from './household';
import { readMeta } from './householdCache';
import { supabase } from './supabaseClient';
import { makeVendorPass, readVendorPasses, saveVendorPass, type VendorPass, type VendorPassNote } from './vendorPass';

export interface LiveInviteResult {
  invite: MagicInvite;
  url: string;
  emailed: boolean;
  emailError: string;
  texted: boolean;
  smsError: string;
  smsSid: string;
}

export interface LivePassResult {
  pass: VendorPass;
  id: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? value as Record<string, unknown> : null;
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

/** supabase-js hides a non-2xx function body on result.data. Read it from the response when present. */
async function inviteFunctionPayload(error: unknown): Promise<Record<string, unknown> | null> {
  const context = error && typeof error === 'object' && 'context' in error
    ? (error as { context?: { json?: () => Promise<unknown> } }).context
    : null;
  if (!context || typeof context.json !== 'function') return null;
  try {
    return asRecord(await context.json());
  } catch {
    return null;
  }
}

export function inviteFromRemote(token: string, row: Record<string, unknown>): MagicInvite | null {
  const status = text(row.status);
  if (status !== 'open' && status !== 'accepted') return null;
  const language = text(row.language, 'en');
  const invite = makeMagicInvite({
    token,
    homeName: text(row.home_name, 'Home'),
    address: text(row.address),
    helperName: text(row.helper_name, 'Helper'),
    role: text(row.role_label, 'Helper'),
    language: isHelperLanguage(language) ? language : 'en',
    contact: text(row.contact),
    expiresAt: text(row.expires_at),
    createdAt: text(row.created_at),
    spId: text(row.sp_id) || undefined,
    homeId: text(row.home_id) || undefined,
    inviteKind: text(row.invite_kind) === 'owner' || text(row.invite_kind) === 'co_owner' || text(row.invite_kind) === 'provider'
      ? text(row.invite_kind) as MagicInvite['inviteKind']
      : inviteKindOf({ role: text(row.role_label), homeId: text(row.home_id) || undefined }),
    inviteeEmail: text(row.invitee_email) || undefined,
    inviteePhone: text(row.invitee_phone) || undefined,
    delivery: text(row.delivery) === 'email' || text(row.delivery) === 'sms' || text(row.delivery) === 'whatsapp' || text(row.delivery) === 'qr' || text(row.delivery) === 'link'
      ? text(row.delivery) as MagicInvite['delivery']
      : undefined,
  });
  if (status === 'accepted') {
    invite.acceptedAt = text(row.accepted_at) || new Date().toISOString();
  }
  return invite;
}

export async function signedInHomeId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Sign in, then try again.');
  const homeId = readMeta()?.homeId ?? '';
  if (!homeId) throw new Error('The home backup has not finished. Try again in a moment.');
  return homeId;
}

export async function createLiveMagicInvite(input: {
  homeName: string;
  address: string;
  helperName: string;
  role: string;
  language: string;
  contact: string;
  spId?: string;
  channel?: 'email' | 'whatsapp' | 'qr' | 'link';
}): Promise<LiveInviteResult> {
  const homeId = await signedInHomeId();
  const channel = input.channel ?? (input.contact.startsWith('qr-') ? 'qr' : input.contact.includes('@') ? 'email' : 'whatsapp');
  const result = await supabase.functions.invoke('magic-invite', {
    body: {
      homeId,
      homeName: input.homeName,
      helperName: input.helperName,
      role: input.role,
      language: input.language,
      contact: input.contact,
      channel,
      ...(input.spId ? { spId: input.spId } : {}),
    },
  });
  const payload = asRecord(result.data) ?? await inviteFunctionPayload(result.error);
  if (!payload || payload.ok !== true || typeof payload.token !== 'string' || !payload.token) {
    const message = text(payload?.error) || result.error?.message || 'The invite could not be created.';
    throw new Error(message);
  }
  const invite = saveMagicInvite(makeMagicInvite({
    homeName: input.homeName,
    address: input.address,
    helperName: input.helperName,
    role: input.role,
    language: input.language,
    contact: input.contact,
    token: payload.token,
    expiresAt: text(payload.expires_at),
    spId: input.spId,
    homeId,
  }));
  return {
    invite,
    url: text(payload.url) || inviteUrl(invite.token),
    emailed: payload.emailed === true,
    emailError: text(payload.emailError),
    texted: payload.texted === true,
    smsError: text(payload.sms_error),
    smsSid: text(payload.sms_sid),
  };
}

export async function lookupMagicInvite(token: string): Promise<MagicInvite | null> {
  if (!token) return null;
  const opened = await supabase.rpc('open_magic_invite', { p_token: token });
  const row = asRecord(opened.data);
  if (!opened.error && row) {
    const invite = inviteFromRemote(token, row);
    if (invite) return saveMagicInvite(invite);
    if (text(row.status) === 'expired') return null;
    return null;
  }
  const peeked = await supabase.rpc('peek_magic_invite', { p_token: token });
  const peek = asRecord(peeked.data);
  if (!peeked.error && peek) {
    const invite = inviteFromRemote(token, { ...peek, contact: text(peek.contact) });
    if (invite) return saveMagicInvite(invite);
    if (text(peek.status) === 'expired') return null;
  }
  return null;
}

/** True only when the home says this invite is revoked, expired, or missing. Network errors stay false. */
export async function magicInviteHasEnded(token: string): Promise<boolean> {
  const next = token.trim();
  if (!next || next.startsWith('demo-')) return false;
  const opened = await supabase.rpc('open_magic_invite', { p_token: next });
  const row = asRecord(opened.data);
  if (!opened.error && row) {
    if (inviteFromRemote(next, row)) return false;
    return text(row.status) === 'expired';
  }
  const peeked = await supabase.rpc('peek_magic_invite', { p_token: next });
  const peek = asRecord(peeked.data);
  if (!peeked.error && peek) {
    if (inviteFromRemote(next, { ...peek, contact: text(peek.contact) })) return false;
    return text(peek.status) === 'expired';
  }
  return false;
}

export async function createLiveVendorPass(input: {
  homeName: string;
  vendorName: string;
  purpose: string;
  startsAt: string;
  endsAt: string;
  entryNotes: VendorPassNote[];
  taskNote: VendorPassNote | null;
}): Promise<LivePassResult> {
  const homeId = await signedInHomeId();
  const created = await supabase.rpc('create_vendor_pass', {
    p_home_id: homeId,
    p_vendor_name: input.vendorName,
    p_purpose: input.purpose,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_entry_notes: input.entryNotes,
    p_task_note: input.taskNote,
  });
  const row = asRecord(created.data);
  const token = text(row?.token);
  if (created.error || !token) {
    throw new Error(created.error?.message || 'The pass could not be saved.');
  }
  const pass = saveVendorPass(makeVendorPass({
    token,
    id: text(row?.id),
    homeName: input.homeName,
    vendorName: input.vendorName,
    purpose: input.purpose,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    entryNotes: input.entryNotes,
    taskNote: input.taskNote,
  }));
  return { pass, id: text(row?.id) };
}

export async function openLiveVendorPass(token: string): Promise<VendorPass | null> {
  if (!token) return null;
  const opened = await supabase.rpc('open_vendor_pass', { p_token: token });
  const row = asRecord(opened.data);
  if (opened.error || !row) return null;
  if (text(row.status) !== 'active') {
    const existing = readVendorPasses().find((pass) => pass.token === token);
    if (existing) {
      saveVendorPass({ ...existing, revokedAt: existing.revokedAt || new Date().toISOString() });
    }
    return null;
  }
  const existing = readVendorPasses().find((pass) => pass.token === token);
  const entryNotes = Array.isArray(row.entry_notes) ? row.entry_notes as VendorPassNote[] : [];
  const task = asRecord(row.task_note);
  return saveVendorPass({
    ...makeVendorPass({
      token,
      id: existing?.id,
      homeName: text(row.home_name, 'Home'),
      vendorName: text(row.vendor_name, 'Guest'),
      purpose: text(row.purpose, 'Visit'),
      startsAt: text(row.starts_at),
      endsAt: text(row.ends_at),
      entryNotes,
      taskNote: task ? {
        id: text(task.id, 'task'),
        title: text(task.title),
        body: text(task.body),
        photo: text(task.photo) || undefined,
      } : null,
    }),
    revokedAt: undefined,
  });
}

export async function listLiveVendorPasses(): Promise<VendorPass[]> {
  const homeId = await signedInHomeId();
  const listed = await supabase.rpc('list_vendor_passes', { p_home_id: homeId });
  if (listed.error) throw new Error(listed.error.message);
  const rows = Array.isArray(listed.data) ? listed.data : [];
  return rows.flatMap((value) => {
    const row = asRecord(value);
    if (!row) return [];
    const id = text(row.id);
    if (!id) return [];
    const entryNotes = Array.isArray(row.entry_notes) ? row.entry_notes as VendorPassNote[] : [];
    const task = asRecord(row.task_note);
    const pass = makeVendorPass({
      token: '',
      id,
      homeName: 'Home',
      vendorName: text(row.vendor_name, 'Guest'),
      purpose: text(row.purpose, 'Visit'),
      startsAt: text(row.starts_at),
      endsAt: text(row.ends_at),
      entryNotes,
      taskNote: task ? {
        id: text(task.id, 'task'),
        title: text(task.title),
        body: text(task.body),
        photo: text(task.photo) || undefined,
      } : null,
    });
    if (text(row.revoked_at)) pass.revokedAt = text(row.revoked_at);
    return [pass];
  });
}

export async function revokeLiveVendorPass(pass: { id?: string; token?: string }): Promise<void> {
  const homeId = await signedInHomeId();
  if (pass.id) {
    const revoked = await supabase.rpc('revoke_vendor_pass', { p_home_id: homeId, p_pass_id: pass.id });
    if (revoked.error) throw new Error(revoked.error.message);
    return;
  }
  if (pass.token) {
    const revoked = await supabase.rpc('revoke_vendor_pass_by_token', { p_home_id: homeId, p_token: pass.token });
    if (revoked.error) throw new Error(revoked.error.message);
    return;
  }
  throw new Error('The pass could not be turned off.');
}

export async function inviteLiveCoOwner(input: { name: string; contact: string; homeName?: string; homeId?: string; channel?: 'email' | 'whatsapp' | 'qr' | 'link' }): Promise<{ token: string; url: string; emailed: boolean; emailError: string; texted: boolean; smsError: string; smsSid: string }> {
  const homeId = (input.homeId ?? '').trim() || await signedInHomeId();
  const contact = input.contact.trim();
  const channel = input.channel ?? (contact.includes('@') ? 'email' : contact ? 'whatsapp' : 'link');
  const result = await supabase.functions.invoke('magic-invite', {
    body: {
      homeId,
      homeName: (input.homeName ?? '').trim(),
      helperName: input.name,
      name: input.name,
      role: 'co_owner',
      kind: 'co_owner',
      language: 'en',
      contact: channel === 'qr' || channel === 'link' ? '' : contact,
      channel,
    },
  });
  const payload = asRecord(result.data) ?? await inviteFunctionPayload(result.error);
  const token = text(payload?.token);
  if (!payload || payload.ok !== true || !token) {
    const message = text(payload?.error) || result.error?.message || 'The owner invite could not be saved.';
    throw new Error(message);
  }
  return {
    token,
    url: text(payload.url) || inviteUrl(token),
    emailed: payload.emailed === true,
    emailError: text(payload.emailError),
    texted: payload.texted === true,
    smsError: text(payload.sms_error),
    smsSid: text(payload.sms_sid),
  };
}

export async function acceptLiveCoOwner(token: string): Promise<{ homeId: string }> {
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) throw new Error('Sign in first, then accept this owner invite.');
  const accepted = await supabase.rpc('accept_co_owner', { p_token: token });
  if (accepted.error) throw new Error(accepted.error.message);
  const row = asRecord(accepted.data);
  if (row?.status === 'add_email_required') throw new Error('add_email_required');
  return { homeId: text(row?.home_id) };
}

export async function acceptLiveHelperInvite(token: string, contacts?: { email: string; phone: string }): Promise<{ homeId: string; spId: string }> {
  if (!token || token.startsWith('demo-')) return { homeId: '', spId: '' };
  const accepted = await supabase.rpc('accept_magic_invite', {
    p_token: token,
    ...(contacts ? { p_email: contacts.email.trim(), p_phone: contacts.phone.trim() } : {}),
  });
  if (accepted.error) {
    const raw = accepted.error.message;
    throw new Error(/provider join failed/i.test(raw) ? friendlyHomeError(raw) : raw);
  }
  const row = asRecord(accepted.data);
  if (row?.status === 'add_email_required') throw new Error('add_email_required');
  return { homeId: text(row?.home_id), spId: text(row?.sp_id) };
}

export async function listLiveCoOwnerInvites(): Promise<CoOwnerInvite[]> {
  const homeId = await signedInHomeId();
  const listed = await supabase.rpc('list_co_owner_invites', { p_home_id: homeId });
  if (listed.error) throw new Error(listed.error.message);
  const rows = pendingCoOwnersFromRemote(listed.data);
  clearCoOwners();
  return rows;
}

export async function revokeLiveCoOwnerInvite(inviteId: string): Promise<void> {
  if (!inviteId) return;
  const revoked = await supabase.rpc('revoke_co_owner_invite', { p_invite_id: inviteId });
  if (revoked.error) throw new Error(revoked.error.message);
}

export async function listLiveCoOwners(): Promise<CoOwnerInvite[]> {
  const homeId = await signedInHomeId();
  const listed = await supabase.rpc('list_co_owners', { p_home_id: homeId });
  if (listed.error) throw new Error(listed.error.message);
  return coOwnersFromRemote(listed.data);
}

export async function removeLiveCoOwner(userId: string): Promise<void> {
  if (!userId) return;
  const homeId = await signedInHomeId();
  const removed = await supabase.rpc('remove_co_owner', { p_home_id: homeId, p_user_id: userId });
  if (removed.error) throw new Error(removed.error.message);
}

export async function leaveLiveCoOwner(): Promise<void> {
  const homeId = await signedInHomeId();
  const left = await supabase.rpc('leave_co_owner', { p_home_id: homeId });
  if (left.error) throw new Error(left.error.message);
}

export async function createLiveAccountInvite(input: {
  kind: 'owner' | 'provider';
  email: string;
  phone: string;
  role?: string;
  helperName?: string;
  contact: string;
  channel?: 'email' | 'whatsapp' | 'qr' | 'link';
}): Promise<LiveInviteResult> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Sign in, then try again.');
  const channel = input.channel ?? (input.contact.startsWith('qr-') ? 'qr' : input.contact.includes('@') ? 'email' : 'whatsapp');
  const result = await supabase.functions.invoke('magic-invite', {
    body: {
      kind: input.kind,
      role: input.kind === 'owner' ? 'owner' : (input.role ?? ''),
      helperName: input.helperName ?? (input.kind === 'owner' ? 'Owner' : (input.role ?? 'Provider')),
      email: input.email.trim(),
      phone: input.phone.trim(),
      contact: input.contact.trim(),
      channel,
      language: 'en',
    },
  });
  const payload = asRecord(result.data) ?? await inviteFunctionPayload(result.error);
  if (!payload || payload.ok !== true || typeof payload.token !== 'string' || !payload.token) {
    const created = await supabase.rpc('create_account_invite', {
      p_kind: input.kind,
      p_email: input.email.trim(),
      p_phone: input.phone.trim(),
      p_role_label: input.kind === 'owner' ? 'owner' : (input.role ?? ''),
      p_helper_name: input.helperName ?? '',
      p_contact: input.contact.trim(),
    });
    if (created.error) {
      throw new Error(text(payload?.error) || created.error.message || result.error?.message || 'The invite could not be created.');
    }
    const row = asRecord(created.data);
    const token = text(row?.token);
    if (!token) throw new Error('The invite could not be created.');
    const invite = saveMagicInvite(makeMagicInvite({
      homeName: 'Homebook',
      address: '',
      helperName: input.helperName ?? (input.kind === 'owner' ? 'Owner' : (input.role ?? 'Provider')),
      role: input.kind === 'owner' ? 'owner' : (input.role ?? 'Provider'),
      language: 'en',
      contact: input.contact.trim(),
      token,
      expiresAt: text(row?.expires_at),
      inviteKind: input.kind,
      inviteeEmail: input.email.trim() || undefined,
      inviteePhone: input.phone.trim() || undefined,
    }));
    return {
      invite,
      url: inviteUrl(invite.token),
      emailed: false,
      emailError: '',
      texted: false,
      smsError: '',
      smsSid: '',
    };
  }
  const invite = saveMagicInvite(makeMagicInvite({
    homeName: 'Homebook',
    address: '',
    helperName: input.helperName ?? (input.kind === 'owner' ? 'Owner' : (input.role ?? 'Provider')),
    role: input.kind === 'owner' ? 'owner' : (input.role ?? 'Provider'),
    language: 'en',
    contact: input.contact.trim(),
    token: payload.token,
    expiresAt: text(payload.expires_at),
    inviteKind: input.kind,
    inviteeEmail: input.email.trim() || undefined,
    inviteePhone: input.phone.trim() || undefined,
  }));
  return {
    invite,
    url: text(payload.url) || inviteUrl(invite.token),
    emailed: payload.emailed === true,
    emailError: text(payload.emailError),
    texted: payload.texted === true,
    smsError: text(payload.sms_error),
    smsSid: text(payload.sms_sid),
  };
}

export async function acceptLiveOwnerInvite(token: string, contacts?: { email: string; phone: string }): Promise<{ needsOwnerSetup: boolean }> {
  const accepted = await supabase.rpc('accept_owner_invite', {
    p_token: token,
    p_email: contacts?.email.trim() ?? '',
    p_phone: contacts?.phone.trim() ?? '',
  });
  if (accepted.error) throw new Error(accepted.error.message);
  const row = asRecord(accepted.data);
  if (row?.status === 'add_email_required') throw new Error('add_email_required');
  return { needsOwnerSetup: row?.needs_owner_setup === true };
}

export async function myOwnerSetupPending(): Promise<boolean> {
  const pending = await supabase.rpc('my_owner_setup_pending');
  if (pending.error) throw new Error(pending.error.message);
  return pending.data === true;
}

export async function acceptLiveUnattachedProviderInvite(token: string, contacts?: { email: string; phone: string }): Promise<{ role: string }> {
  const accepted = await supabase.rpc('accept_unattached_provider_invite', {
    p_token: token,
    p_email: contacts?.email.trim() ?? '',
    p_phone: contacts?.phone.trim() ?? '',
  });
  if (accepted.error) throw new Error(accepted.error.message);
  const row = asRecord(accepted.data);
  if (row?.status === 'add_email_required') throw new Error('add_email_required');
  return { role: text(row?.role_label) };
}

export async function listLiveSentInvites(): Promise<Array<{ id: string; name: string; contact: string; delivery?: string; role: string; kind: string; homeId: string }>> {
  const listed = await supabase.rpc('list_my_sent_invites');
  if (listed.error) throw new Error(listed.error.message);
  const rows = Array.isArray(listed.data) ? listed.data : [];
  return rows.flatMap((value) => {
    const row = asRecord(value);
    if (!row) return [];
    const id = text(row.id);
    if (!id) return [];
    const kind = text(row.invite_kind, 'provider');
    const homeId = text(row.home_id);
    if (homeId || (kind !== 'owner' && kind !== 'provider')) return [];
    return [{
      id,
      name: text(row.name, 'Invite'),
      contact: text(row.contact),
      delivery: text(row.delivery) || undefined,
      role: text(row.role_label),
      kind,
      homeId,
    }];
  });
}

export async function revokeLiveAccountInvite(inviteId: string): Promise<void> {
  if (!inviteId) return;
  const revoked = await supabase.rpc('revoke_account_invite', { p_invite_id: inviteId });
  if (revoked.error) throw new Error(revoked.error.message);
}

export async function sessionUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? '';
}

export async function listLiveHelperInvites(): Promise<HelperInviteRow[]> {
  const homeId = await signedInHomeId();
  const listed = await supabase.rpc('list_helper_invites', { p_home_id: homeId });
  if (listed.error) throw new Error(listed.error.message);
  return helperInvitesFromRemote(listed.data);
}
