import { readMeta, readMode, writeMeta } from './householdCache';
import { notifyUnreadBadgeChanged } from './unreadBadge';
import { isPendingEmailLink, linkProviderAccount, providerEmailPendingNotice } from './providerIdentityRemote';
import { isHomeAdminMeta } from './coOwner';
import { friendlyHomeError } from './household';
import { homeCreate, homePush, memberPush } from './householdRemote';
import { supabase } from './supabaseClient';
import type { Message, Provider, State } from './types';
import { conversationFor } from './inbox';

export type ThreadBlock = 'ok' | 'sign_in' | 'claim' | 'no_email' | 'invite' | 'not_allowed' | 'not_synced' | 'failed';

export interface ThreadGate {
  code: ThreadBlock;
  email: string;
  emailError: string;
  emailSent: boolean;
  member: boolean;
}

export interface PulledMessages {
  ok: boolean;
  messages: Message[];
  error: string;
}

export interface InviteEmailResult {
  ok: boolean;
  status: 'invited' | 'resent' | 'already_member' | 'already_sent' | 'failed';
  error: string;
  account: 'created' | 'existing' | 'sent' | 'none';
}

export interface DeliveryUpdate {
  id: string;
  pending: boolean;
  sendError: string;
}

const EMPTY_GATE: ThreadGate = { code: 'sign_in', email: '', emailError: '', emailSent: false, member: false };

export function mergeRemoteMessages(local: Message[], remote: Message[]): Message[] {
  const localById = new Map(local.map((message) => [message.id, message]));
  const remoteIds = new Set(remote.map((message) => message.id));
  const unsent = local
    .filter((message) => !remoteIds.has(message.id) && !message.id.startsWith('ed-') && !message.id.startsWith('ep-') && !message.id.startsWith('er-') && !(message.proposal?.kind === 'event_request' && message.pending !== true))
    .map((message) => ({ ...message, pending: true }));
  const failedRequests = local.filter((message) => message.id.startsWith('er-') && Boolean(message.sendError) && !remoteIds.has(message.id));
  const delivered = remote.map((message) => {
    const existing = localById.get(message.id);
    const merged: Message = { ...message, pending: false, sendError: undefined };
    if (existing) {
      if (!merged.kind && existing.kind) merged.kind = existing.kind;
      if (existing.media) {
        merged.media = {
          ...existing.media,
          ...merged.media,
          mediaId: merged.media?.mediaId || existing.media.mediaId,
          mediaPath: merged.media?.mediaPath || existing.media.mediaPath,
          photoSrc: merged.media?.photoSrc || existing.media.photoSrc,
        };
      }
      if (!merged.card && existing.card) merged.card = existing.card;
      if (!merged.reactions?.length && existing.reactions?.length) merged.reactions = existing.reactions;
      if (!merged.authorUserId && existing.authorUserId) merged.authorUserId = existing.authorUserId;
      if (!merged.authorName && existing.authorName) merged.authorName = existing.authorName;
      if (!merged.savedAsKbItemId && existing.savedAsKbItemId) merged.savedAsKbItemId = existing.savedAsKbItemId;
      if (!merged.proposal && existing.proposal && existing.proposal.kind !== 'event_request') merged.proposal = existing.proposal;
      else if (
        merged.proposal
        && existing?.proposal
        && merged.proposal.kind !== 'event_request'
        && existing.proposal.status !== 'pending'
        && merged.proposal.status === 'pending'
      ) {
        merged.proposal = existing.proposal;
      }
      if (!merged.seenAt && existing.seenAt) merged.seenAt = existing.seenAt;
      if (typeof message.readByMe !== 'boolean' && typeof existing.readByMe === 'boolean') {
        merged.readByMe = existing.readByMe;
      }
    }
    if (typeof message.readByMe === 'boolean') merged.readByMe = message.readByMe;
    return merged;
  });
  return [...delivered, ...unsent, ...failedRequests].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt) || a.id.localeCompare(b.id));
}

const SEEN_MESSAGES_KEY = 'homebook.seenMessages.v1';
export const MESSAGES_SEEN_EVENT = 'homebook:messages-seen';

export interface ThreadReadPayload {
  threadId: string;
  readerRole: Message['from'];
  messageIds: string[];
  seenAt: string;
}

let activeReadBroadcaster: ((payload: ThreadReadPayload) => Promise<void> | void) | null = null;

export function registerThreadReadBroadcaster(
  fn: ((payload: ThreadReadPayload) => Promise<void> | void) | null,
): void {
  activeReadBroadcaster = fn;
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Unread/seen markers are namespaced in localStorage per viewer. Native app should store read state on the server message_reads table only.
function seenMessageIds(): Set<string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(SEEN_MESSAGES_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function seenKey(id: string, viewer?: Message['from']): string {
  return viewer ? `${viewer}:${id}` : id;
}

export function markMessagesSeen(ids: string[], viewer?: Message['from']): void {
  if (!ids.length) return;
  const seen = seenMessageIds();
  let added = false;
  for (const id of ids) {
    const key = seenKey(id, viewer);
    if (!seen.has(key)) {
      seen.add(key);
      added = true;
    }
  }
  if (!added) return;
  localStorage.setItem(SEEN_MESSAGES_KEY, JSON.stringify([...seen]));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(MESSAGES_SEEN_EVENT));
  }
}

function isLocallySeen(id: string, viewer: Message['from']): boolean {
  const seen = seenMessageIds();
  return seen.has(seenKey(id, viewer)) || seen.has(id);
}

export function messageIsUnread(
  message: Message,
  viewer: Message['from'],
  homeMode = true,
  viewerUserId?: string | null,
): boolean {
  if (message.id.startsWith('sent-')) return false;
  if (homeMode ? message.pending !== false : message.pending === true) return false;
  if (viewerUserId && message.authorUserId) {
    if (message.authorUserId === viewerUserId) return false;
  } else if (message.from === viewer) {
    return false;
  }
  if (homeMode && typeof message.readByMe === 'boolean') return !message.readByMe;
  if (!homeMode && message.seenAt) return false;
  return !isLocallySeen(message.id, viewer);
}

export function threadUnreadCount(
  messages: Message[],
  viewer: Message['from'],
  homeMode = true,
  viewerUserId?: string | null,
): number {
  let total = 0;
  for (const message of messages) {
    if (messageIsUnread(message, viewer, homeMode, viewerUserId)) total += 1;
  }
  return total;
}

export function unreadMessageCount(
  state: Pick<State, 'persona' | 'activeSpId' | 'providers' | 'threads' | 'messages' | 'visits' | 'appointments'>,
  homeMode = true,
  viewerUserId?: string | null,
): number {
  const viewer: Message['from'] = state.persona === 'provider' ? 'provider' : 'customer';
  if (viewer === 'provider') {
    if (!state.activeSpId) return 0;
    return threadUnreadCount(conversationFor(state, state.activeSpId).messages, 'provider', homeMode, viewerUserId);
  }
  const seenThreadIds = new Set<string>();
  let total = 0;
  for (const provider of state.providers) {
    const { threadId, messages } = conversationFor(state, provider.id);
    if (seenThreadIds.has(threadId)) continue;
    seenThreadIds.add(threadId);
    // Archived threads stay in Messages when they have history, so their unread count stays in the badge.
    if ((provider.removedAt || provider.leftAt || provider.directoryHidden || provider.active === false) && messages.length === 0) continue;
    total += threadUnreadCount(messages, 'customer', homeMode, viewerUserId);
  }
  return total;
}

/**
 * Reports whether a delivered message has been Read or is still Unread by at least
 * one intended recipient. Visible identically to both sender and receiver.
 */
export function messageReadState(
  message: Message,
  viewer: Message['from'],
  homeMode = true,
): 'Read' | 'Unread' | null {
  if (message.id.startsWith('sent-')) return null;
  if (homeMode && message.pending !== false) return null;
  if (!homeMode && message.pending === true) return null;
  const readByRecipient = Boolean(message.seenAt) || (message.from !== viewer && isLocallySeen(message.id, viewer));
  return readByRecipient ? 'Read' : 'Unread';
}

export function deliveryWord(message: Message, homeMode: boolean, viewer?: Message['from']): string {
  if (viewer && message.from === viewer && message.seenAt) return 'Seen';
  if (!homeMode || message.id.startsWith('sent-')) return '';
  if (message.pending !== false) return 'Only on this device';
  if (viewer && message.from !== viewer) return '';
  return 'Sent';
}

export function gateFromRow(row: unknown): ThreadGate {
  const record = row && typeof row === 'object' ? row as Record<string, unknown> : {};
  const code = record.code;
  const known: ThreadBlock[] = ['ok', 'sign_in', 'claim', 'no_email', 'invite', 'not_allowed', 'not_synced', 'failed'];
  return {
    code: typeof code === 'string' && known.includes(code as ThreadBlock) ? code as ThreadBlock : 'failed',
    email: typeof record.email === 'string' ? record.email : '',
    emailError: typeof record.email_error === 'string' ? record.email_error : '',
    emailSent: record.email_sent === true,
    member: record.member === true,
  };
}

export function shouldEmail(gate: ThreadGate, resend: boolean): boolean {
  if (gate.member || !gate.email) return false;
  if (gate.code === 'invite') return resend || !gate.emailError;
  return false;
}

export const MESSAGE_MAX = 4000;
export const MESSAGE_LIMIT_COPY = 'Messages can be up to 4,000 characters.';

export function messageLengthProblem(body: string): string | null {
  if (body.trim().length > MESSAGE_MAX) return MESSAGE_LIMIT_COPY;
  return null;
}

export function explainDatabaseError(message: string): string {
  const text = message.toLowerCase();
  if (text.includes('provider not invited')) return 'This person has not been invited, so the message stayed on this device.';
  if (text.includes('provider has no email')) return 'Add an email, or send a phone or QR invite, so this person can join. The message stayed on this device.';
  if (text.includes('provider not found')) return 'That provider is not on the server yet. The message stayed on this device.';
  if (text.includes('email does not match')) return 'That email does not match the one saved for this person.';
  if (text.includes('claim this home') || text.includes('not a member')) return 'Claim this home while you are signed in. The message stayed on this device.';
  if (text.includes('sign in first')) return 'Sign in, then try again. The message stayed on this device.';
  if (text.includes('not allowed')) return 'Only the home owner can do that.';
  if (text.includes('invalid email')) return 'That email does not look right.';
  if (text.includes('invite not found')) return 'The invite was not saved, so no email was sent.';
  if (text.includes('too many requests')) return 'Too many attempts. Wait a bit and try again.';
  if (text.includes('failed to fetch') || text.includes('networkerror') || text.includes('load failed')) {
    return 'No connection. The message stayed on this device and will send when you are back online.';
  }
  if (text.includes('thread mismatch')) return 'That message does not match this person.';
  if (text.includes('empty message')) return 'Write a message before sending.';
  if (text.includes('invalid message')) return MESSAGE_LIMIT_COPY;
  const trimmed = message.trim();
  return trimmed || 'The server returned no details.';
}

export function blockFromDatabaseError(message: string): ThreadBlock {
  const text = message.toLowerCase();
  if (text.includes('sign in')) return 'sign_in';
  if (text.includes('claim this home') || text.includes('not a member')) return 'claim';
  if (text.includes('no email')) return 'no_email';
  if (text.includes('not invited')) return 'invite';
  if (text.includes('not allowed')) return 'not_allowed';
  if (text.includes('home not found')) return 'not_synced';
  return 'failed';
}

export function threadNotice(name: string, gate: ThreadGate): { text: string; action: 'sign-in' | 'claim' | 'edit-email' | 'invite' | 'none' } {
  const who = name.trim() || 'This person';
  if (gate.code === 'ok' && gate.member) return { text: '', action: 'none' };
  if (gate.code === 'ok') {
    return {
      text: `${who} has not opened the invite yet. Messages stored on the server wait in this thread. They see them after they open the invite and sign in.`,
      action: 'none',
    };
  }
  if (gate.code === 'sign_in') {
    return {
      text: `These messages are only on this device. Sign in and claim this home so ${who} can receive them.`,
      action: 'sign-in',
    };
  }
  if (gate.code === 'claim') {
    return {
      text: `These messages are only on this device. This home is not on your account yet. Claim it, then Homebook can store messages for ${who}.`,
      action: 'claim',
    };
  }
  if (gate.code === 'no_email') {
    return {
      text: `These messages are only on this device. Add an email for ${who}, or send a phone or QR invite so they can join.`,
      action: 'edit-email',
    };
  }
  if (gate.code === 'not_allowed') {
    return { text: 'Only the home owner can invite someone or post in another person’s thread.', action: 'none' };
  }
  if (gate.code === 'not_synced') {
    return { text: 'These messages are only on this device. The home backup has not finished.', action: 'none' };
  }
  if (gate.code === 'invite') {
    const where = gate.email ? ` at ${gate.email}` : '';
    const fail = gate.emailError ? ` The last email failed: ${gate.emailError}` : '';
    return {
      text: `${who} has no invite${where}, so these messages stay on this device.${fail}`,
      action: 'invite',
    };
  }
  return { text: gate.emailError || 'This message stayed on this device.', action: gate.email ? 'invite' : 'none' };
}

export function inviteSentence(name: string, email: string, result: InviteEmailResult): string {
  const who = name.trim() || 'This person';
  if (result.status === 'already_member') return `${who} already has access to this home. No new email was sent.`;
  if (result.status === 'already_sent') return `An invite email was already sent to ${email}.`;
  if (result.ok) return `Homebook emailed ${email}. ${who} opens the link to see this thread.`;
  const wait = inviteWaitMessage(result.error);
  if (wait) return wait;
  return `Homebook could not email ${email}. ${result.error || 'The mailer returned no details.'}`;
}

/** Supabase refuses a second mail to the same address for about a minute. */
export function inviteWaitMessage(error: string): string | null {
  const match = /after (\d+) seconds/i.exec(error);
  if (!match && !/for security purposes/i.test(error)) return null;
  return `An invite was already sent. You can send another in ${match?.[1] ?? '60'} s.`;
}

async function publishOne(input: {
  id: string;
  threadId: string;
  spId: string;
  from: Message['from'];
  body: string;
  kind?: Message['kind'];
  media?: Message['media'];
  proposal?: Message['proposal'];
}): Promise<{ stored: boolean; block: ThreadBlock | null; detail: string }> {
  const { data } = await supabase.auth.getSession();
  const meta = readMeta();
  if (!data.session) return { stored: false, block: 'sign_in', detail: 'Sign in, then try again. The message stayed on this device.' };
  if (!meta || (!meta.key && !meta.homeId)) {
    return { stored: false, block: 'not_synced', detail: 'These messages are only on this device. The home backup has not finished.' };
  }
  const { error } = await supabase.rpc('post_home_message', {
    p_key: meta.key,
    p_id: input.id,
    p_thread_id: input.threadId,
    p_sp_id: input.spId,
    p_role: input.from,
    p_body: input.body,
    p_home_id: meta.homeId,
    p_kind: input.kind ?? null,
    p_media: input.media ?? null,
    p_proposal: input.proposal ?? null,
  });
  if (!error) return { stored: true, block: null, detail: '' };
  return { stored: false, block: blockFromDatabaseError(error.message), detail: explainDatabaseError(error.message) };
}

let threadReadRpcMissing = false;
let threadReadProbe: Promise<void> | null = null;

export function resetHomeMessageMemory(): void {
  threadReadRpcMissing = false;
  threadReadProbe = null;
  inviteFlight.clear();
  messageRetries.clear();
}

export async function markThreadReadRemote(
  threadId: string,
  messageIds: string[] = [],
  asProvider?: boolean,
): Promise<void> {
  if (threadReadRpcMissing || readMode() !== 'home' || !threadId) return;
  const meta = readMeta();
  if (!meta?.homeId) return;
  if (threadReadProbe) await threadReadProbe;
  if (threadReadRpcMissing) return;
  const effectiveAsProvider = asProvider ?? (meta.role === 'provider');
  const run = (async () => {
    const { error } = await supabase.rpc('mark_thread_read', {
      p_home_id: meta.homeId,
      p_thread_id: threadId,
      p_as_provider: effectiveAsProvider,
    });
    if (!error) {
      notifyUnreadBadgeChanged();
      if (activeReadBroadcaster && messageIds.length > 0) {
        const readerRole: Message['from'] = effectiveAsProvider ? 'provider' : 'customer';
        try {
          await activeReadBroadcaster({
            threadId,
            readerRole,
            messageIds,
            seenAt: new Date().toISOString(),
          });
        } catch {
          /* Best-effort concurrent broadcast; phase4_pull confirms receipts. */
        }
      }
      return;
    }
    if (/could not find|schema cache|does not exist/i.test(error.message)) {
      threadReadRpcMissing = true;
      return;
    }
    throw new Error(error.message);
  })();
  const pending = run.finally(() => {
    if (threadReadProbe === pending) threadReadProbe = null;
  });
  threadReadProbe = pending;
  await pending;
}

export async function pullHomeMessages(): Promise<PulledMessages> {
  const { data } = await supabase.auth.getSession();
  const meta = readMeta();
  if (!data.session || !meta || (!meta.key && !meta.homeId)) return { ok: false, messages: [], error: '' };
  const result = await supabase.rpc('list_home_messages', {
    p_key: meta.key || null,
    p_home_id: meta.homeId,
    p_as_provider: meta.role === 'provider',
  });
  if (result.error || !Array.isArray(result.data)) {
    return { ok: false, messages: [], error: result.error ? friendlyHomeError(result.error.message) : 'Could not load messages.' };
  }
  return { ok: true, messages: result.data as Message[], error: '' };
}

export async function loadThreadGate(spId: string): Promise<ThreadGate> {
  if (readMode() !== 'home') return { ...EMPTY_GATE, code: 'ok' };
  const meta = readMeta();
  if (!meta?.homeId) return { ...EMPTY_GATE, code: 'not_synced', emailError: 'The home backup has not finished.' };
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { ...EMPTY_GATE, code: 'sign_in' };
  const result = await supabase.rpc('thread_gate', { p_home_id: meta.homeId, p_sp_id: spId });
  if (result.error) {
    const block = blockFromDatabaseError(result.error.message);
    return { ...EMPTY_GATE, code: block === 'failed' ? 'failed' : block, emailError: explainDatabaseError(result.error.message) };
  }
  return gateFromRow(result.data);
}

const inviteFlight = new Map<string, Promise<InviteEmailResult>>();

export async function requestProviderInvite(input: {
  homeId: string;
  email: string;
  spId: string;
  resend?: boolean;
}): Promise<InviteEmailResult> {
  const key = `${input.homeId}:${input.spId}:${input.resend ? 'r' : 'a'}`;
  if (!input.resend) {
    const existing = inviteFlight.get(key);
    if (existing) return existing;
  }
  const run = callInvite(input);
  if (!input.resend) {
    inviteFlight.set(key, run);
    void run.finally(() => {
      if (inviteFlight.get(key) === run) inviteFlight.delete(key);
    });
  }
  return run;
}

async function callInvite(input: { homeId: string; email: string; spId: string; resend?: boolean }): Promise<InviteEmailResult> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    return { ok: false, status: 'failed', error: 'Sign in, then try again.', account: 'none' };
  }
  const result = await supabase.functions.invoke('invite-provider', {
    body: {
      homeId: input.homeId,
      email: input.email.trim().toLowerCase(),
      spId: input.spId,
      resend: input.resend === true,
    },
  });
  const payload = result.data && typeof result.data === 'object' ? result.data as InviteEmailResult : null;
  if (payload && typeof payload.ok === 'boolean') {
    return {
      ok: payload.ok,
      status: payload.status || 'failed',
      error: payload.error || (payload.ok ? '' : result.error?.message || 'The invite email failed.'),
      account: payload.account || 'none',
    };
  }
  const message = result.error?.message || 'The invite email failed.';
  return { ok: false, status: 'failed', error: message, account: 'none' };
}

export async function ensureProviderOnServer(provider: Provider): Promise<string> {
  const meta = readMeta();
  if (!meta || !isHomeAdminMeta(meta)) return 'Only the home owner can send an invite.';
  let homeId = meta.homeId;
  try {
    const now = provider.updatedAt || new Date().toISOString();
    const record = {
      kind: 'provider' as const,
      id: provider.id,
      payload: { ...provider, id: provider.id, updatedAt: now },
      updated_at: now,
      deleted_at: null,
    };
    if (meta.key) {
      if (!homeId) {
        const created = await homeCreate(meta.key, meta.name, meta.address);
        homeId = created.id;
        writeMeta({ ...meta, homeId });
      }
      await homePush(meta.key, [record], null);
    } else if (homeId) {
      await memberPush(homeId, [record], null);
    } else {
      return 'The home backup has not finished.';
    }
    if (!provider.removedAt && !provider.leftAt && !provider.directoryHidden && provider.active !== false) {
      try {
        const linked = await linkProviderAccount(provider.id);
        if (isPendingEmailLink(linked)) return providerEmailPendingNotice(provider.name);
      } catch {
        // Linking is best-effort. A key conflict or rate limit must not block the save or invite.
      }
    }
  } catch (caught) {
    return caught instanceof Error ? caught.message : 'The provider could not be saved on the server.';
  }
  return '';
}

export async function inviteProviderNow(provider: Provider, resend = false): Promise<string> {
  if (readMode() !== 'home') return 'The sample apartment does not send email.';
  if ((provider.removedAt || provider.active === false) && !provider.email?.trim()) {
    return `${provider.name.trim() || 'This person'} was removed from this home. Send a phone or QR invite to re-invite them.`;
  }
  if (provider.leftAt && !provider.email?.trim()) {
    return `${provider.name.trim() || 'This person'} left this home. Send a phone or QR invite to re-invite them.`;
  }
  if (!provider.email?.trim()) return threadNotice(provider.name, { ...EMPTY_GATE, code: 'no_email' }).text;
  const pushed = await ensureProviderOnServer(provider);
  if (pushed.startsWith('Saved. ') && pushed.includes('will join this home after they add and verify their email.')) return pushed;
  if (pushed) return pushed;
  const gate = await loadThreadGate(provider.id);
  if (gate.code === 'sign_in' || gate.code === 'claim' || gate.code === 'no_email' || gate.code === 'not_allowed' || gate.code === 'not_synced') {
    return threadNotice(provider.name, gate).text;
  }
  if (gate.member && !resend) return inviteSentence(provider.name, provider.email, { ok: true, status: 'already_member', error: '', account: 'existing' });
  if (gate.emailSent && !resend) return inviteSentence(provider.name, provider.email, { ok: true, status: 'already_sent', error: '', account: 'existing' });
  const meta = readMeta();
  if (!meta?.homeId) return threadNotice(provider.name, { ...EMPTY_GATE, code: 'not_synced' }).text;
  const result = await requestProviderInvite({
    homeId: meta.homeId,
    email: provider.email,
    spId: provider.id,
    resend,
  });
  return inviteSentence(provider.name, provider.email, result);
}

const MESSAGE_RETRY_START_MS = 2_000;
const MESSAGE_RETRY_MAX_MS = 60_000;
const messageRetries = new Map<string, { at: number; waitMs: number; tries: number }>();

export function messageRetryWaitMs(tries: number): number {
  return Math.min(MESSAGE_RETRY_MAX_MS, MESSAGE_RETRY_START_MS * 2 ** Math.max(0, tries - 1));
}

function messageRetryReady(id: string): boolean {
  const retry = messageRetries.get(id);
  return !retry || Date.now() - retry.at >= retry.waitMs;
}

function noteMessageRetry(id: string, failed: boolean) {
  if (!failed) {
    messageRetries.delete(id);
    return;
  }
  const tries = (messageRetries.get(id)?.tries ?? 0) + 1;
  messageRetries.set(id, { at: Date.now(), waitMs: messageRetryWaitMs(tries), tries });
}

function localUpdates(messages: Message[], detail: string): DeliveryUpdate[] {
  return messages
    .filter((message) => !message.id.startsWith('sent-') && message.pending !== false)
    .map((message) => ({ id: message.id, pending: true, sendError: detail }));
}

export async function deliverUnsent(input: {
  provider: Provider;
  messages: Message[];
  resend?: boolean;
}): Promise<{ notice: string; updates: DeliveryUpdate[]; gate: ThreadGate }> {
  const waiting = input.messages.filter((message) => (
    !message.id.startsWith('sent-')
    && !message.id.startsWith('ed-')
    && !message.id.startsWith('ep-')
    && !message.id.startsWith('er-')
    && message.pending !== false
    && messageRetryReady(message.id)
  ));
  if (readMode() !== 'home') return { notice: '', updates: [], gate: { ...EMPTY_GATE, code: 'ok' } };
  let gate = await loadThreadGate(input.provider.id);
  if (gate.code === 'failed' && /not on the server/i.test(gate.emailError) && input.provider.email) {
    const pushed = await ensureProviderOnServer(input.provider);
    if (pushed && !(pushed.startsWith('Saved. ') && pushed.includes('will join this home after they add and verify their email.'))) {
      return { notice: pushed, updates: localUpdates(waiting, pushed), gate };
    }
    gate = await loadThreadGate(input.provider.id);
  }
  if (shouldEmail(gate, input.resend === true)) {
    const pushed = await ensureProviderOnServer(input.provider);
    if (pushed && !(pushed.startsWith('Saved. ') && pushed.includes('will join this home after they add and verify their email.'))) {
      return { notice: pushed, updates: localUpdates(waiting, pushed), gate };
    }
    const meta = readMeta();
    if (!meta?.homeId) {
      const missing = threadNotice(input.provider.name, { ...EMPTY_GATE, code: 'not_synced' });
      return { notice: missing.text, updates: localUpdates(waiting, missing.text), gate: { ...EMPTY_GATE, code: 'not_synced' } };
    }
    const sent = await requestProviderInvite({
      homeId: meta.homeId,
      email: input.provider.email ?? gate.email,
      spId: input.provider.id,
      resend: input.resend === true,
    });
    const sentence = inviteSentence(input.provider.name, input.provider.email || gate.email, sent);
    if (!sent.ok) {
      const next = { ...gate, code: 'invite' as const, email: input.provider.email || gate.email, emailError: sent.error };
      return { notice: sentence, updates: localUpdates(waiting, sentence), gate: next };
    }
    gate = {
      ...gate,
      code: 'ok',
      email: input.provider.email || gate.email,
      emailError: '',
      emailSent: sent.status !== 'already_member',
      member: sent.status === 'already_member' || gate.member,
    };
    const updates: DeliveryUpdate[] = [];
    for (const message of waiting) {
      const outcome = await publishOne({
        id: message.id,
        threadId: message.threadId,
        spId: input.provider.id,
        from: message.from,
        body: message.body,
        kind: message.kind,
        media: message.media,
        proposal: message.proposal,
      });
      noteMessageRetry(message.id, !outcome.stored);
      updates.push({
        id: message.id,
        pending: !outcome.stored,
        sendError: outcome.stored ? '' : outcome.detail,
      });
    }
    const failed = updates.find((row) => row.pending);
    return { notice: failed ? `${sentence} ${failed.sendError}` : sentence, updates, gate };
  }
  if (gate.code !== 'ok') {
    const notice = threadNotice(input.provider.name, gate);
    return { notice: notice.text, updates: localUpdates(waiting, notice.text), gate };
  }
  const updates: DeliveryUpdate[] = [];
  for (const message of waiting) {
    const outcome = await publishOne({
      id: message.id,
      threadId: message.threadId,
      spId: input.provider.id,
      from: message.from,
      body: message.body,
      kind: message.kind,
      media: message.media,
      proposal: message.proposal,
    });
    noteMessageRetry(message.id, !outcome.stored);
    updates.push({
      id: message.id,
      pending: !outcome.stored,
      sendError: outcome.stored ? '' : outcome.detail,
    });
  }
  const failed = updates.find((row) => row.pending);
  const notice = failed
    ? failed.sendError
    : gate.member
      ? ''
      : threadNotice(input.provider.name, gate).text;
  return { notice, updates, gate };
}

export async function saveMessageProposal(messageId: string, proposal: NonNullable<Message['proposal']>): Promise<void> {
  const meta = readMeta();
  if (!meta?.homeId) return;
  const { error } = await supabase.rpc('update_home_message_proposal', {
    p_home_id: meta.homeId,
    p_id: messageId,
    p_proposal: proposal,
  });
  if (error && !/could not find|schema cache|does not exist/i.test(error.message)) {
    throw new Error(error.message);
  }
}

export async function revokeProviderAccess(spId: string): Promise<string | null> {
  const meta = readMeta();
  if (meta?.key) {
    const { error } = await supabase.rpc('remove_provider', { p_key: meta.key, p_sp_id: spId });
    return error ? friendlyHomeError(error.message) : null;
  }
  if (meta?.homeId && isHomeAdminMeta(meta)) {
    const { error } = await supabase.rpc('remove_provider_by_home', { p_home_id: meta.homeId, p_sp_id: spId });
    return error ? friendlyHomeError(error.message) : null;
  }
  return null;
}
