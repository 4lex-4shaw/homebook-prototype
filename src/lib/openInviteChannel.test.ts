import { afterEach, describe, expect, it, vi } from 'vitest';
import { beginInviteHandoff, cancelInviteHandoff, finishInviteHandoff, inviteChannelHref, reservedWindowOpened } from './openInviteChannel';

function fakePopup() {
  return {
    closed: false,
    location: { href: 'about:blank' },
    document: {
      open: vi.fn(),
      write: vi.fn(),
      close: vi.fn(),
    },
    focus: vi.fn(),
    close: vi.fn(),
  };
}

describe('invite channel handoff', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('builds WhatsApp and Mail links from the invite text and URL', () => {
    expect(inviteChannelHref({
      channel: 'whatsapp',
      contact: '9175550199',
      subject: 'Homebook invite',
      text: 'Alex invited you.',
      url: 'https://example.test/#/invite/tok',
    })).toBe('https://wa.me/19175550199?text=Alex%20invited%20you.%0Ahttps%3A%2F%2Fexample.test%2F%23%2Finvite%2Ftok');
    expect(inviteChannelHref({
      channel: 'email',
      contact: 'riley@example.com',
      subject: 'Homebook invite',
      text: 'Alex invited you.',
      url: 'https://example.test/#/invite/tok',
    })).toContain('mailto:riley%40example.com?subject=Homebook%20invite');
  });

  it('reserves a window on click and navigates it to WhatsApp after the invite exists', async () => {
    const popup = fakePopup();
    const open = vi.fn(() => popup);
    vi.stubGlobal('window', { open, Capacitor: undefined });
    const handoff = beginInviteHandoff('whatsapp');
    expect(open).toHaveBeenCalledWith('about:blank', '_blank');
    await expect(finishInviteHandoff(handoff, 'https://wa.me/19175550199?text=Hi')).resolves.toBe('opened');
    expect(popup.location.href).toBe('https://wa.me/19175550199?text=Hi');
  });

  it('keeps waiting while WhatsApp is still leaving the blank placeholder', async () => {
    const popup = fakePopup();
    let reads = 0;
    Object.defineProperty(popup.location, 'href', {
      configurable: true,
      get: () => {
        reads += 1;
        return reads < 4 ? 'about:blank' : 'https://wa.me/19175550199?text=Hi';
      },
      set: () => undefined,
    });
    vi.stubGlobal('window', { open: vi.fn(() => popup), Capacitor: undefined });
    const handoff = { reserved: popup as unknown as Window, native: false };
    await expect(finishInviteHandoff(handoff, 'https://wa.me/19175550199?text=Hi')).resolves.toBe('opened');
    expect(popup.close).not.toHaveBeenCalled();
  });

  it('does not claim Mail opened when the reserved window stays blank', async () => {
    const popup = fakePopup();
    Object.defineProperty(popup.location, 'href', {
      configurable: true,
      get: () => 'about:blank',
      set: () => undefined,
    });
    vi.stubGlobal('window', { open: vi.fn(() => popup), Capacitor: undefined });
    vi.stubGlobal('document', undefined);
    const handoff = { reserved: popup as unknown as Window, native: false };
    await expect(finishInviteHandoff(handoff, 'mailto:riley@example.com')).resolves.toBe('blocked');
    expect(reservedWindowOpened(popup as unknown as Window, 'mailto:riley@example.com')).toBe(false);
  });

  it('reports blocked when the browser will not open WhatsApp', async () => {
    vi.stubGlobal('window', { open: vi.fn(() => null), Capacitor: undefined });
    vi.stubGlobal('document', undefined);
    const handoff = beginInviteHandoff('whatsapp');
    expect(handoff.reserved).toBeNull();
    await expect(finishInviteHandoff(handoff, 'https://wa.me/19175550199?text=Hi')).resolves.toBe('blocked');
  });

  it('closes a reserved window when the invite cannot be created', () => {
    const popup = fakePopup();
    cancelInviteHandoff({ reserved: popup as unknown as Window, native: false });
    expect(popup.close).toHaveBeenCalled();
  });
});
