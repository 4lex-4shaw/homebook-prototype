import { useEffect, useState } from 'react';
import { Modal } from './ui';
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

export function InstallApp({ compact = false }: { compact?: boolean }) {
  const [mode, setMode] = useState<InstallMode>('manual');
  const [help, setHelp] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const read = () => {
      setMode(installMode({ standalone: isStandaloneApp(), ios: isIosDevice(), canPrompt: canInstallPrompt() }));
    };
    read();
    return subscribeInstall(read);
  }, []);

  if (mode === 'installed') return null;

  const install = async () => {
    setMessage('');
    if (mode === 'prompt') {
      const outcome = await promptInstall();
      if (outcome === 'accepted') setMessage('Homebook is on your home screen.');
      return;
    }
    setHelp(true);
  };

  const ios = mode === 'ios' ? iosInstallGuide(currentIosBrowser()) : null;

  return (
    <>
      {compact ? (
        <button type="button" className="btn btn-small" onClick={() => void install()}>
          Get the app
        </button>
      ) : (
        <section className="card stack install-card">
          <div>
            <p className="kicker">On your phone</p>
            <h2 style={{ margin: 0 }}>Get the app</h2>
            <p className="muted" style={{ margin: '6px 0 0' }}>
              Opens from your home screen, not in Safari.
            </p>
          </div>
          <button type="button" className="btn" onClick={() => void install()}>
            Get the app
          </button>
          {message ? <p className="muted">{message}</p> : null}
        </section>
      )}
      {help ? (
        <Modal title="Add Homebook to your home screen" onClose={() => setHelp(false)}>
          <p className="kicker">Install</p>
          <h2 style={{ marginTop: 0 }}>Add Homebook to your home screen</h2>
          {ios ? (
            <>
              <p className="install-note">{ios.note}</p>
              {ios.showSafariBar ? <SafariBar /> : null}
              <ol className="install-steps">
                {ios.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </>
          ) : (
            <ol className="install-steps">
              <li>Open the browser menu and choose Install app, or Add to Home Screen.</li>
              <li>Open Homebook from the icon, not the browser tab.</li>
            </ol>
          )}
          <button type="button" className="btn" onClick={() => setHelp(false)}>
            Done
          </button>
        </Modal>
      ) : null}
    </>
  );
}

export function SafariBar() {
  return (
    <figure className="safari-cue">
      <div className="safari-bar">
        <span className="safari-url">Safari</span>
        <span className="safari-more">
          <DotsIcon />
        </span>
      </div>
      <figcaption>Beside the address bar. If you already see <ShareIcon /> Share there, tap that instead.</figcaption>
    </figure>
  );
}

function DotsIcon() {
  return (
    <svg className="safari-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="6" cy="12" r="1.6" fill="currentColor" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      <circle cx="18" cy="12" r="1.6" fill="currentColor" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg className="safari-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4v10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M8 8 12 4l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6 12v7.2c0 .7.6 1.3 1.3 1.3h9.4c.7 0 1.3-.6 1.3-1.3V12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
