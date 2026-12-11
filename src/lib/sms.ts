import { kindLabel, type Provider } from './types';

/** Letter names that start with a vowel sound: A, E, F, H, I, L, M, N, O, R, S, X. */
const VOWEL_LETTER = /^[AEFHILMNORSX]$/;

export function indefiniteArticle(phrase: string): 'a' | 'an' {
  const word = phrase.trim().split(/\s+/)[0] ?? '';
  if (!word) return 'a';
  if (/^[A-Z0-9]{2,}$/.test(word) && VOWEL_LETTER.test(word[0] ?? '')) return 'an';
  if (/^(?:hour|honest|honor)/i.test(word)) return 'an';
  if (/^(?:uni(?:versity|form|que)|use|user|one|euro)/i.test(word)) return 'a';
  return /^[aeiou]/i.test(word) ? 'an' : 'a';
}

export function confirmationText(input: { name: string; appointment: string; when: string; place?: string; yesUrl?: string }): string {
  const who = input.name.trim() || 'there';
  const appointment = input.appointment.trim() || 'service';
  const place = input.place?.trim() || 'your home';
  const sentence = `Hi ${who}, please confirm ${indefiniteArticle(appointment)} ${appointment} appointment for ${input.when} at ${place}. Reply YES to confirm.`;
  return input.yesUrl ? `${sentence}\n${input.yesUrl}` : sentence;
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
export function textProvider(input: {
  provider?: Provider;
  appointment?: string;
  when: string;
  place?: string;
}): { ok: true } | { ok: false; reason: string } {
  const phone = input.provider?.phone?.trim() ?? '';
  if (!phone) return { ok: false, reason: 'Add their phone number to text them.' };
  const appointment =
    input.appointment?.trim() || input.provider?.service?.trim() || (input.provider ? kindLabel(input.provider.kind) : 'service');
  const href = smsHref(
    phone,
    confirmationText({ name: input.provider?.name ?? '', appointment, when: input.when, place: input.place }),
    isIos(),
  );
  if (!href) return { ok: false, reason: 'That phone number can’t take a text.' };
  if (typeof window !== 'undefined') window.location.href = href;
  return { ok: true };
}
