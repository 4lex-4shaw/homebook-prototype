import { smsInviteNotice } from '../lib/inviteSms';

export function InviteSmsNotice({
  texted,
  smsError,
  phone,
}: {
  texted?: boolean;
  smsError?: string;
  phone: string;
}) {
  return <p className="notice">{smsInviteNotice({ texted, smsError, phone })}</p>;
}
