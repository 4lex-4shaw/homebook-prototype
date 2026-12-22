export type InviteChannel = 'email' | 'whatsapp';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  return channel === 'email' ? inviteEmailProblem(value) : invitePhoneProblem(value);
}

export function inviteChannelFor(contact: string): InviteChannel {
  return contact.includes('@') ? 'email' : 'whatsapp';
}
