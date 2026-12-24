import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { isNativePlatform } from '../lib/native/platform';
import { shouldOfferAppHandoff } from '../lib/restoreAccount';
import { buildRestoreTicket, claimRestoreTicket } from '../lib/restoreHandoff';
import { nativeRestoreUrl, readHeldAuthCode } from '../lib/restoreHold';
import { APP_CLAIM_COPY, BROWSER_HANDOFF_COPY } from '../lib/restoreHoldCopy';

export function RestoreHandoffPage() {
  const navigate = useNavigate();
  const [ticket, setTicket] = useState('');
  const [paste, setPaste] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const held = readHeldAuthCode();
  const browserHandoff = shouldOfferAppHandoff() || Boolean(held);
  const next = held?.next ?? new URLSearchParams(window.location.search).get('next');
  const [browserSignedIn, setBrowserSignedIn] = useState(false);

  useEffect(() => {
    if (!browserHandoff) return;
    void buildRestoreTicket(next).then((value) => {
      if (value) setTicket(value);
    });
    void import('../lib/account').then(({ sessionEmail }) => sessionEmail().then((email) => setBrowserSignedIn(Boolean(email))));
  }, [browserHandoff, next]);

  const finishInApp = () => {
    setBusy(true);
    setMessage('');
    void claimRestoreTicket(paste)
      .then((claimed) => {
        navigate(claimed.next === 'reset' || next === 'reset' ? '/reset-password' : '/', { replace: true });
      })
      .catch((caught: unknown) => setMessage(caught instanceof Error ? caught.message : 'That restore ticket did not work.'))
      .finally(() => setBusy(false));
  };

  if (browserHandoff) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="restore-handoff">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">Finish in the Homebook app</h1>
          <p className="muted">{BROWSER_HANDOFF_COPY}</p>
          {ticket ? (
            <label className="field">
              <span className="field-label">Restore ticket</span>
              <textarea readOnly value={ticket} rows={4} data-testid="restore-ticket" />
            </label>
          ) : (
            <p className="notice">Preparing the restore ticket.</p>
          )}
          {ticket ? (
            <button
              className="btn"
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(ticket).catch(() => undefined);
                setMessage('Restore ticket copied. Open the Homebook app and paste it.');
              }}
            >
              Copy restore ticket
            </button>
          ) : null}
          {ticket && !isNativePlatform() ? (
            <a className="btn btn-ghost" href={nativeRestoreUrl(ticket, next)} data-testid="open-native-restore">
              Open in the Homebook app
            </a>
          ) : null}
          {message ? <p className="notice">{message}</p> : null}
          {browserSignedIn && next === 'reset' ? <Link className="btn btn-ghost" to="/reset-password">Set a new password in this browser</Link> : null}
          {browserSignedIn && next !== 'reset' ? <Link className="btn btn-ghost" to="/">Continue in this browser</Link> : null}
        </div>
      </div>
    );
  }

  return (
    <div className="onboard">
      <form
        className="onboard-card card stack"
        data-testid="restore-claim"
        onSubmit={(event) => {
          event.preventDefault();
          finishInApp();
        }}
      >
        <p className="kicker">Homebook</p>
        <h1 className="page-title">Finish restore in this app</h1>
        <p className="muted">{APP_CLAIM_COPY}</p>
        <label className="field">
          <span className="field-label">Restore ticket</span>
          <textarea value={paste} onChange={(event) => setPaste(event.target.value)} rows={4} data-testid="restore-ticket-input" />
        </label>
        {message ? <p className="notice">{message}</p> : null}
        <button className="btn" type="submit" disabled={busy || !paste.trim()}>{busy ? 'Checking…' : 'Restore in this app'}</button>
        <Link className="btn btn-ghost" to="/">Back to sign in</Link>
      </form>
    </div>
  );
}
