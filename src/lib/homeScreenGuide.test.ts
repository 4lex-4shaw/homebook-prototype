import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { iosBrowser } from './install';
import { resolveHomeScreenGuide } from './homeScreenGuide';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
const IPHONE_WHATSAPP =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/24.1.1';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36';
const DESKTOP_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Safari/537.36';

describe('invite Home Screen guide', () => {
  it('hides install steps once Homebook is already running as the installed app', () => {
    expect(resolveHomeScreenGuide({ standalone: true, userAgent: IPHONE_SAFARI }).kind).toBe('hidden');
    expect(resolveHomeScreenGuide({ native: true, userAgent: ANDROID_CHROME }).kind).toBe('hidden');
  });

  it('tells iPhone Safari to use Share, Add to Home Screen, then Add', () => {
    const guide = resolveHomeScreenGuide({ standalone: false, native: false, userAgent: IPHONE_SAFARI, ios: true });
    expect(guide.kind).toBe('ios-safari');
    expect(guide.steps.join(' ')).toContain('Share button at the bottom');
    expect(guide.steps.join(' ')).toContain('Add to Home Screen');
    expect(guide.steps.join(' ')).toContain('Tap Add');
  });

  it('sends an iPhone in-app browser to Safari before the Home Screen steps', () => {
    expect(iosBrowser(IPHONE_WHATSAPP)).toBe('in-app');
    const guide = resolveHomeScreenGuide({ standalone: false, native: false, userAgent: IPHONE_WHATSAPP, ios: true });
    expect(guide.kind).toBe('ios-in-app');
    expect(guide.steps.join(' ')).toContain('Open Safari');
    expect(guide.steps.join(' ')).toContain('Copy Homebook link');
    expect(guide.steps.join(' ')).toContain('Add to Home Screen');
  });

  it('sends iPhone Chrome through the Safari Home Screen path after signup', () => {
    const chrome =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1';
    expect(iosBrowser(chrome)).toBe('chrome');
    const guide = resolveHomeScreenGuide({ standalone: false, native: false, userAgent: chrome, ios: true });
    expect(guide.kind).toBe('ios-browser');
    expect(guide.note).toContain('Chrome');
    expect(guide.steps.join(' ')).toContain('Copy Homebook link');
    expect(guide.steps.join(' ')).toContain('Open Safari');
  });

  it('offers a one-tap Android install when the browser can prompt, plus menu steps', () => {
    const prompt = resolveHomeScreenGuide({
      standalone: false,
      native: false,
      userAgent: ANDROID_CHROME,
      ios: false,
      android: true,
      canPrompt: true,
    });
    expect(prompt.kind).toBe('android');
    expect(prompt.canPrompt).toBe(true);
    expect(prompt.steps.join(' ')).toContain('Add to Home screen');
    const fallback = resolveHomeScreenGuide({
      standalone: false,
      native: false,
      userAgent: ANDROID_CHROME,
      ios: false,
      android: true,
      canPrompt: false,
    });
    expect(fallback.canPrompt).toBe(false);
    expect(fallback.steps.join(' ')).toContain('Install app');
  });

  it('keeps a short desktop fallback instead of phone-only clutter', () => {
    const guide = resolveHomeScreenGuide({ standalone: false, native: false, userAgent: DESKTOP_CHROME, ios: false, android: false });
    expect(guide.kind).toBe('desktop');
    expect(guide.note).toContain('On a phone');
  });

  it('keeps every invite success surface on the shared guide and a Continue action', () => {
    const invite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
    const capture = readFileSync(new URL('../pages/providerInviteCapture.tsx', import.meta.url), 'utf8');
    const password = readFileSync(new URL('../pages/onboarding.tsx', import.meta.url), 'utf8');
    const success = readFileSync(new URL('../components/InviteJoinedSuccess.tsx', import.meta.url), 'utf8');
    expect(success).toContain('AddToHomeScreenGuide');
    expect(success).toContain('Continue to Homebook');
    expect(invite).toContain('InviteJoinedSuccess');
    expect(invite).toContain('AddToHomeScreenGuide');
    expect(invite).toContain('SafariHomeScreenHandoff');
    expect(invite).toContain('setJoinedHome(true)');
    expect(capture).toContain('AddToHomeScreenGuide');
    expect(capture).toContain('SafariHomeScreenHandoff');
    expect(capture).toContain('provider-invite-joined');
    expect(password).toContain('InviteJoinedSuccess');
  });
});
