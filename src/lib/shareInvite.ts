import { isIos, smsHref as smsHrefFor } from './sms';

export type ShareResult = 'shared' | 'copied' | 'sms' | 'whatsapp' | 'email' | 'failed';

export interface SharePayload {
  title: string;
  text: string;
  url: string;
}

export async function shareInvite(payload: SharePayload): Promise<ShareResult> {
  const body = `${payload.text}\n${payload.url}`.trim();
  try {
    const cap = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (cap?.isNativePlatform?.()) {
      const share = await import('@capacitor/share').catch(() => null);
      if (share?.Share) {
        await share.Share.share({ title: payload.title, text: payload.text, url: payload.url, dialogTitle: payload.title });
        return 'shared';
      }
    }
  } catch {
    /* Fall through to the browser share sheet. */
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: payload.title, text: payload.text, url: payload.url });
      return 'shared';
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'AbortError') return 'failed';
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(body);
      return 'copied';
    } catch {
      /* Try the message apps next. */
    }
  }
  return 'failed';
}

export function smsHref(phone: string, text: string, ios = isIos()): string {
  return smsHrefFor(phone, text, ios);
}

export function whatsappHref(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function emailHref(email: string, subject: string, text: string): string {
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
}
