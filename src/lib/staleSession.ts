import { forgetAccountHomesCache } from './account';
import { clearDeviceHome } from './householdCache';
import { supabase } from './supabaseClient';

export interface AuthSessionError {
  message?: string;
  status?: number;
  code?: string | null;
}

/** True when GoTrue says the JWT subject is gone, including a deleted account. */
export function deletedAuthUserError(error: AuthSessionError | null | undefined): boolean {
  if (!error) return false;
  const code = (error.code ?? '').toLowerCase();
  const message = (error.message ?? '').toLowerCase();
  if (code === 'user_not_found') return true;
  if (message.includes('user from sub claim in jwt does not exist')) return true;
  if (message.includes('user_not_found')) return true;
  if (/\buser not found\b/.test(message)) return true;
  return error.status === 403 && (message.includes('does not exist') || message.includes('user not found'));
}

/**
 * Drop a local session whose auth user was deleted. Invite pages must keep working
 * after this, so the sign-out stays local and does not need a live JWT.
 */
export async function clearStaleDeletedUserSession(): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return false;
    const checked = await supabase.auth.getUser();
    if (!checked.error && checked.data.user?.id) return false;
    if (!deletedAuthUserError(checked.error)) return false;
    forgetAccountHomesCache();
    clearDeviceHome();
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    return true;
  } catch (caught) {
    const info = caught && typeof caught === 'object' ? caught as AuthSessionError : { message: caught instanceof Error ? caught.message : '' };
    if (!deletedAuthUserError(info)) return false;
    forgetAccountHomesCache();
    clearDeviceHome();
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    return true;
  }
}
