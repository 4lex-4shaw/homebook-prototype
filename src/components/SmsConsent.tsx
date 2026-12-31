import { legalHashHref, SMS_CODE_CONSENT, SMS_INVITE_CONSENT } from '../lib/legal';

export function SmsConsent({ purpose = 'code' }: { purpose?: 'code' | 'invite' }) {
  const copy = purpose === 'invite' ? SMS_INVITE_CONSENT : SMS_CODE_CONSENT;
  const [before, after] = copy.split('See Terms and Privacy.');
  return (
    <p className="sms-consent muted" data-testid={purpose === 'invite' ? 'sms-invite-consent' : 'sms-code-consent'}>
      {before}
      See <a href={legalHashHref('terms')}>Terms</a> and <a href={legalHashHref('privacy')}>Privacy</a>.
      {after}
    </p>
  );
}
