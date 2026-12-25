import { useEffect, useState } from 'react';
import {
  canInstallPrompt,
  isStandaloneApp,
  promptInstall,
  subscribeInstall,
} from '../lib/install';
import { SafariHomeScreenHandoff } from './SafariHomeScreenHandoff';
import { resolveHomeScreenGuide, type HomeScreenGuide, type HomeScreenGuideInput } from '../lib/homeScreenGuide';

export function AddToHomeScreenGuide({
  environment,
}: {
  environment?: HomeScreenGuideInput;
}) {
  const [guide, setGuide] = useState<HomeScreenGuide>(() => readGuide(environment));
  const [message, setMessage] = useState('');

  useEffect(() => {
    const read = () => setGuide(readGuide(environment));
    read();
    return subscribeInstall(read);
  }, [environment]);

  if (guide.kind === 'hidden') return null;

  return (
    <section className="card stack" data-testid="add-to-home-screen-guide" data-guide-kind={guide.kind}>
      <p className="kicker">Home Screen</p>
      <h2 style={{ margin: 0 }}>{guide.title}</h2>
      <p className="muted" style={{ margin: 0 }}>{guide.note}</p>
      {guide.kind === 'ios-browser' || guide.kind === 'ios-in-app' ? (
        <SafariHomeScreenHandoff
          nested
          phase="post-accept"
          environment={{
            userAgent: environment?.userAgent,
            ios: environment?.ios ?? true,
            standalone: environment?.standalone ?? false,
            native: environment?.native ?? false,
          }}
        />
      ) : null}
      {guide.kind === 'android' && guide.canPrompt ? (
        <button
          type="button"
          className="btn"
          data-testid="install-homebook"
          onClick={() => {
            void promptInstall().then((outcome) => {
              if (outcome === 'accepted') setMessage('Homebook is on your Home Screen. Open it from the icon.');
            });
          }}
        >
          Install Homebook
        </button>
      ) : null}
      {guide.kind === 'ios-browser' || guide.kind === 'ios-in-app' ? null : (
        <ol className="install-steps">
          {guide.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      {message ? <p className="notice">{message}</p> : null}
    </section>
  );
}

function readGuide(environment?: HomeScreenGuideInput): HomeScreenGuide {
  if (environment) return resolveHomeScreenGuide(environment);
  return resolveHomeScreenGuide({
    standalone: isStandaloneApp(),
    canPrompt: canInstallPrompt(),
  });
}
