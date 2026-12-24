import { whatsappInviteNotice, whatsappOpenedNotice } from '../lib/inviteSms';

export function InviteSmsNotice({
  phone,
  opened = false,
}: {
  phone: string;
  opened?: boolean;
}) {
  return (
    <p className="notice" data-testid="invite-share-notice">
      {opened ? whatsappOpenedNotice(phone) : whatsappInviteNotice(phone)}
    </p>
  );
}
