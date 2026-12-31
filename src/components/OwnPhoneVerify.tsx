import { useEffect, useState } from 'react';
import {
  requestPhoneChange,
  resendCooldownRemaining,
  sessionAuthPhone,
  verifyPhoneChange,
} from '../lib/account';
import { persistAccountPhone, signupPhoneProblem } from '../lib/signupPhone';
import {
  PHONE_NOT_VERIFIED_COPY,
  TEXT_ME_LABEL,
  WHATSAPP_ME_LABEL,
  composeE164,
  formatDisplayPhone,
  phoneCodeSentCopy,
  phoneOtpProblem,
  signInPhoneStatusCopy,
  type PhoneOtpChannel,
} from '../lib/phoneSignIn';
import { phoneDigits } from '../lib/providers';
import { SmsConsent } from './SmsConsent';

export function OwnPhoneVerify({
  defaultPhone = '',
  label = 'Your phone',
  testId = 'own-phone',
  onContactSaved,
  onVerified,
  allowSkip = true,
}: {
  defaultPhone?: string;
  label?: string;
  testId?: string;
  onContactSaved?: (phone: string) => void;
  onVerified?: (phone: string) => void;
  allowSkip?: boolean;
}) {
  const [phone, setPhone] = useState(defaultPhone);
  const [verified, setVerified] = useState('');
  const [pending, setPending] = useState('');
  const [code, setCode] = useState('');
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [contactOnly, setContactOnly] = useState('');
  const [channel, setChannel] = useState<PhoneOtpChannel>('sms');
  const cooldown = resendCooldownRemaining(sentAt, now);

  useEffect(() => {
    void sessionAuthPhone().then((value) => {
      setVerified(value);
      if (value) setPhone(value);
    });
  }, []);

  useEffect(() => {
    if (defaultPhone && !phone) setPhone(defaultPhone);
  }, [defaultPhone, phone]);

  useEffect(() => {
    if (!sentAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [sentAt]);

  const saveContact = async (value: string) => {
    const saved = await persistAccountPhone(value);
    setContactOnly(saved);
    onContactSaved?.(saved);
    return saved;
  };

  const startVerify = (nextChannel: PhoneOtpChannel = channel) => {
    const problem = signupPhoneProblem(phone);
    const composed = composeE164('+1', phone);
    if (problem || !composed) {
      setError(problem || 'Enter a valid phone number.');
      return;
    }
    setChannel(nextChannel);
    setBusy(true);
    setError('');
    void saveContact(phone)
      .then(() => requestPhoneChange(composed, nextChannel))
      .then(() => {
        setPending(composed);
        setSentAt(Date.now());
        setNow(Date.now());
        setNotice(phoneCodeSentCopy(composed));
      })
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : 'Could not send a verification code.');
        setNotice(`${PHONE_NOT_VERIFIED_COPY}. The number was saved as a contact only.`);
      })
      .finally(() => setBusy(false));
  };

  const finishVerify = () => {
    const problem = phoneOtpProblem(code);
    if (problem || !pending) {
      setError(problem || 'Send a code first.');
      return;
    }
    setBusy(true);
    setError('');
    void verifyPhoneChange(pending, code)
      .then(async () => {
        const next = await sessionAuthPhone();
        setVerified(next);
        setPending('');
        setCode('');
        setSentAt(null);
        setContactOnly('');
        setNotice('Phone verified for sign-in.');
        onVerified?.(next || pending);
      })
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : 'That code did not work.');
        setNotice(`${PHONE_NOT_VERIFIED_COPY}. The number was saved as a contact only.`);
      })
      .finally(() => setBusy(false));
  };

  const skip = () => {
    const problem = signupPhoneProblem(phone);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    void saveContact(phone)
      .then((saved) => {
        setNotice(`${formatDisplayPhone(saved)} · ${PHONE_NOT_VERIFIED_COPY}`);
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The phone number could not be saved.'))
      .finally(() => setBusy(false));
  };

  const sameVerified = verified && phoneDigits(verified) === phoneDigits(phone);

  return (
    <div className="stack" data-testid={testId}>
      <p className="muted" style={{ margin: 0 }} data-testid={`${testId}-status`}>
        {verified ? signInPhoneStatusCopy(verified) : contactOnly ? `${formatDisplayPhone(contactOnly)} · ${PHONE_NOT_VERIFIED_COPY}` : 'Verify this number with a text code to use it for sign-in.'}
      </p>
      <label className="field">
        <span className="field-label">{label}</span>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={phone}
          maxLength={40}
          placeholder="917-555-0100"
          data-testid={`${testId}-number`}
          onChange={(event) => setPhone(event.target.value)}
        />
      </label>
      {pending ? (
        <label className="field">
          <span className="field-label">6-digit code</span>
          <input
            value={code}
            inputMode="numeric"
            autoComplete="one-time-code"
            data-testid={`${testId}-code`}
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
      ) : null}
      {notice ? <p className="notice">{notice}</p> : null}
      {error ? <p className="notice" data-testid={`${testId}-error`}>{error}</p> : null}
      {pending ? (
        <button className="btn" type="button" data-testid={`${testId}-confirm`} disabled={busy} onClick={finishVerify}>
          {busy ? 'Checking…' : 'Verify phone'}
        </button>
      ) : (
        <>
          <button className="btn" type="button" data-testid={`${testId}-send`} disabled={busy} onClick={() => {
            if (sameVerified) {
              onVerified?.(verified || phone);
              return;
            }
            startVerify('sms');
          }}>
            {busy && channel === 'sms' ? 'Sending…' : sameVerified ? 'Use this number' : TEXT_ME_LABEL}
          </button>
          {sameVerified ? null : <SmsConsent />}
          {sameVerified ? null : (
            <button className="btn btn-soft" type="button" data-testid={`${testId}-whatsapp`} disabled={busy} onClick={() => startVerify('whatsapp')}>
              {busy && channel === 'whatsapp' ? 'Sending…' : WHATSAPP_ME_LABEL}
            </button>
          )}
        </>
      )}
      {pending ? (
        <button className="btn btn-ghost" type="button" disabled={busy || cooldown > 0} onClick={() => startVerify(channel)}>
          {cooldown > 0 ? `Resend in ${Math.ceil(cooldown / 1000)}s` : 'Resend code'}
        </button>
      ) : null}
      {allowSkip && !verified ? (
        <button className="btn btn-ghost" type="button" data-testid={`${testId}-skip`} disabled={busy} onClick={skip}>
          Save as contact only
        </button>
      ) : null}
      {contactOnly && !verified ? (
        <button className="btn btn-soft" type="button" data-testid={`${testId}-retry`} disabled={busy} onClick={() => startVerify(channel)}>
          Verify
        </button>
      ) : null}
    </div>
  );
}
