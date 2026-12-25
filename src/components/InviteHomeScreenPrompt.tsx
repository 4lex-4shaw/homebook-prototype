import { useEffect, useState } from 'react';
import {
  canInstallPrompt,
  currentIosBrowser,
  installMode,
  iosInstallGuide,
  isIosDevice,
  isStandaloneApp,
  promptInstall,
  subscribeInstall,
  type InstallMode,
} from '../lib/install';
import { buildRestoreTicket } from '../lib/restoreHandoff';
import {
  HOME_SCREEN_APP_URL,
  inviteHomeScreenStorageCopy,
  shouldOfferInviteHomeScreenPrompt,
} from '../lib/inviteHomeScreen';

export function InviteHomeScreenPrompt({ demo = false, ticket: offerTicket = true }: { demo?: boolean; ticket?: boolean }) {
  const [mode, setMode] = useState<InstallMode>('manual');
  const [ticket, setTicket] = useState('');
  const [message, setMessage] = useState('');
  const offer = shouldOfferInviteHomeScreenPrompt();

  useEffect(() => {
    const read = () => {
      setMode(installMode({ standalone: isStandaloneApp(), ios: isIosDevice(), canPrompt: canInstallPrompt() }));
    };
    read();
    return subscribeInstall(read);
  }, []);

  useEffect(() => {
    if (!offer || demo || !offerTicket) return;
    void buildRestoreTicket('/').then((value) => {
      if (value) setTicket(value);
    });
  }, [demo, offer, offerTicket]);

  useEffect(() => {
    if (!offer || mode === 'installed') return;
    document.querySelector('[data-testid="invite-homescreen-prompt"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [mode, offer]);

  if (!offer || mode === 'installed') return null;

  const ios = mode === 'ios' ? iosInstallGuide(currentIosBrowser()) : null;

  return (
    <section className="card stack" data-testid="invite-homescreen-prompt">
      <p className="kicker">Home Screen</p>
      <h2 style={{ margin: 0 }}>Add Homebook to your Home Screen</h2>
      <p className="muted" style={{ margin: 0 }}>
        The Homebook app is the Home Screen link to {HOME_SCREEN_APP_URL}. Add it so this invite opens from the icon, not only in this browser tab.
      </p>
      {ios ? (
        <>
          <p className="install-note">{ios.note}</p>
          <ol className="install-steps">
            {ios.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </>
      ) : (
        <ol className="install-steps">
          <li>Open the browser menu and choose Install app, or Add to Home Screen.</li>
          <li>Open Homebook from the new icon, not this browser tab.</li>
        </ol>
      )}
      {mode === 'prompt' ? (
        <button
          type="button"
          className="btn"
          onClick={() => {
            void promptInstall().then((outcome) => {
              if (outcome === 'accepted') setMessage('Homebook is on your Home Screen. Open it from the icon.');
            });
          }}
        >
          Add to Home Screen
        </button>
      ) : null}
      <p className="muted" style={{ margin: 0 }}>{inviteHomeScreenStorageCopy({ ios: isIosDevice(), ticket: offerTicket })}</p>
      {offerTicket ? (
        demo ? (
          <p className="muted" style={{ margin: 0 }}>This demo invite stays in this browser. A live invite shows a ticket you can paste in the Home Screen app.</p>
        ) : ticket ? (
          <>
            <label className="field">
              <span className="field-label">Home Screen ticket</span>
              <textarea readOnly value={ticket} rows={4} data-testid="invite-homescreen-ticket" />
            </label>
            <button
              type="button"
              className="btn"
              onClick={() => {
                void navigator.clipboard?.writeText(ticket).catch(() => undefined);
                setMessage('Ticket copied. Open Homebook from the Home Screen and paste it.');
              }}
            >
              Copy ticket
            </button>
          </>
        ) : (
          <p className="muted">Preparing the Home Screen ticket.</p>
        )
      ) : null}
      {message ? <p className="notice">{message}</p> : null}
    </section>
  );
}

export function InviteHomeScreenClaim() {
  const [paste, setPaste] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  if (!isStandaloneApp()) return null;

  return (
    <section className="card stack" data-testid="invite-homescreen-claim">
      <p className="kicker">Home Screen</p>
      <h2 style={{ margin: 0 }}>Paste the invite ticket</h2>
      <p className="muted" style={{ margin: 0 }}>
        If you accepted an invite in the phone browser, paste the Home Screen ticket here. This app does not automatically share that browser sign-in.
      </p>
      <label className="field">
        <span className="field-label">Home Screen ticket</span>
        <textarea value={paste} onChange={(event) => setPaste(event.target.value)} rows={3} data-testid="invite-homescreen-paste" />
      </label>
      <button
        type="button"
        className="btn"
        disabled={busy || !paste.trim()}
        onClick={() => {
          setBusy(true);
          setMessage('');
          void import('../lib/restoreHandoff')
            .then(({ claimRestoreTicket }) => claimRestoreTicket(paste))
            .then(() => {
              window.location.hash = '#/';
              window.location.reload();
            })
            .catch((caught: unknown) => setMessage(caught instanceof Error ? caught.message : 'That ticket did not work.'))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? 'Opening…' : 'Use ticket'}
      </button>
      {message ? <p className="notice">{message}</p> : null}
    </section>
  );
}
