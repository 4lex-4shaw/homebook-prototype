import { readMode } from './householdCache';
import { supabase } from './supabaseClient';

export const UNREAD_BADGE_EVENT = 'homebook:unread-badge';

export function unreadBadgeCount(value: unknown): number {
  const count = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.floor(count);
}

export async function fetchUnreadMessageCount(asProvider: boolean): Promise<number> {
  if (readMode() !== 'home') return 0;
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) return 0;
  const { data, error } = await supabase.rpc('my_unread_message_count', {
    p_as_provider: asProvider,
  });
  if (error) throw new Error(error.message);
  return unreadBadgeCount(data);
}

export function notifyUnreadBadgeChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(UNREAD_BADGE_EVENT));
}
