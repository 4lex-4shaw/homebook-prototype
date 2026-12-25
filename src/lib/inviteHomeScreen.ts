import { isInstalledHomebookApp, isPhoneBrowser } from './restoreAccount';

export const HOME_SCREEN_APP_URL = 'https://4lex-4shaw.github.io/homebook-prototype/';

export const HOME_SCREEN_STORAGE_COPY =
  'On iPhone, Safari and the Home Screen app keep separate sign-ins and storage. Accepting the invite in the browser does not update the Homebook app already on the phone. After you add Homebook to the Home Screen, open that icon and paste the ticket below so the same invite access is there.';

export const HOME_SCREEN_ANDROID_COPY =
  'If Homebook is already on your Home Screen, open that icon after you add it. If the home is missing there, paste the ticket below. The Home Screen app and the browser can keep separate sign-ins.';

export const HOME_SCREEN_PROVIDER_IOS_COPY =
  'On iPhone, add Homebook to the Home Screen, then open it from the new icon. This browser already has the invite access.';

export const HOME_SCREEN_PROVIDER_ANDROID_COPY =
  'If you add Homebook to your Home Screen, open it from the new icon. This browser already has the invite access.';

export function inviteHomeScreenStorageCopy(input: { ios: boolean; ticket: boolean }): string {
  if (input.ticket) return input.ios ? HOME_SCREEN_STORAGE_COPY : HOME_SCREEN_ANDROID_COPY;
  return input.ios ? HOME_SCREEN_PROVIDER_IOS_COPY : HOME_SCREEN_PROVIDER_ANDROID_COPY;
}

export function shouldOfferInviteHomeScreenPrompt(input?: {
  standalone?: boolean;
  native?: boolean;
  phone?: boolean;
}): boolean {
  if (isInstalledHomebookApp(input)) return false;
  return input?.phone ?? isPhoneBrowser();
}
