/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InviteHomeScreenClaim, InviteHomeScreenPrompt } from './InviteHomeScreenPrompt';

const iphone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1';

function stubPhoneBrowser(standalone: boolean) {
  Object.defineProperty(window.navigator, 'userAgent', { configurable: true, value: iphone });
  Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: standalone });
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: standalone && query.includes('standalone'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
    onchange: null,
  }));
  Element.prototype.scrollIntoView = vi.fn();
}

describe('InviteHomeScreenPrompt', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps Add to Home Screen steps for a provider and omits the ticket', () => {
    stubPhoneBrowser(false);
    render(<InviteHomeScreenPrompt ticket={false} />);
    expect(screen.getByTestId('invite-homescreen-prompt').textContent).toContain('Add Homebook to your Home Screen');
    expect(screen.queryByTestId('invite-homescreen-ticket')).toBeNull();
    expect(screen.queryByText('Copy ticket')).toBeNull();
    expect(screen.queryByText(/paste/i)).toBeNull();
    expect(screen.queryByText(/Home Screen ticket/i)).toBeNull();
  });

  it('still offers the co-owner Home Screen ticket in a live phone browser', () => {
    stubPhoneBrowser(false);
    render(<InviteHomeScreenPrompt />);
    expect(screen.getByTestId('invite-homescreen-prompt').textContent).toContain('paste the ticket');
    expect(screen.getByText('Preparing the Home Screen ticket.')).toBeTruthy();
  });
});

describe('InviteHomeScreenClaim', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('stays hidden in the phone browser', () => {
    stubPhoneBrowser(false);
    const { container } = render(<InviteHomeScreenClaim />);
    expect(container.innerHTML).toBe('');
    expect(screen.queryByTestId('invite-homescreen-paste')).toBeNull();
  });

  it('shows the paste box only in the installed Home Screen app', () => {
    stubPhoneBrowser(true);
    render(<InviteHomeScreenClaim />);
    expect(screen.getByTestId('invite-homescreen-claim').textContent).toContain('Paste the invite ticket');
    expect(screen.getByTestId('invite-homescreen-paste')).toBeTruthy();
  });
});
