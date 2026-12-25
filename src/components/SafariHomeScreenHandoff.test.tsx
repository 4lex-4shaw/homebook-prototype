/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SafariHomeScreenHandoff } from './SafariHomeScreenHandoff';
import { AddToHomeScreenGuide } from './AddToHomeScreenGuide';

const IPHONE_CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1';
const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';

describe('SafariHomeScreenHandoff', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows Copy invite link for Safari on a Chrome invite landing', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(
      <SafariHomeScreenHandoff
        phase="pre-accept"
        inviteUrl="https://4lex-4shaw.github.io/homebook-prototype/#/invite/live-token"
        environment={{ userAgent: IPHONE_CHROME, ios: true, standalone: false, native: false }}
      />,
    );
    expect(screen.getByTestId('safari-handoff-pre')).toBeTruthy();
    expect(screen.getByTestId('copy-invite-for-safari').textContent).toBe('Copy invite link for Safari');
    await user.click(screen.getByTestId('copy-invite-for-safari'));
    expect(writeText).toHaveBeenCalledWith('https://4lex-4shaw.github.io/homebook-prototype/#/invite/live-token');
    expect(screen.getByTestId('copy-invite-for-safari').textContent).toBe('Copied!');
  });

  it('copies the clean Homebook URL after signup in Chrome, not the used invite token', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(
      <AddToHomeScreenGuide
        environment={{ standalone: false, native: false, userAgent: IPHONE_CHROME, ios: true }}
      />,
    );
    const guide = screen.getByTestId('add-to-home-screen-guide');
    expect(guide.getAttribute('data-guide-kind')).toBe('ios-browser');
    expect(screen.getByTestId('safari-handoff-post')).toBeTruthy();
    expect(screen.getByTestId('copy-homebook-link').textContent).toBe('Copy Homebook link');
    expect(guide.textContent).toContain('Open Safari');
    expect(guide.textContent).toContain('Sign in');
    expect(guide.textContent).toContain('Add to Home Screen');
    await user.click(screen.getByTestId('copy-homebook-link'));
    expect(writeText).toHaveBeenCalledWith(expect.not.stringContaining('#/invite'));
    expect(screen.getByTestId('copy-homebook-link').textContent).toBe('Copied!');
  });

  it('shows a selectable URL box when the clipboard API is blocked', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => { throw new Error('blocked'); }) },
    });
    render(
      <SafariHomeScreenHandoff
        phase="post-accept"
        inviteUrl="https://4lex-4shaw.github.io/homebook-prototype/#/invite/used-token"
        environment={{ userAgent: IPHONE_CHROME, ios: true, standalone: false, native: false }}
      />,
    );
    await user.click(screen.getByTestId('copy-homebook-link'));
    expect(screen.getByTestId('safari-handoff-url')).toHaveProperty(
      'value',
      'https://4lex-4shaw.github.io/homebook-prototype/',
    );
  });

  it('hides the Safari handoff in iPhone Safari', () => {
    render(
      <SafariHomeScreenHandoff
        phase="pre-accept"
        environment={{ userAgent: IPHONE_SAFARI, ios: true, standalone: false, native: false }}
      />,
    );
    expect(screen.queryByTestId('safari-handoff-pre')).toBeNull();
  });
});
