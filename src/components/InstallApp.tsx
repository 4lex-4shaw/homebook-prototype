import { useEffect, useState } from 'react';
import { Modal } from './ui';
import {
  canInstallPrompt,
  canShareApp,
  homebookShareData,
  installMode,
  isIosDevice,
  isStandaloneApp,
  promptInstall,
  shareHomebook,
  subscribeInstall,
  type InstallMode,
} from '../lib/install';

export function InstallApp({ compact = false }: { compact?: boolean }) {
  const [mode, setMode] = useState<InstallMode>('manual');
  const [help, setHelp] = useState(false);
  const [message, setMessage] = useState('');
  const [shareReady, setShareReady] = useState(false);

  useEffect(() => {
    const read = () => {
      setMode(installMode({ standalone: isStandaloneApp(), ios: isIosDevice(), canPrompt: canInstallPrompt() }));
      setShareReady(canShareApp());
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
          <ol className="install-steps">
            {mode === 'ios' ? (
              <>
                <li>
                  <ShareLink ready={shareReady} /> opens the share sheet. Tap Add to Home Screen, then Add.
                </li>
                <li>Open the Homebook icon. It launches on its own, not in Safari.</li>
              </>
            ) : (
              <>
                <li>
                  {shareReady ? (
                    <>
                      <ShareLink ready /> opens the share sheet. Choose Install app, or Add to Home Screen.
                    </>
                  ) : (
                    'Open the browser menu and choose Install app, or Add to Home Screen.'
                  )}
                </li>
                <li>Open Homebook from the icon, not the browser tab.</li>
              </>
            )}
          </ol>
          <button type="button" className="btn" onClick={() => setHelp(false)}>
            Done
          </button>
        </Modal>
      ) : null}
    </>
  );
}

function ShareLink({ ready }: { ready: boolean }) {
  if (!ready) return <>Share</>;
  return (
    <a
      className="text-link"
      href={homebookShareData().url}
      onClick={(event) => {
        event.preventDefault();
        void shareHomebook();
      }}
    >
      Share
    </a>
  );
}
