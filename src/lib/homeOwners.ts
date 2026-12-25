import { mergeAllOwners, type CoOwnerInvite } from './coOwner';
import { readMeta } from './householdCache';
import { listLiveCoOwners, sessionUserId } from './inviteRemote';
import { listHomeMembers } from './joinHome';
import { supabase } from './supabaseClient';

export const HOME_OWNERS_CHANGED_EVENT = 'homebook:owners-changed';

export function notifyHomeOwnersChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(HOME_OWNERS_CHANGED_EVENT));
}

export async function loadLiveHomeOwners(input?: { phone?: string; name?: string; email?: string }): Promise<CoOwnerInvite[]> {
  const homeId = readMeta()?.homeId ?? '';
  const [coOwners, members, userId] = await Promise.all([
    listLiveCoOwners(),
    homeId ? listHomeMembers(homeId).catch(() => []) : Promise.resolve([]),
    sessionUserId().catch(() => ''),
  ]);
  return mergeAllOwners(coOwners, members, {
    userId,
    name: input?.name,
    email: input?.email,
    phone: input?.phone,
  });
}

export function watchHomeOwnerMemberships(homeId: string, onChange: () => void): () => void {
  if (!homeId) return () => undefined;
  const channel = supabase
    .channel(`home-owners-${homeId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'household', table: 'memberships', filter: `home_id=eq.${homeId}` },
      () => onChange(),
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

export function watchForeground(onVisible: () => void): () => void {
  const onFocus = () => onVisible();
  const onVisibility = () => {
    if (document.visibilityState === 'visible') onVisible();
  };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
