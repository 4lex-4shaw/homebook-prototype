import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { packetCopy } from '../lib/languages';
import { findMagicInvite, inviteIsOpen, saveMagicInvite, type MagicInvite } from '../lib/magicInvite';
import { acceptLiveCoOwner, lookupMagicInvite } from '../lib/inviteRemote';
import { otpProblem } from '../lib/onboarding';
import { requestEmailOtp, requestPhoneOtp, verifyEmailOtp, verifyPhoneOtp } from '../lib/account';
import { useHousehold } from '../lib/householdContext';

export function HelperInvitePage() {
  const { token = '' } = useParams();
  const local = token ? findMagicInvite(token) : null;
  const [invite, setInvite] = useState<MagicInvite | null>(local);
  const [loading, setLoading] = useState(Boolean(token) && !local?.token.startsWith('demo-'));
  const copy = packetCopy(invite?.language ?? 'en');
  const { tryDemo } = useHousehold();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState('');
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

  const sendCode = () => {
    setBusy(true);
    setError('');
    const task = invite.contact.includes('@') ? requestEmailOtp(invite.contact) : requestPhoneOtp(invite.contact);
    void task
      .then(() => setSent(true))
      .catch(() => {
        setSent(true);
        setError('If this invite is live, the code is on its way. Demo invites open with 000000.');
      })
      .finally(() => setBusy(false));
  };

  const openPacket = () => {
    saveMagicInvite({ ...invite, acceptedAt: new Date().toISOString() });
    if (invite.role === 'co_owner') {
      void acceptLiveCoOwner(invite.token).catch(() => undefined);
    }
    setOpened(true);
  };

  if (opened) {
    return (
      <div className="onboard">
        <div className="onboard-card stack-lg" data-testid="helper-packet">
          <header className="stack">
            <p className="kicker">{copy.packet}</p>
            <h1 className="page-title">{invite.helperName}</h1>
            <p className="lede">{copy.welcome}</p>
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
      <form
        className="onboard-card card stack"
        data-testid="helper-invite"
        onKeyDown={onFormKeyDown}
        onSubmit={(event) => {
          event.preventDefault();
          if (!sent) {
            sendCode();
            return;
          }
          const problem = otpProblem(code);
          if (problem) {
            setError(problem);
            return;
          }
          if (invite.token.startsWith('demo-') && code.trim() === '000000') {
            openPacket();
            return;
          }
          setBusy(true);
          const verify = invite.contact.includes('@') ? verifyEmailOtp(invite.contact, code) : verifyPhoneOtp(invite.contact, code);
          void verify
            .then(() => openPacket())
            .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'That code did not work.'))
            .finally(() => setBusy(false));
        }}
      >
        <p className="kicker">Homebook</p>
        <h1 className="page-title">{invite.helperName}</h1>
        <p className="lede">{invite.homeName} invited you. Enter the code we send. No password, no address form.</p>
        {sent ? (
          <label className="field">
            <span className="field-label">6-digit code</span>
            <input value={code} inputMode="numeric" autoComplete="one-time-code" onChange={(event) => setCode(event.target.value)} />
          </label>
        ) : null}
        {error ? <p className="notice">{error}</p> : null}
        <FormActions label={sent ? (busy ? 'Opening…' : 'Open packet') : (busy ? 'Sending…' : 'Send code')} disabled={busy} />
      </form>
    </div>
  );
}
