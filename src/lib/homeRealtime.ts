import { supabase } from './supabaseClient';

export interface HomeTableWatch {
  table: string;
  filter?: string;
  event?: '*' | 'INSERT' | 'UPDATE' | 'DELETE';
}

export interface HomeChannelHandle {
  unsubscribe: () => void;
}

/** Subscribe to household table changes and tear the channel down on unmount or home switch. */
export function watchHomeTables(
  channelName: string,
  watches: HomeTableWatch[],
  onChange: () => void,
): HomeChannelHandle {
  if (!channelName || watches.length === 0) {
    return { unsubscribe: () => undefined };
  }
  let channel = supabase.channel(channelName);
  for (const watch of watches) {
    channel = watch.filter
      ? channel.on(
        'postgres_changes',
        { event: '*', schema: 'household', table: watch.table, filter: watch.filter },
        () => onChange(),
      )
      : channel.on(
        'postgres_changes',
        { event: '*', schema: 'household', table: watch.table },
        () => onChange(),
      );
  }
  channel.subscribe();
  return {
    unsubscribe: () => {
      void supabase.removeChannel(channel);
    },
  };
}

export function homeIdFilter(homeId: string): string {
  return `home_id=eq.${homeId}`;
}
