import { describe, expect, it } from 'vitest';
import { iosBrowser, iosInstallGuide, installMode } from './install';

describe('install mode', () => {
  it('hides the install step once the app is on the home screen', () => {
    expect(installMode({ standalone: true, ios: true, canPrompt: false })).toBe('installed');
  });

  it('uses the browser install prompt when the phone offers one', () => {
    expect(installMode({ standalone: false, ios: false, canPrompt: true })).toBe('prompt');
  });

  it('uses the iPhone share steps when Safari will not install on its own', () => {
    expect(installMode({ standalone: false, ios: true, canPrompt: false })).toBe('ios');
    expect(installMode({ standalone: false, ios: false, canPrompt: false })).toBe('manual');
  });

});

describe('iPhone install guide', () => {
  it('tells Safari to use its own menu, where Add to Home Screen actually appears', () => {
    const guide = iosInstallGuide('safari');
    expect(guide.showSafariBar).toBe(true);
    expect(guide.note).toContain("Safari's menu");
    expect(guide.steps.join(' ')).toContain('Add to Home Screen');
    expect(guide.steps.join(' ')).toContain('Edit Actions');
    expect(guide.steps.join(' ')).toContain('Open as Web App');
    expect(guide.steps.join(' ')).not.toContain('share sheet');
  });

  it('recognizes Safari, other browsers, and in-app viewers', () => {
    expect(iosBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1')).toBe('safari');
    expect(iosBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1')).toBe('chrome');
    expect(iosBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/120.0 Mobile/15E148 Safari/605.1.15')).toBe('firefox');
    expect(iosBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/120.0 Mobile/15E148 Safari/605.1.15')).toBe('edge');
    expect(iosBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 OPiOS/24.0.0')).toBe('opera');
    expect(iosBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 DuckDuckGo/7 Safari/605.1.15')).toBe('duckduckgo');
    expect(iosBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 312.0.0.0.0')).toBe('in-app');
    expect(iosBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/24.1.1')).toBe('in-app');
    expect(iosBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Messenger/24.0.0')).toBe('in-app');
  });

  it('sends an in-app page to Safari before the home screen steps', () => {
    const guide = iosInstallGuide('in-app');
    expect(guide.steps[0]).toContain('Open in Safari');
    expect(iosInstallGuide('chrome').steps[0]).toContain('Safari');
  });
});
