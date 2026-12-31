/** Destination for a Send SMS hook payload. sms.phone is the number the code is for. */
export function smsHookDestination(event: {
  user?: { phone?: string | null } | null;
  sms?: { phone?: string | null; otp?: string | null } | null;
}): string {
  const raw = String(event.sms?.phone ?? '').trim() || String(event.user?.phone ?? '').trim();
  if (!raw) return '';
  return raw.startsWith('+') ? raw : `+${raw.replace(/^\+/, '')}`;
}

export function smsHookOtp(event: { sms?: { otp?: string | null } | null }): string {
  return String(event.sms?.otp ?? '').trim();
}

/** Auth currently omits channel from the Send SMS hook. Read it if a later Auth release adds it. */
export function smsHookChannel(event: {
  sms?: { channel?: string | null } | null;
  channel?: string | null;
}): 'sms' | 'whatsapp' | '' {
  const raw = String(event.sms?.channel ?? event.channel ?? '').trim().toLowerCase();
  if (raw === 'whatsapp' || raw === 'sms') return raw;
  return '';
}
