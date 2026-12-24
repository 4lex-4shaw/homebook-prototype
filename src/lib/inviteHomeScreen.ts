import { isIosDevice } from './install';
import { isInstalledHomebookApp, isPhoneBrowser } from './restoreAccount';
import { supabase } from './supabaseClient';

export const HOME_SCREEN_ANDROID_COPY = 'The icon uses the same sign-in as this browser.';

export function shouldOfferInviteHomeScreenPrompt(input?: {
  standalone?: boolean;
  native?: boolean;
  phone?: boolean;
}): boolean {
  if (isInstalledHomebookApp(input)) return false;
  return input?.phone ?? isPhoneBrowser();
}

/**
 * On iPhone an icon never sees the browser's sign-in, and a co-owner invite opens once.
 * The invite has to be opened from the icon, so the browser shows how to add it first.
 */
export function inviteStartsOnHomeScreen(input?: {
  standalone?: boolean;
  native?: boolean;
  ios?: boolean;
}): boolean {
  if (isInstalledHomebookApp(input)) return false;
  return input?.ios ?? isIosDevice();
}

/** With no manifest, iPhone saves the page's own address, so the icon opens this invite. index.html covers a fresh load. */
export function keepInviteAddressOnIcon(): void {
  if (!inviteStartsOnHomeScreen()) return;
  document.querySelector('link[rel="manifest"]')?.remove();
}

/** A one-time invite for the account already signed in here, so its Home Screen icon gets its own sign-in. */
export async function createOwnHomeScreenInvite(homeId: string, name: string): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const email = data.session?.user.email ?? '';
  if (!homeId || !email) throw new Error('Sign in to this home first.');
  const created = await supabase.rpc('invite_co_owner', { p_home_id: homeId, p_email: email, p_name: name });
  if (created.error) throw new Error(created.error.message);
  const token = (created.data as { token?: unknown } | null)?.token;
  if (typeof token !== 'string' || !token) throw new Error('The Home Screen link could not be made. Try again.');
  return token;
}
