export type InviteChannel = 'email' | 'whatsapp' | 'qr' | 'link';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;

export function inviteEmailProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Add their email.';
  const digits = trimmed.replace(/\D/g, '');
  if (!trimmed.includes('@') && digits.length >= 7) return 'Enter an email address, not a phone number.';
  if (!EMAIL_RE.test(trimmed)) return 'That email doesn’t look right.';
  return null;
}

export function invitePhoneProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Add their phone number.';
  if (trimmed.includes('@')) return 'Enter a phone number, not an email.';
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return 'That phone number doesn’t look right.';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10) return 'That phone number looks short. Use 10 to 15 digits.';
  if (digits.length > 15) return 'That phone number looks too long. Use 10 to 15 digits.';
  if (trimmed.startsWith('+') && !/^\+[1-9]\d{9,14}$/.test(`+${digits}`)) {
    return 'That phone number doesn’t look right.';
  }
  return null;
}

export function inviteContactProblem(channel: InviteChannel, value: string): string | null {
  if (channel === 'qr' || channel === 'link') return null;
  return channel === 'email' ? inviteEmailProblem(value) : invitePhoneProblem(value);
}

export function inviteChannelFor(contact: string): InviteChannel {
  if (contact.startsWith('qr-')) return 'qr';
  if (contact.startsWith('link-')) return 'link';
  return contact.includes('@') ? 'email' : 'whatsapp';
}

/** Unique contact for a QR invite that has no phone or email. The live co-owner RPC requires a non-empty contact. */
export function qrInviteContact(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `qr-${[...bytes].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

export function linkInviteContact(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `link-${[...bytes].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

export function openInviteContact(contact: string): boolean {
  return contact.startsWith('qr-') || contact.startsWith('link-');
}

export function inviteChannelBody(channel: InviteChannel, contact: string): 'email' | 'whatsapp' | 'qr' {
  if (channel === 'qr' || channel === 'link' || openInviteContact(contact)) return 'qr';
  return contact.includes('@') ? 'email' : 'whatsapp';
}
