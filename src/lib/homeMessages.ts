import { readMeta } from './householdCache';
import { friendlyHomeError } from './household';
import { supabase } from './supabaseClient';
import type { Message } from './types';

export type PublishResult = 'sent' | 'skipped' | 'failed';

export interface PulledMessages {
  ok: boolean;
  messages: Message[];
  error: string;
}

export function mergeRemoteMessages(local: Message[], remote: Message[]): Message[] {
  const remoteIds = new Set(remote.map((message) => message.id));
  const unsent = local
    .filter((message) => !remoteIds.has(message.id))
    .map((message) => ({ ...message, pending: true }));
  const delivered = remote.map((message) => ({ ...message, pending: false }));
  return [...delivered, ...unsent].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt) || a.id.localeCompare(b.id));
}

export async function publishHomeMessage(input: {
  id: string;
  threadId: string;
  spId: string;
  from: Message['from'];
  body: string;
}): Promise<PublishResult> {
  const { data } = await supabase.auth.getSession();
  const meta = readMeta();
  if (!data.session || !meta || (!meta.key && !meta.homeId)) return 'skipped';
  const { error } = await supabase.rpc('post_home_message', {
    p_key: meta.key,
    p_id: input.id,
    p_thread_id: input.threadId,
    p_sp_id: input.spId,
    p_role: input.from,
    p_body: input.body,
    p_home_id: meta.homeId,
  });
  return error ? 'failed' : 'sent';
}

export async function pullHomeMessages(): Promise<PulledMessages> {
  const { data } = await supabase.auth.getSession();
  const meta = readMeta();
  if (!data.session || !meta || (!meta.key && !meta.homeId)) return { ok: false, messages: [], error: '' };
  const result = await supabase.rpc('list_home_messages', {
    p_key: meta.key || null,
    p_home_id: meta.homeId,
  });
  if (result.error || !Array.isArray(result.data)) {
    return { ok: false, messages: [], error: result.error ? friendlyHomeError(result.error.message) : 'Could not load messages.' };
  }
  return { ok: true, messages: result.data as Message[], error: '' };
}

export interface InviteResult {
  ok: true;
  status: 'invited' | 'already_invited' | 'already_member';
}

export async function inviteProvider(email: string, spId: string): Promise<InviteResult | { ok: false; message: string }> {
  const key = readMeta()?.key;
  if (!key) return { ok: false, message: 'Open the home on this phone first.' };
  const { data, error } = await supabase.rpc('invite_provider', { p_key: key, p_email: email, p_sp_id: spId });
  if (error) return { ok: false, message: friendlyHomeError(error.message) };
  const status = data && typeof data === 'object' && 'status' in data ? String((data as { status: string }).status) : '';
  if (status === 'already_member' || status === 'already_invited' || status === 'invited') {
    return { ok: true, status };
  }
  return { ok: true, status: 'invited' };
}

export function inviteNotice(email: string, status: InviteResult['status']): string {
  if (status === 'already_member') return `${email} is already on this home. No email was sent.`;
  if (status === 'already_invited') return `An invite for ${email} is already waiting. Homebook did not send an email.`;
  return `Saved an invite for ${email}. Homebook did not email them. They see this home the next time they sign in with that address.`;
}

export async function revokeProviderAccess(spId: string): Promise<string | null> {
  const key = readMeta()?.key;
  if (!key) return null;
  const { error } = await supabase.rpc('remove_provider', { p_key: key, p_sp_id: spId });
  return error ? friendlyHomeError(error.message) : null;
}
