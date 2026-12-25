import { isNativePlatform } from './native/platform';
import {
  canInstallPrompt,
  iosBrowser,
  isAndroidDevice,
  isIosDevice,
  isStandaloneApp,
  type IosBrowser,
} from './install';

export type HomeScreenGuideKind =
  | 'hidden'
  | 'ios-safari'
  | 'ios-in-app'
  | 'ios-browser'
  | 'android'
  | 'desktop';

export interface HomeScreenGuide {
  kind: HomeScreenGuideKind;
  title: string;
  note: string;
  steps: string[];
  canPrompt: boolean;
}

export interface HomeScreenGuideInput {
  standalone?: boolean;
  native?: boolean;
  userAgent?: string;
  ios?: boolean;
  android?: boolean;
  canPrompt?: boolean;
  iosBrowser?: IosBrowser;
}

const IOS_SAFARI_STEPS = [
  'Tap the Share button at the bottom of Safari. If Share is beside the address bar, tap that instead.',
  'Scroll down and tap Add to Home Screen.',
  'Tap Add.',
];

const ANDROID_STEPS = [
  'Tap the browser menu.',
  'Tap Add to Home screen, or Install app.',
  'Open Homebook from the new icon.',
];

/** Platform-aware Add to Home Screen copy for an invite-accepted success screen. */
export function resolveHomeScreenGuide(input: HomeScreenGuideInput = {}): HomeScreenGuide {
  const userAgent = input.userAgent ?? (typeof navigator === 'undefined' ? '' : navigator.userAgent);
  const standalone = input.standalone ?? (typeof window === 'undefined' ? false : isStandaloneApp());
  const native = input.native ?? isNativePlatform();
  const ios = input.ios ?? isIosDevice(userAgent);
  const android = input.android ?? isAndroidDevice(userAgent);
  const canPrompt = input.canPrompt ?? canInstallPrompt();
  const browser = input.iosBrowser ?? iosBrowser(userAgent);

  if (standalone || native) {
    return { kind: 'hidden', title: '', note: '', steps: [], canPrompt: false };
  }

  if (ios && browser === 'in-app') {
    return {
      kind: 'ios-in-app',
      title: 'Add Homebook to your Home Screen',
      note: 'This page is open inside another app. Copy the Homebook link, open Safari, sign in, then add the icon from Safari.',
      steps: [
        'Tap Copy Homebook link below.',
        'Open Safari and paste the link into the address bar.',
        'Sign in with the phone number or email you just registered.',
        'Tap the Share button at the bottom of Safari, then Add to Home Screen, then Add.',
      ],
      canPrompt: false,
    };
  }

  if (ios && browser !== 'safari') {
    const name = browser === 'chrome' ? 'Chrome' : browser === 'firefox' ? 'Firefox' : browser === 'edge' ? 'Edge' : browser === 'opera' ? 'Opera' : 'DuckDuckGo';
    return {
      kind: 'ios-browser',
      title: 'Add Homebook to your Home Screen',
      note: `This invite is open in ${name}. On iPhone, add Homebook to the Home Screen from Safari.`,
      steps: [
        'Tap Copy Homebook link below.',
        'Open Safari and paste the link into the address bar.',
        'Sign in with the phone number or email you just registered.',
        'Tap the Share button at the bottom of Safari, then Add to Home Screen, then Add.',
      ],
      canPrompt: false,
    };
  }

  if (ios) {
    return {
      kind: 'ios-safari',
      title: 'Add Homebook to your Home Screen',
      note: 'Add the icon so this invite opens from your Home Screen, not only in this browser tab.',
      steps: IOS_SAFARI_STEPS,
      canPrompt: false,
    };
  }

  if (android) {
    return {
      kind: 'android',
      title: 'Add Homebook to your Home Screen',
      note: canPrompt
        ? 'Install Homebook with one tap, or use the browser menu if the button is unavailable.'
        : 'Use the browser menu to add Homebook to your Home Screen.',
      steps: ANDROID_STEPS,
      canPrompt,
    };
  }

  return {
    kind: 'desktop',
    title: 'Add Homebook to your Home Screen',
    note: 'On a phone, open this invite and add Homebook to the Home Screen so it opens from the icon.',
    steps: [
      'On iPhone, open the invite in Safari, tap Share, then Add to Home Screen, then Add.',
      'On Android, open the browser menu and tap Add to Home screen or Install app.',
    ],
    canPrompt: false,
  };
}
