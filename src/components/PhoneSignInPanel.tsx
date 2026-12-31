import { useEffect, useState } from 'react';
import {
  requestPhoneOtp,
  resendCooldownRemaining,
  verifyPhoneOtp,
  PHONE_CODE_SENT_COPY,
  PHONE_NO_ACCOUNT_COPY,
} from '../lib/account';
import { persistAccountPhone } from '../lib/signupPhone';
import {
  COUNTRY_CODES,
  DEFAULT_COUNTRY_CODE,
  PHONE_LINK_EMAIL_COPY,
  composeE164,
  phoneOtpProblem,
  phoneSignInProblem,
} from '../lib/phoneSignIn';

export function PhoneSignInPanel({
  defaultPhone = '',
  onSignedIn,
  sendLabel = 'Send code',
  createUser = false,
  knownEmail = '',
  onUseEmail,
}: {
  defaultPhone?: string;
  onSignedIn?: () => void;
  sendLabel?: string;
  createUser?: boolean;
  knownEmail?: string;
  onUseEmail?: (email: string) => void;
}) {
  const [country, setCountry] = useState(DEFAULT_COUNTRY_CODE);
  const [national, setNational] = useState(defaultPhone);
  const [code, setCode] = useState('');
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState(knownEmail);
  const [needsEmail, setNeedsEmail] = useState(false);
  const e164 = composeE164(country, national);
  const cooldown = resendCooldownRemaining(sentAt, now);

  useEffect(() => {
    if (knownEmail) setEmail(knownEmail);
  }, [knownEmail]);

  useEffect(() => {
    if (!sentAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [sentAt]);

  const send = () => {
    const problem = phoneSignInProblem(country, national);
    if (problem || !e164) {
      setError(problem || 'Enter a valid phone number.');
      return;
    }
    if (cooldown > 0) return;
    setBusy(true);
    setError('');
    setNeedsEmail(false);
    void requestPhoneOtp(e164, { createUser })
      .then(() => {
        setSentAt(Date.now());
        setNow(Date.now());
        setNotice(PHONE_CODE_SENT_COPY);
      })
      .catch((caught: unknown) => {
        const message = caught instanceof Error ? caught.message : 'Could not send a code.';
        setError(message);
        if (!createUser && (message === PHONE_NO_ACCOUNT_COPY || /no account uses this number/i.test(message))) {
          setNeedsEmail(true);
        }
        if (createUser && (message === PHONE_LINK_EMAIL_COPY || /linked to an existing Homebook account/i.test(message))) {
          setNeedsEmail(true);
        }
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
          autoComplete="tel"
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
      {needsEmail ? (
        <div className="stack" data-testid="phone-needs-email">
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
            Sign in with email
          </button>
        </div>
      ) : null}
      {sentAt ? (
        <button className="btn btn-block" type="button" data-testid="phone-verify-code" disabled={busy} onClick={verify}>
          {busy ? 'Checking…' : 'Verify code'}
        </button>
      ) : (
        <button className="btn btn-block" type="button" data-testid="phone-send-code" disabled={busy} onClick={send}>
          {busy ? 'Sending…' : sendLabel}
        </button>
      )}
      {sentAt ? (
        <button
          className="btn btn-ghost btn-block"
          type="button"
          data-testid="phone-resend-code"
          disabled={busy || cooldown > 0}
          onClick={send}
        >
          {cooldown > 0 ? `Resend in ${Math.ceil(cooldown / 1000)}s` : 'Resend code'}
        </button>
      ) : null}
    </div>
  );
}
