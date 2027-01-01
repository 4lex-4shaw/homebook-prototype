import { useState } from 'react';
import { Link } from 'react-router-dom';
import { onFormKeyDown } from './FormActions';
import { PasswordField, passwordEntry } from './PasswordField';
import { PhoneSignInPanel } from './PhoneSignInPanel';
import {
  requestEmailOtp,
  requestPasswordReset,
  signInAccount,
  verifyEmailOtp,
  SIGN_IN_EMAIL_COPY,
} from '../lib/account';
import { contactKind } from '../lib/onboarding';
import { signupEmailProblem } from '../lib/signupContacts';
import { CREATE_ACCOUNT_LINK, EMAIL_SIGN_IN_LABEL, PHONE_SIGN_IN_LABEL } from '../lib/phoneSignIn';
import { MAGIC_LINK_COPY } from '../lib/inviteSignIn';
import { RESTORE_CODE_COPY, RESTORE_EMAIL_COPY, rememberPendingRestore } from '../lib/restoreAccount';
import { isStandaloneApp } from '../lib/install';
import { InviteHomeScreenClaim } from './InviteHomeScreenPrompt';
import { PasskeySignInButton } from './PasskeySignInButton';

export function AccountSignIn({
  defaultEmail = '',
  defaultPhone = '',
  redirectTo,
  heading = true,
  onCreateAccount,
  showCreateAccount = true,
}: {
  defaultEmail?: string;
  defaultPhone?: string;
  redirectTo?: string;
  heading?: boolean;
  onCreateAccount?: (phone?: string) => void;
  showCreateAccount?: boolean;
}) {
  const [email, setEmail] = useState(defaultEmail);
  const [phoneMode, setPhoneMode] = useState(true);
  const [passwordMode, setPasswordMode] = useState(false);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [linkSent, setLinkSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resetSent, setResetSent] = useState(false);

  const sendLink = () => {
    const emailIssue = signupEmailProblem(email);
    if (emailIssue) {
      setError(emailIssue);
      return;
    }
    setBusy(true);
    setError('');
    void requestEmailOtp(email, redirectTo, undefined, false)
      .then(() => {
        rememberPendingRestore({ email, kind: 'signin' });
        setLinkSent(true);
        setNotice(RESTORE_EMAIL_COPY);
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send a sign-in link.'))
      .finally(() => setBusy(false));
  };

  const verifyCode = () => {
    const emailIssue = signupEmailProblem(email);
    if (emailIssue) {
      setError(emailIssue);
      return;
    }
    if (!/^\d{6}$/.test(code.replace(/\s+/g, ''))) {
      setError('Enter the 6-digit code.');
      return;
    }
    setBusy(true);
    setError('');
    void verifyEmailOtp(email, code)
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'That code did not work.'))
      .finally(() => setBusy(false));
  };

  if (resetSent) {
    return (
      <form
        className="card stack"
        data-testid="restore-email-code"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <p className="notice">{RESTORE_EMAIL_COPY}</p>
        <Link className="btn" to="/restore-handoff">Paste restore ticket</Link>
        {error ? <p className="notice">{error}</p> : null}
        <button
          className="btn btn-ghost"
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError('');
            void requestPasswordReset(email)
              .then(() => setNotice(RESTORE_EMAIL_COPY))
              .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send a reset email.'))
              .finally(() => setBusy(false));
          }}
        >
          Send a new restore email
        </button>
        <button className="btn btn-ghost" type="button" onClick={() => { setResetSent(false); setError(''); }}>
          Back to sign in
        </button>
      </form>
    );
  }

  if (passwordMode) {
    return (
      <form
        className="card stack"
        data-testid="welcome-password-signin"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setError('');
          void signInAccount(email, password)
            .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not sign in.'))
            .finally(() => setBusy(false));
        }}
      >
        {heading ? <h1 className="v3-title">Sign in</h1> : null}
        <PasskeySignInButton />
        <p className="v3-sub">Use the email and password for this account.</p>
        <label className="field">
          <span className="field-label">Email</span>
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" required />
        </label>
        <PasswordField label="Password" value={password} onChange={setPassword} required {...passwordEntry('sign-in')} />
        {error ? <p className="notice">{error}</p> : null}
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <button className="btn btn-ghost" type="button" onClick={() => { setError(''); setNotice(''); setPasswordMode(false); }}>Use a code instead</button>
        <button
          className="btn btn-ghost"
          type="button"
          onClick={() => {
            if (!email.includes('@')) {
              setError('Enter the account email first.');
              return;
            }
            setBusy(true);
            void requestPasswordReset(email)
              .then(() => {
                rememberPendingRestore({ email, kind: 'recovery' });
                setResetSent(true);
                setNotice(RESTORE_EMAIL_COPY);
              })
              .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send a reset email.'))
              .finally(() => setBusy(false));
          }}
        >
          Forgot password
        </button>
      </form>
    );
  }

  return (
    <div className="stack account-form v3-flow-page" data-testid="account-sign-in">
      {heading ? (
        <>
          <h1 className="v3-title">Sign in</h1>
          <p className="v3-sub">Enter the phone on your Homebook account. Email sign-in stays available if this account has no phone.</p>
        </>
      ) : null}
      {isStandaloneApp() ? <InviteHomeScreenClaim /> : null}
      <PasskeySignInButton />
      {phoneMode ? (
        <div className="stack" data-testid="welcome-phone-signin">
          <PhoneSignInPanel
            defaultPhone={defaultPhone}
            knownEmail={email}
            onUnpaired={(phone) => {
              onCreateAccount?.(phone);
            }}
            onUseEmail={(next) => {
              if (next) setEmail(next);
              setPhoneMode(false);
              setError('');
            }}
          />
          <button className="btn btn-ghost btn-block" type="button" data-testid="use-email-sign-in" onClick={() => { setPhoneMode(false); setError(''); }}>
            {EMAIL_SIGN_IN_LABEL}
          </button>
        </div>
      ) : (
        <form
          className="stack"
          data-testid="welcome-email-signin"
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            if (linkSent && code.trim()) verifyCode();
            else sendLink();
          }}
        >
          <label className="field">
            <span className="field-label">Email</span>
            <span className="hb-input-row">
              <input
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username"
                inputMode="email"
                placeholder="you@email.com"
                data-testid="sign-in-email"
              />
            </span>
          </label>
          {linkSent ? (
            <label className="field">
              <span className="field-label">6-digit code</span>
              <input
                value={code}
                inputMode="numeric"
                autoComplete="one-time-code"
                data-testid="email-otp-code"
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
          ) : null}
          {notice ? <p className="notice" data-testid={notice === MAGIC_LINK_COPY ? 'magic-link-copy' : 'sign-in-notice'}>{notice}</p> : null}
          {linkSent ? (
            <p className="notice" data-testid="open-email-link">Open the sign-in link in that email, or enter the 6-digit code.</p>
          ) : null}
          {linkSent ? <p className="muted" data-testid="restore-in-app-copy">{RESTORE_CODE_COPY}</p> : null}
          {linkSent ? <Link className="btn btn-ghost" to="/restore-handoff">Paste restore ticket</Link> : null}
          {error ? <p className="notice">{error}</p> : null}
          <div className="v3-bottom-cta">
            <button className="btn btn-block" type="submit" disabled={busy}>
              {busy ? 'Checking…' : linkSent && code.trim() ? 'Verify & Continue' : linkSent ? 'Resend sign-in link' : 'Send link'}
            </button>
            {linkSent ? (
              <button className="btn btn-ghost btn-block" type="button" data-testid="verify-email-code" disabled={busy} onClick={verifyCode}>
                Verify code
              </button>
            ) : null}
            <button className="btn btn-ghost btn-block" type="button" data-testid="use-phone-sign-in" onClick={() => { setError(''); setNotice(''); setPhoneMode(true); }}>{PHONE_SIGN_IN_LABEL}</button>
            <button className="btn btn-ghost btn-block" type="button" onClick={() => { setError(''); setNotice(''); setPasswordMode(true); }}>Use a password</button>
            <Link className="btn btn-ghost btn-block" to="/restore-handoff">Paste restore ticket</Link>
            <button
              className="btn btn-ghost btn-block"
              type="button"
              onClick={() => {
                if (!email.includes('@')) {
                  setError('Enter the account email first.');
                  return;
                }
                setBusy(true);
                setError('');
                void requestPasswordReset(email)
                  .then(() => {
                    rememberPendingRestore({ email, kind: 'recovery' });
                    setResetSent(true);
                    setNotice(RESTORE_EMAIL_COPY);
                  })
                  .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send a reset email.'))
                  .finally(() => setBusy(false));
              }}
            >
              Forgot password
            </button>
          </div>
        </form>
      )}
      {showCreateAccount ? (
        <p className="splash-signin" data-testid="create-account-link">
          {onCreateAccount ? (
            <button className="demo-link" type="button" onClick={() => onCreateAccount()}><strong>{CREATE_ACCOUNT_LINK}</strong></button>
          ) : (
            <Link to="/?signup=1"><strong>{CREATE_ACCOUNT_LINK}</strong></Link>
          )}
        </p>
      ) : null}
      <span hidden>{SIGN_IN_EMAIL_COPY}</span>
      <span hidden>{contactKind(email) ?? ''}</span>
    </div>
  );
}
