import { useEffect, useState } from 'react';
import {
  requestPhoneChange,
  resendCooldownRemaining,
  sessionAuthPhone,
  verifyPhoneChange,
  PHONE_CODE_SENT_COPY,
} from '../lib/account';
import {
  COUNTRY_CODES,
  DEFAULT_COUNTRY_CODE,
  composeE164,
  phoneOtpProblem,
  phoneSignInProblem,
} from '../lib/phoneSignIn';

export function AccountPhoneSettings() {
  const [verified, setVerified] = useState('');
  const [country, setCountry] = useState(DEFAULT_COUNTRY_CODE);
  const [national, setNational] = useState('');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState('');
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const cooldown = resendCooldownRemaining(sentAt, now);

  useEffect(() => {
    void sessionAuthPhone().then(setVerified);
  }, []);

  useEffect(() => {
    if (!sentAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [sentAt]);

  const send = () => {
    const problem = phoneSignInProblem(country, national);
    const e164 = composeE164(country, national);
    if (problem || !e164) {
      setError(problem || 'Enter a valid phone number.');
      return;
    }
    if (cooldown > 0) return;
    setBusy(true);
    setError('');
    void requestPhoneChange(e164)
      .then(() => {
        setPending(e164);
        setSentAt(Date.now());
        setNow(Date.now());
        setNotice(PHONE_CODE_SENT_COPY);
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send a code.'))
      .finally(() => setBusy(false));
  };

  const verify = () => {
    const problem = phoneOtpProblem(code);
    if (problem || !pending) {
      setError(problem || 'Send a code first.');
      return;
    }
    setBusy(true);
    setError('');
    void verifyPhoneChange(pending, code)
      .then(async () => {
        setVerified(await sessionAuthPhone());
        setPending('');
        setCode('');
        setSentAt(null);
        setNotice('Phone number verified.');
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'That code did not work.'))
      .finally(() => setBusy(false));
  };

  return (
    <section className="card stack" data-testid="settings-phone">
      <h2 style={{ margin: 0 }}>Phone sign-in</h2>
      <p className="muted" style={{ margin: 0 }} data-testid="settings-verified-phone">
        {verified ? `Verified phone: ${verified}` : 'No verified phone on this account yet.'}
      </p>
      <label className="field">
        <span className="field-label">Country code</span>
        <select value={country} data-testid="settings-phone-country" onChange={(event) => setCountry(event.target.value)}>
          {COUNTRY_CODES.map((row) => (
            <option key={row.code} value={row.code}>{row.label}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">{verified ? 'New phone number' : 'Phone number'}</span>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={national}
          data-testid="settings-phone-number"
          onChange={(event) => setNational(event.target.value)}
        />
      </label>
      {pending ? (
        <label className="field">
          <span className="field-label">6-digit code</span>
          <input
            value={code}
            inputMode="numeric"
            autoComplete="one-time-code"
            data-testid="settings-phone-code"
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
      ) : null}
      {notice ? <p className="notice">{notice}</p> : null}
      {error ? <p className="notice" data-testid="settings-phone-error">{error}</p> : null}
      {pending ? (
        <button className="btn" type="button" data-testid="settings-phone-verify" disabled={busy} onClick={verify}>
          {busy ? 'Checking…' : 'Verify phone'}
        </button>
      ) : (
        <button className="btn" type="button" data-testid="settings-phone-send" disabled={busy} onClick={send}>
          {busy ? 'Sending…' : verified ? 'Change phone' : 'Add phone'}
        </button>
      )}
      {pending ? (
        <button className="btn btn-ghost" type="button" disabled={busy || cooldown > 0} onClick={send}>
          {cooldown > 0 ? `Resend in ${Math.ceil(cooldown / 1000)}s` : 'Resend code'}
        </button>
      ) : null}
    </section>
  );
}
