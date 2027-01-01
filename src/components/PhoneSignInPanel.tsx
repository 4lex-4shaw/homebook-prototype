import { useEffect, useState } from 'react';
import {
  isPhoneUnpairedError,
  phoneEntryStatus,
  requestPhoneOtp,
  resendCooldownRemaining,
  verifyPhoneOtp,
} from '../lib/account';
import { persistAccountPhone } from '../lib/signupPhone';
import { SmsConsent } from './SmsConsent';
import {
  COUNTRY_CODES,
  DEFAULT_COUNTRY_CODE,
  EMAIL_SIGN_IN_SECONDARY,
  PHONE_ALREADY_HAS_ACCOUNT_COPY,
  PHONE_LOOKUP_LIMIT_COPY,
  PHONE_STORED_NOT_PAIRED_COPY,
  SIGN_IN_INSTEAD_LABEL,
  TEXT_ME_LABEL,
  USE_DIFFERENT_NUMBER_LABEL,
  WHATSAPP_ME_LABEL,
  composeE164,
  phoneCodeSentCopy,
  phoneOtpProblem,
  phoneSignInProblem,
  type PhoneOtpChannel,
} from '../lib/phoneSignIn';

export function PhoneSignInPanel({
  defaultPhone = '',
  onSignedIn,
  onUnpaired,
  knownEmail = '',
  onUseEmail,
  intent = 'signin',
  onSignInInstead,
}: {
  defaultPhone?: string;
  onSignedIn?: () => void;
  onUnpaired?: (phone: string, channel: PhoneOtpChannel) => void;
  knownEmail?: string;
  onUseEmail?: (email: string) => void;
  intent?: 'signin' | 'signup';
  onSignInInstead?: (phone: string) => void;
}) {
  const [country, setCountry] = useState(DEFAULT_COUNTRY_CODE);
  const [national, setNational] = useState(defaultPhone);
  const [code, setCode] = useState('');
  const [channel, setChannel] = useState<PhoneOtpChannel>('sms');
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState(knownEmail);
  const [storedPhone, setStoredPhone] = useState(false);
  const [pairedPhone, setPairedPhone] = useState(false);
  const e164 = composeE164(country, national);
  const cooldown = resendCooldownRemaining(sentAt, now);

  useEffect(() => {
    if (knownEmail) setEmail(knownEmail);
  }, [knownEmail]);

  useEffect(() => {
    if (defaultPhone) setNational(defaultPhone);
  }, [defaultPhone]);

  useEffect(() => {
    if (!sentAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [sentAt]);

  const send = (nextChannel: PhoneOtpChannel) => {
    const problem = phoneSignInProblem(country, national);
    if (problem || !e164) {
      setError(problem || 'Enter a valid phone number.');
      return;
    }
    if (cooldown > 0 && sentAt) return;
    setChannel(nextChannel);
    setBusy(true);
    setError('');
    setStoredPhone(false);
    setPairedPhone(false);
    if (intent === 'signup') {
      void phoneEntryStatus(e164)
        .then((status) => {
          if (status.limited) {
            setError(PHONE_LOOKUP_LIMIT_COPY);
            return;
          }
          if (status.paired) {
            setPairedPhone(true);
            setError(PHONE_ALREADY_HAS_ACCOUNT_COPY);
            return;
          }
          if (status.stored) {
            setStoredPhone(true);
            setError(PHONE_STORED_NOT_PAIRED_COPY);
            return;
          }
          onUnpaired?.(e164, nextChannel);
        })
        .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not check that number.'))
        .finally(() => setBusy(false));
      return;
    }
    void requestPhoneOtp(e164, { createUser: false, channel: nextChannel })
      .then(() => {
        setSentAt(Date.now());
        setNow(Date.now());
        setNotice(phoneCodeSentCopy(e164));
      })
      .catch((caught: unknown) => {
        if (isPhoneUnpairedError(caught)) {
          if (caught.stored) {
            setStoredPhone(true);
            setError(PHONE_STORED_NOT_PAIRED_COPY);
            return;
          }
          onUnpaired?.(e164, nextChannel);
          return;
        }
        setError(caught instanceof Error ? caught.message : 'Could not send a code.');
      })
      .finally(() => setBusy(false));
  };

  const verify = () => {
    const problem = phoneOtpProblem(code);
    if (problem || !e164) {
      setError(problem || 'Enter a valid phone number.');
      return;
    }
    setBusy(true);
    setError('');
    void verifyPhoneOtp(e164, code)
      .then(async () => {
        await persistAccountPhone(e164).catch(() => undefined);
        onSignedIn?.();
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'That code did not work.'))
      .finally(() => setBusy(false));
  };

  const resetNumber = () => {
    setSentAt(null);
    setCode('');
    setNotice('');
    setError('');
    setStoredPhone(false);
    setPairedPhone(false);
  };

  return (
    <div className="stack" data-testid="phone-sign-in">
      <label className="field">
        <span className="field-label">Country code</span>
        <select value={country} data-testid="phone-country-code" onChange={(event) => setCountry(event.target.value)}>
          {COUNTRY_CODES.map((row) => (
            <option key={row.code} value={row.code}>{row.label}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">Phone number</span>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="username webauthn"
          value={national}
          data-testid="phone-sign-in-number"
          placeholder="9175550100"
          onChange={(event) => setNational(event.target.value)}
        />
      </label>
      {sentAt ? (
        <label className="field">
          <span className="field-label">6-digit code</span>
          <input
            value={code}
            inputMode="numeric"
            autoComplete="one-time-code"
            data-testid="phone-otp-code"
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
      ) : null}
      {notice ? <p className="notice" data-testid="phone-code-sent">{notice}</p> : null}
      {error ? <p className="notice" data-testid="phone-sign-in-error">{error}</p> : null}
      {pairedPhone ? (
        <div className="stack" data-testid="phone-already-account">
          <button className="btn btn-block" type="button" data-testid="phone-sign-in-instead" onClick={() => onSignInInstead?.(e164 || national)}>
            {SIGN_IN_INSTEAD_LABEL}
          </button>
        </div>
      ) : null}
      {storedPhone ? (
        <div className="stack" data-testid="phone-stored-email">
          <label className="field">
            <span className="field-label">Email</span>
            <input
              type="email"
              value={email}
              autoComplete="username"
              inputMode="email"
              placeholder="you@email.com"
              data-testid="phone-fallback-email"
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <button
            className="btn btn-block"
            type="button"
            data-testid="phone-switch-email"
            onClick={() => onUseEmail?.(email)}
          >
            {EMAIL_SIGN_IN_SECONDARY}
          </button>
          <button className="btn btn-ghost btn-block" type="button" data-testid="phone-different-number" onClick={resetNumber}>
            {USE_DIFFERENT_NUMBER_LABEL}
          </button>
        </div>
      ) : null}
      {sentAt ? (
        <button className="btn btn-block" type="button" data-testid="phone-verify-code" disabled={busy} onClick={verify}>
          {busy ? 'Checking…' : 'Verify code'}
        </button>
      ) : storedPhone || pairedPhone ? null : (
        <div className="stack" data-testid="phone-channel-choice">
          <button className="btn btn-block" type="button" data-testid="phone-send-sms" disabled={busy} onClick={() => send('sms')}>
            {busy && channel === 'sms' ? 'Sending…' : TEXT_ME_LABEL}
          </button>
          <SmsConsent />
          <button className="btn btn-soft btn-block" type="button" data-testid="phone-send-whatsapp" disabled={busy} onClick={() => send('whatsapp')}>
            {busy && channel === 'whatsapp' ? 'Sending…' : WHATSAPP_ME_LABEL}
          </button>
        </div>
      )}
      {sentAt ? (
        <button
          className="btn btn-ghost btn-block"
          type="button"
          data-testid="phone-resend-code"
          disabled={busy || cooldown > 0}
          onClick={() => send(channel)}
        >
          {cooldown > 0 ? `Resend in ${Math.ceil(cooldown / 1000)}s` : 'Resend code'}
        </button>
      ) : null}
    </div>
  );
}
