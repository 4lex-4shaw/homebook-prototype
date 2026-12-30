import { isNativePlatform } from './native/platform';
import { emailHref, whatsappHref } from './shareInvite';
import type { InviteChannel } from './inviteContact';

export type InviteHandoffResult = 'opened' | 'blocked';

export interface InviteHandoff {
  reserved: Window | null;
  native: boolean;
}

export function inviteShareBody(text: string, url: string): string {
  return `${text}\n${url}`.trim();
}

export function inviteChannelHref(input: {
  channel: InviteChannel;
  contact: string;
  subject: string;
  text: string;
  url: string;
}): string {
  const body = inviteShareBody(input.text, input.url);
  return input.channel === 'email'
    ? emailHref(input.contact.trim(), input.subject, body)
    : whatsappHref(input.contact, body);
}

function writePlaceholder(popup: Window, channel: InviteChannel): void {
  try {
    popup.document.open();
    popup.document.write(
      `<!doctype html><title>Homebook invite</title><p>${channel === 'email' ? 'Opening Mail…' : channel === 'qr' ? 'Preparing QR…' : 'Opening WhatsApp…'}</p>`,
    );
    popup.document.close();
  } catch {
    /* The reserved window can still be navigated even if we cannot write into it. */
  }
}

/** Call synchronously from the invite click so the browser still treats this as a user gesture. */
export function beginInviteHandoff(channel: InviteChannel): InviteHandoff {
  const native = isNativePlatform();
  if (channel === 'qr' || channel === 'link' || native || typeof window === 'undefined' || typeof window.open !== 'function') {
    return { reserved: null, native };
  }
  try {
    const reserved = window.open('about:blank', '_blank');
    if (reserved) writePlaceholder(reserved, channel);
    return { reserved, native: false };
  } catch {
    return { reserved: null, native: false };
  }
}

export function cancelInviteHandoff(handoff: InviteHandoff | null | undefined): void {
  try {
    handoff?.reserved?.close();
  } catch {
    /* Ignore a window the browser already closed. */
  }
}

function clickHref(href: string, target: string): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const link = document.createElement('a');
    link.href = href;
    link.target = target;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return true;
  } catch {
    return false;
  }
}

function assignReserved(reserved: Window, href: string): boolean {
  try {
    reserved.location.href = href;
    reserved.focus?.();
    return true;
  } catch {
    return false;
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** True when the reserved window left the blank placeholder. Cross-origin WhatsApp pages cannot be read, which still means navigation happened. */
export function reservedWindowOpened(reserved: Window, href: string): boolean {
  try {
    if (reserved.closed) return false;
    const current = String(reserved.location.href || '');
    if (!current || current === 'about:blank') return false;
    if (href.startsWith('mailto:')) return current.startsWith('mailto:');
    return true;
  } catch {
    return true;
  }
}

async function confirmOpened(reserved: Window, href: string, timeoutMs = 2000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (reserved.closed) return false;
    if (reservedWindowOpened(reserved, href)) return true;
    await wait(100);
  }
  return !reserved.closed && reservedWindowOpened(reserved, href);
}

/**
 * Opens WhatsApp (wa.me) or Mail (mailto) for the invite.
 * Native apps hand the URL to the OS. Browsers use the window reserved on click.
 */
export async function finishInviteHandoff(handoff: InviteHandoff, href: string): Promise<InviteHandoffResult> {
  if (!href) {
    cancelInviteHandoff(handoff);
    return 'blocked';
  }

  if (handoff.native) {
    try {
      const opened = window.open(href, '_blank');
      if (opened) return 'opened';
    } catch {
      /* Fall through to a same-window handoff the OS can intercept. */
    }
    try {
      window.location.href = href;
      return 'opened';
    } catch {
      return clickHref(href, '_blank') ? 'opened' : 'blocked';
    }
  }

  if (handoff.reserved && !handoff.reserved.closed && assignReserved(handoff.reserved, href)) {
    if (await confirmOpened(handoff.reserved, href)) return 'opened';
    cancelInviteHandoff(handoff);
  }

  try {
    const opened = window.open(href, '_blank');
    if (opened && await confirmOpened(opened, href)) return 'opened';
    if (opened && !href.startsWith('https://wa.me/')) {
      try {
        opened.close();
      } catch {
        /* Ignore a window the browser already closed. */
      }
    }
  } catch {
    /* Try an anchor click next. */
  }

  if (href.startsWith('mailto:')) {
    clickHref(href, '_self');
  }

  cancelInviteHandoff(handoff);
  return 'blocked';
}
