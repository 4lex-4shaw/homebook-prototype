export function whatsappInviteNotice(phone: string): string {
  return `The invite was not sent. Tap WhatsApp to send it to ${phone.trim()}.`;
}

export function whatsappOpenedNotice(phone: string): string {
  return `WhatsApp opened. Send the message there to deliver the invite to ${phone.trim()}.`;
}

export function pendingInviteLabel(contact: string): string {
  return contact.includes('@') ? 'Invite created' : 'Invite created · not sent';
}

export function smsInviteNotice(input: { texted?: boolean; smsError?: string; phone: string }): string {
  const phone = input.phone.trim();
  if (input.texted) return `Text sent to ${phone}`;
  const error = (input.smsError ?? '').trim();
  if (error) return `Couldn't text automatically — ${error}. Use Open in Messages or Copy link below.`;
  return 'Invite saved. Text the link, or copy it if Messages does not open.';
}
