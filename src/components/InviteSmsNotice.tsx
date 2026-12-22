import { whatsappInviteNotice } from '../lib/inviteSms';

export function InviteSmsNotice({
  phone,
}: {
  phone: string;
}) {
  return <p className="notice">{whatsappInviteNotice(phone)}</p>;
}
