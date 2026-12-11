import type { Provider } from './types';

export function confirmationText(input: { name: string; when: string; place?: string }): string {
  const first = input.name.trim().split(/\s+/)[0] || 'there';
  const place = input.place?.trim() ? ` at ${input.place.trim()}` : '';
  return `Hi ${first}, please confirm ${input.when}${place}. Reply yes if that time works.`;
}

export function smsHref(phone: string, body: string, ios = false): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return '';
  const encoded = encodeURIComponent(body);
  return ios ? `sms:${digits}&body=${encoded}` : `sms:${digits}?body=${encoded}`;
}

export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Opens the phone’s Messages app with the confirmation ready to send. */
export function textProvider(input: { provider?: Provider; when: string; place?: string }): { ok: true } | { ok: false; reason: string } {
  const phone = input.provider?.phone?.trim() ?? '';
  if (!phone) return { ok: false, reason: 'Add their phone number to text them.' };
  const href = smsHref(phone, confirmationText({ name: input.provider?.name ?? '', when: input.when, place: input.place }), isIos());
  if (!href) return { ok: false, reason: 'That phone number can’t take a text.' };
  if (typeof window !== 'undefined') window.location.href = href;
  return { ok: true };
}
