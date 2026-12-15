import { readMeta } from './householdCache';
import { supabase } from './supabaseClient';
import type { Message } from './types';

export async function publishHomeMessage(input: {
  id: string;
  threadId: string;
  spId: string;
  from: Message['from'];
  body: string;
}): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const key = readMeta()?.key;
  if (!data.session || !key) return;
  const { error } = await supabase.rpc('post_home_message', {
    p_key: key,
    p_id: input.id,
    p_thread_id: input.threadId,
    p_sp_id: input.spId,
    p_role: input.from,
    p_body: input.body,
  });
  if (error) return;
}

export async function pullHomeMessages(): Promise<Message[]> {
  const { data } = await supabase.auth.getSession();
  const key = readMeta()?.key;
  if (!data.session || !key) return [];
  const result = await supabase.rpc('list_home_messages', { p_key: key });
  if (result.error || !Array.isArray(result.data)) return [];
  return result.data as Message[];
}

export async function inviteProvider(email: string): Promise<string | null> {
  const key = readMeta()?.key;
  if (!key) return 'Open the home on this phone first.';
  const { error } = await supabase.rpc('invite_provider', { p_key: key, p_email: email });
  return error ? error.message : null;
}
