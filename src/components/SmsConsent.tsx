import { legalStaticHref, SMS_CODE_CONSENT, SMS_INVITE_CONSENT } from '../lib/legal';

export function SmsConsent({ purpose = 'code' }: { purpose?: 'code' | 'invite' }) {
  const copy = purpose === 'invite' ? SMS_INVITE_CONSENT : SMS_CODE_CONSENT;
  const [before, after] = copy.split('See Terms and Privacy.');
  return (
    <p className="sms-consent muted" data-testid={purpose === 'invite' ? 'sms-invite-consent' : 'sms-code-consent'}>
      {before}
      See{' '}
      <a href={legalStaticHref('terms')} target="_blank" rel="noopener noreferrer">Terms</a>
      {' '}and{' '}
      <a href={legalStaticHref('privacy')} target="_blank" rel="noopener noreferrer">Privacy</a>.
      {after}
    </p>
  );
}
