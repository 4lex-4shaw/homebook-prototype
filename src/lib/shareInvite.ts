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

/** E.164 digits without the leading +, so wa.me opens that exact chat on iPhone. */
export function whatsappDigits(phone: string): string {
  const trimmed = phone.trim();
  const hadPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  if (hadPlus) return digits;
  if (digits.length === 10) return `1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return digits;
  return digits;
}

export function whatsappHref(phone: string, text: string): string {
  return `https://wa.me/${whatsappDigits(phone)}?text=${encodeURIComponent(text)}`;
}

export function emailHref(email: string, subject: string, text: string): string {
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
}
