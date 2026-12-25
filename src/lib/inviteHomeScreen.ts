import { isInstalledHomebookApp, isPhoneBrowser } from './restoreAccount';
import {
  HOME_SCREEN_SIGN_IN_CLAIM_COPY,
  HOME_SCREEN_SIGN_IN_PROMPT_COPY,
} from './restoreHoldCopy';

export const HOME_SCREEN_APP_URL = 'https://4lex-4shaw.github.io/homebook-prototype/';

export const HOME_SCREEN_STORAGE_COPY =
  'On iPhone, Safari and the Home Screen app keep separate sign-ins and storage. Accepting the invite in Safari does not sign in the Home Screen icon. Copy the Home Screen sign-in code before you open that icon, or sign in with your email after you open it.';

export const HOME_SCREEN_ANDROID_COPY =
  'If Homebook is already on your Home Screen, open that icon after you add it. If the home is missing there, paste the sign-in code below or sign in with your email. The Home Screen app and the browser can keep separate sign-ins.';

export const HOME_SCREEN_PROMPT_COPY = HOME_SCREEN_SIGN_IN_PROMPT_COPY;
export const HOME_SCREEN_CLAIM_COPY = HOME_SCREEN_SIGN_IN_CLAIM_COPY;

export function shouldOfferInviteHomeScreenPrompt(input?: {
  standalone?: boolean;
  native?: boolean;
  phone?: boolean;
}): boolean {
  if (isInstalledHomebookApp(input)) return false;
  return input?.phone ?? isPhoneBrowser();
}
