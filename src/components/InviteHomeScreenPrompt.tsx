import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SafariBar } from './InstallApp';
import { copyText } from './ui';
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
import { createOwnHomeScreenInvite, HOME_SCREEN_ANDROID_COPY, shouldOfferInviteHomeScreenPrompt } from '../lib/inviteHomeScreen';
import { inviteTokenFromText } from '../lib/pendingInvite';

function IosSteps({ last }: { last: string }) {
  const guide = iosInstallGuide(currentIosBrowser());
  return (
    <>
      {guide.showSafariBar ? <SafariBar /> : <p className="install-note">{guide.note}</p>}
      <ol className="install-steps" data-testid="invite-homescreen-steps">
        {[...guide.steps, last].map((step) => <li key={step}>{step}</li>)}
      </ol>
    </>
  );
}

/** The first screen for an invite opened in an iPhone browser. It does not use up the invite. */
export function InviteHomeScreenFirst({
  homeName,
  helperName,
  coOwner,
  url,
  onUseBrowser,
}: {
  homeName: string;
  helperName: string;
  coOwner: boolean;
  url: string;
  onUseBrowser: () => void;
}) {
  const [copied, setCopied] = useState('');
  return (
    <div className="onboard">
      <div className="onboard-card stack" data-testid="invite-homescreen-first">
        <p className="kicker">Homebook</p>
        <h1 className="page-title">Put {homeName} on your Home Screen</h1>
        <p className="lede">
          {coOwner ? `${helperName}, you are invited to share this home.` : `${helperName}, this home invited you.`}
        </p>
        <section className="card stack">
          <IosSteps
            last={coOwner
              ? `Open the new Homebook icon. ${homeName} opens there, with no password.`
              : `Open the new Homebook icon, then sign in there with your email once.`}
          />
        </section>
        {coOwner ? <p className="muted" style={{ margin: 0 }}>This invite opens once, so open it from the icon first.</p> : null}
        <button type="button" className="btn btn-ghost" data-testid="invite-use-browser" onClick={onUseBrowser}>
          Use this browser instead
        </button>
        <details className="muted">
          <summary>Already have a Homebook icon?</summary>
          <p>Each icon keeps its own sign-in. Use the new icon and delete the old one, or copy this link and paste it in the old one.</p>
          <button
            type="button"
            className="btn btn-small btn-ghost"
            data-testid="invite-copy-link"
            onClick={() => void copyText(url).then((ok) => setCopied(ok ? 'Copied!' : 'Copy failed'))}
          >
            {copied || 'Copy invite link'}
          </button>
        </details>
      </div>
    </div>
  );
}

/** For someone who joined in an iPhone browser and now wants the icon. The icon needs its own sign-in. */
export function OwnHomeScreenLink({ homeId, name }: { homeId: string; name: string }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <section className="card stack" data-testid="invite-own-homescreen">
      <h2 style={{ margin: 0 }}>Want an icon on your Home Screen?</h2>
      <p className="muted" style={{ margin: 0 }}>iPhone keeps a separate sign-in for icons. Homebook makes a one-time link that signs the icon in as you.</p>
      {error ? <p className="notice">{error}</p> : null}
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError('');
          void createOwnHomeScreenInvite(homeId, name)
            .then((token) => navigate(`/invite/${token}`, { replace: true }))
            .catch((caught: unknown) => {
              setError(caught instanceof Error ? caught.message : 'The Home Screen link could not be made. Try again.');
              setBusy(false);
            });
        }}
      >
        {busy ? 'Making your link…' : 'Put Homebook on my Home Screen'}
      </button>
    </section>
  );
}

export function InviteHomeScreenPrompt() {
  const [mode, setMode] = useState<InstallMode>('manual');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const read = () => {
      setMode(installMode({ standalone: isStandaloneApp(), ios: isIosDevice(), canPrompt: canInstallPrompt() }));
    };
    read();
    return subscribeInstall(read);
  }, []);

  if (!shouldOfferInviteHomeScreenPrompt() || mode === 'installed') return null;

  return (
    <section className="card stack" data-testid="invite-homescreen-prompt">
      <h2 style={{ margin: 0 }}>Add Homebook to your Home Screen</h2>
      {mode === 'ios' ? (
        <IosSteps last="Open the new Homebook icon, then sign in there with your email once. iPhone keeps a separate sign-in for icons." />
      ) : (
        <>
          <ol className="install-steps">
            <li>Open the browser menu and choose Install app, or Add to Home Screen.</li>
            <li>Open Homebook from the new icon.</li>
          </ol>
          <p className="muted" style={{ margin: 0 }}>{HOME_SCREEN_ANDROID_COPY}</p>
        </>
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
      {message ? <p className="notice">{message}</p> : null}
    </section>
  );
}

/** An icon that is signed out can open an invite link copied from WhatsApp or the browser. */
export function InviteHomeScreenClaim() {
  const navigate = useNavigate();
  const [paste, setPaste] = useState('');
  const [message, setMessage] = useState('');

  if (!isStandaloneApp()) return null;

  return (
    <form
      className="card stack"
      data-testid="invite-homescreen-claim"
      onSubmit={(event) => {
        event.preventDefault();
        const token = inviteTokenFromText(paste);
        if (token) navigate(`/invite/${token}`);
        else setMessage('Paste the whole invite link. It has /invite/ in it.');
      }}
    >
      <h2 style={{ margin: 0 }}>Have an invite link?</h2>
      <label className="field">
        <span className="field-label">Invite link</span>
        <input value={paste} onChange={(event) => setPaste(event.target.value)} data-testid="invite-homescreen-paste" />
      </label>
      {message ? <p className="notice">{message}</p> : null}
      <button type="submit" className="btn" disabled={!paste.trim()}>Open invite</button>
    </form>
  );
}
