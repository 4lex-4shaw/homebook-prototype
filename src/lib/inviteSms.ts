export function whatsappInviteNotice(phone: string): string {
  return `The invite was not sent. WhatsApp did not open. Tap WhatsApp below to send it to ${phone.trim()}.`;
}

export function whatsappOpenedNotice(phone: string): string {
  return `WhatsApp opened. Send the message there to deliver the invite to ${phone.trim()}.`;
}

export function emailSentNotice(email: string): string {
  return `Email sent to ${email.trim()}`;
}

export function emailOpenedNotice(email: string): string {
  return `Mail opened. Send the message there to deliver the invite to ${email.trim()}.`;
}

export function emailBlockedNotice(email: string, emailError = ''): string {
  const error = emailError.trim();
  if (error) return `Invite saved. Email did not send: ${error}. Tap Open in Mail to send it to ${email.trim()}.`;
  return `The invite was not sent. Mail did not open. Tap Open in Mail to send it to ${email.trim()}.`;
}

export function pendingInviteLabel(contact: string): string {
  if (contact.startsWith('qr-')) return 'QR invite created';
  if (contact.startsWith('link-')) return 'Link invite created';
  return contact.includes('@') ? 'Invite created' : 'Invite created · not sent';
}

export function inviteContactLabel(contact: string): string {
  if (contact.startsWith('qr-')) return 'QR Code';
  if (contact.startsWith('link-')) return 'Share link';
  return contact;
}

export function smsInviteNotice(input: { texted?: boolean; smsError?: string; phone: string }): string {
  const phone = input.phone.trim();
  if (input.texted) return `Text sent to ${phone}`;
  const error = (input.smsError ?? '').trim();
  if (error) return `Couldn't text automatically — ${error}. Use Open in Messages or Copy link below.`;
  return 'Invite saved. Text the link, or copy it if Messages does not open.';
}
