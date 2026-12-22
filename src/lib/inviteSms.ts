export function whatsappInviteNotice(phone: string): string {
  return `Invite ready — tap WhatsApp below to send it to ${phone.trim()}.`;
}

export function smsInviteNotice(input: { texted?: boolean; smsError?: string; phone: string }): string {
  const phone = input.phone.trim();
  if (input.texted) return `Text sent to ${phone}`;
  const error = (input.smsError ?? '').trim();
  if (error) return `Couldn't text automatically — ${error}. Use Open in Messages or Copy link below.`;
  return 'Invite saved. Text the link, or copy it if Messages does not open.';
}
