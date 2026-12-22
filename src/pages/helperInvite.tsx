import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { packetCopy } from '../lib/languages';
import { findMagicInvite, inviteIsOpen, saveMagicInvite, type MagicInvite } from '../lib/magicInvite';
import { acceptLiveCoOwner, lookupMagicInvite } from '../lib/inviteRemote';
import { requestEmailOtp, verifyEmailOtp } from '../lib/account';
import {
  contactIsPhone,
  inviteAuthError,
  MAGIC_LINK_COPY,
  OTP_ALTERNATE_LABEL,
  SMS_INVITE_LEDE,
  smsInviteAction,
} from '../lib/inviteSignIn';
import { useHousehold } from '../lib/householdContext';
import { MY_HOME_PATH, OPEN_MY_HOME_LABEL } from '../lib/myHome';

export function HelperInvitePage() {
  const { token = '' } = useParams();
  const local = token ? findMagicInvite(token) : null;
  const [invite, setInvite] = useState<MagicInvite | null>(local);
  const [loading, setLoading] = useState(Boolean(token) && !local?.token.startsWith('demo-'));
  const copy = packetCopy(invite?.language ?? 'en');
  const { tryDemo } = useHousehold();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [linkSent, setLinkSent] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState('');
  const [acceptError, setAcceptError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    if (token.startsWith('demo-')) {
      setInvite(findMagicInvite(token));
      setLoading(false);
      return;
    }
    let stop = false;
    setLoading(true);
    void lookupMagicInvite(token)
      .then((remote) => {
        if (stop) return;
        setInvite(remote ?? findMagicInvite(token));
      })
      .catch(() => {
        if (!stop) setInvite(findMagicInvite(token));
      })
      .finally(() => {
        if (!stop) setLoading(false);
      });
    return () => {
      stop = true;
    };
  }, [token]);

  if (loading) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="invite-loading">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">Opening invite</h1>
          <p className="lede">Checking this link with the home.</p>
        </div>
      </div>
    );
  }

  if (!invite || !inviteIsOpen(invite)) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="invite-expired">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">This invite has ended</h1>
          <p className="lede">Ask the home for a new link. Nothing from the house is shown here.</p>
          <Link className="btn" to="/">Back</Link>
        </div>
      </div>
    );
  }

  const phone = contactIsPhone(invite.contact);
  const demo = invite.token.startsWith('demo-');
  const signInEmail = phone ? email : invite.contact;

  const openPacket = () => {
    saveMagicInvite({ ...invite, acceptedAt: new Date().toISOString() });
    if (invite.role === 'co_owner' && !demo) {
      void acceptLiveCoOwner(invite.token).catch((caught: unknown) => {
        setAcceptError(caught instanceof Error ? caught.message : 'The co-owner invite could not be accepted.');
      });
    }
    setOpened(true);
  };

  const sendEmailLink = () => {
    const action = smsInviteAction({ intent: 'email', email: signInEmail, code });
    if (action.kind === 'invalid') {
      setError(action.message);
      return;
    }
    if (action.kind !== 'email-link') return;
    if (demo) {
      setLinkSent(true);
      setError('');
      return;
    }
    setBusy(true);
    setError('');
    void requestEmailOtp(action.email)
      .then(() => setLinkSent(true))
      .catch((caught: unknown) => {
        const info = caught && typeof caught === 'object' ? caught as { message?: string; code?: string; status?: number } : {};
        setError(inviteAuthError({ message: info.message, code: info.code, status: info.status }));
      })
      .finally(() => setBusy(false));
  };

  const submitCode = () => {
    const action = smsInviteAction({ intent: 'code', email: signInEmail, code });
    if (action.kind === 'invalid') {
      setError(action.message);
      return;
    }
    if (action.kind !== 'email-code') return;
    if (demo && action.code === '000000') {
      openPacket();
      return;
    }
    setBusy(true);
    setError('');
    void verifyEmailOtp(action.email, action.code)
      .then(() => openPacket())
      .catch((caught: unknown) => {
        const info = caught && typeof caught === 'object' ? caught as { message?: string; code?: string; status?: number } : {};
        setError(inviteAuthError({ message: info.message, code: info.code, status: info.status }));
      })
      .finally(() => setBusy(false));
  };

  if (opened) {
    return (
      <div className="onboard">
        <div className="onboard-card stack-lg" data-testid="helper-packet">
          <header className="stack">
            <p className="kicker">{copy.packet}</p>
            <h1 className="page-title">{invite.helperName}</h1>
            <p className="lede">{copy.welcome}</p>
            {acceptError ? <p className="notice" data-testid="invite-auth-error">{acceptError}</p> : null}
          </header>
          <section className="card stack">
            <h2 style={{ margin: 0 }}>{invite.homeName}</h2>
            <p className="muted" style={{ margin: 0 }}>{invite.role}</p>
            <p style={{ margin: 0 }}>{copy.entry}: use the front door and follow the notes the home shared with you.</p>
            <p style={{ margin: 0 }}>{copy.wifi}: the home shares the network when your visit is close.</p>
          </section>
          <section className="card stack">
            <h2 style={{ margin: 0 }}>{copy.chat}</h2>
            <p className="muted" style={{ margin: 0 }}>Your thread with this home is ready. No password to create.</p>
            <button
              type="button"
              className="btn"
              data-testid="open-my-home"
              onClick={() => {
                tryDemo();
                navigate(MY_HOME_PATH);
              }}
            >
              {OPEN_MY_HOME_LABEL}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                tryDemo();
                navigate('/messages');
              }}
            >
              {copy.openChat}
            </button>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="onboard">
      <div className="onboard-card card stack" data-testid="helper-invite">
        <p className="kicker">Homebook</p>
        <h1 className="page-title">{invite.helperName}</h1>
        <p className="lede" data-testid={phone ? 'sms-invite-lede' : 'magic-link-copy'}>
          {phone ? SMS_INVITE_LEDE : MAGIC_LINK_COPY}
        </p>
        <button type="button" className="btn" data-testid="invite-open-packet" onClick={openPacket}>
          Open the home packet
        </button>
        <form
          className="stack"
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            if (showCode) submitCode();
            else sendEmailLink();
          }}
        >
          {phone ? (
            <label className="field">
              <span className="field-label">Email for a sign-in link</span>
              <input
                type="email"
                value={email}
                autoComplete="email"
                inputMode="email"
                data-testid="invite-email-input"
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
          ) : null}
          {linkSent && phone ? <p className="notice" data-testid="magic-link-sent">{MAGIC_LINK_COPY}</p> : null}
          {demo ? <p className="muted">Demo invites open with 000000.</p> : null}
          {showCode ? (
            <label className="field">
              <span className="field-label">6-digit code</span>
              <input value={code} inputMode="numeric" autoComplete="one-time-code" data-testid="email-otp-code" onChange={(event) => setCode(event.target.value)} />
            </label>
          ) : (
            <button className="btn btn-ghost" type="button" data-testid="show-email-code" onClick={() => setShowCode(true)}>
              {OTP_ALTERNATE_LABEL}
            </button>
          )}
          {error ? <p className="notice" data-testid="invite-auth-error">{error}</p> : null}
          <FormActions
            label={showCode ? (busy ? 'Opening…' : 'Open packet') : (busy ? 'Sending…' : 'Email me a sign-in link')}
            disabled={busy}
          />
        </form>
      </div>
    </div>
  );
}
