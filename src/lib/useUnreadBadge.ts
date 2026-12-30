import { useEffect, useState } from 'react';
import { sessionUserId } from './account';
import { MESSAGES_SEEN_EVENT, unreadMessageCount } from './homeMessages';
import { readMeta, readMode } from './householdCache';
import { supabase } from './supabaseClient';
import type { State } from './types';
import { fetchUnreadMessageCount, UNREAD_BADGE_EVENT } from './unreadBadge';

export function useUnreadBadge(state: State, demo: boolean): number {
  const [serverCount, setServerCount] = useState<number | null>(null);
  const [seenTick, setSeenTick] = useState(0);
  const [viewerUserId, setViewerUserId] = useState<string | null>(null);
  const asProvider = state.persona === 'provider';

  useEffect(() => {
    let stop = false;
    void sessionUserId().then((id) => {
      if (!stop) setViewerUserId(id);
    });
    return () => {
      stop = true;
    };
  }, []);

  useEffect(() => {
    const bump = () => setSeenTick((value) => value + 1);
    window.addEventListener(MESSAGES_SEEN_EVENT, bump);
    window.addEventListener(UNREAD_BADGE_EVENT, bump);
    return () => {
      window.removeEventListener(MESSAGES_SEEN_EVENT, bump);
      window.removeEventListener(UNREAD_BADGE_EVENT, bump);
    };
  }, []);

  useEffect(() => {
    if (demo || readMode() !== 'home') {
      setServerCount(null);
      return;
    }
    let stop = false;
    const refresh = () => {
      void fetchUnreadMessageCount(asProvider)
        .then((count) => {
          if (!stop) setServerCount(count);
        })
        .catch(() => {
          if (!stop) setServerCount(null);
        });
    };
    refresh();
    const channel = supabase
      .channel(`unread-badge-${asProvider ? 'provider' : 'owner'}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'household', table: 'home_messages' }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'household', table: 'home_messages' }, refresh)
      .on('postgres_changes', { event: 'INSERT', schema: 'household', table: 'message_reads' }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'household', table: 'message_reads' }, refresh)
      .subscribe();
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    return () => {
      stop = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refresh);
      void supabase.removeChannel(channel);
    };
  }, [asProvider, demo, seenTick, state.persona, readMeta()?.homeId]);

  if (!demo && serverCount != null) return serverCount;
  void seenTick;
  return unreadMessageCount(state, !demo, viewerUserId);
}
