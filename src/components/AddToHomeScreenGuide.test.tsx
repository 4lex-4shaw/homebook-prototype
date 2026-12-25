/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AddToHomeScreenGuide } from './AddToHomeScreenGuide';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
const IPHONE_WHATSAPP =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/24.1.1';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36';

describe('AddToHomeScreenGuide', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows iPhone Safari Share steps', () => {
    render(<AddToHomeScreenGuide environment={{ standalone: false, native: false, userAgent: IPHONE_SAFARI, ios: true }} />);
    const guide = screen.getByTestId('add-to-home-screen-guide');
    expect(guide.getAttribute('data-guide-kind')).toBe('ios-safari');
    expect(guide.textContent).toContain('Share button at the bottom');
    expect(guide.textContent).toContain('Add to Home Screen');
    expect(guide.textContent).toContain('Tap Add');
  });

  it('tells an iPhone in-app browser to open Safari first', () => {
    render(<AddToHomeScreenGuide environment={{ standalone: false, native: false, userAgent: IPHONE_WHATSAPP, ios: true }} />);
    const guide = screen.getByTestId('add-to-home-screen-guide');
    expect(guide.getAttribute('data-guide-kind')).toBe('ios-in-app');
    expect(guide.textContent).toContain('Open Safari');
    expect(guide.textContent).toContain('Copy Homebook link');
    expect(guide.textContent).toContain('Add to Home Screen');
  });

  it('offers Install Homebook on Android when the browser can prompt', () => {
    render(<AddToHomeScreenGuide environment={{
      standalone: false,
      native: false,
      userAgent: ANDROID_CHROME,
      ios: false,
      android: true,
      canPrompt: true,
    }} />);
    expect(screen.getByTestId('install-homebook')).toBeTruthy();
    expect(screen.getByTestId('add-to-home-screen-guide').textContent).toContain('Add to Home screen');
  });

  it('hides the guide in standalone PWA mode', () => {
    render(<AddToHomeScreenGuide environment={{ standalone: true, native: false, userAgent: IPHONE_SAFARI, ios: true }} />);
    expect(screen.queryByTestId('add-to-home-screen-guide')).toBeNull();
  });
});
