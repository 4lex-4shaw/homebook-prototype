import { useEffect, useState } from 'react';
import { sessionSignedIn } from '../lib/account';
import {
  dismissPasskeyPrompt,
  loadAccountOnboarding,
  subscribeAccountOnboarding,
  watchAccountOnboarding,
} from '../lib/accountOnboarding';
import {
  PASSKEY_CHANGED_EVENT,
  PASSKEY_PROMPT_COPY,
  PASSKEY_PROMPT_TITLE,
  accountHasPasskey,
  canOfferPasskeyUi,
  passkeySetupLabel,
  registerAccountPasskey,
} from '../lib/passkeyAuth';

export function PasskeyPromptCard({ demo = false }: { demo?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [label] = useState(() => passkeySetupLabel());

  useEffect(() => {
    if (demo) return;
    let stop = false;
    const refresh = async () => {
      const signedIn = await sessionSignedIn();
      if (!signedIn || stop) {
        if (!stop) setVisible(false);
        return;
      }
      const offer = await canOfferPasskeyUi();
      if (!offer || stop) {
        if (!stop) setVisible(false);
        return;
      }
      const [status, hasPasskey] = await Promise.all([
        loadAccountOnboarding({ fresh: true }),
        accountHasPasskey(),
      ]);
      if (stop) return;
      setVisible(!hasPasskey && !status.passkeyRegistered && !status.passkeyPromptDismissed);
    };
    void refresh();
    const onPasskeys = () => {
      void refresh();
    };
    window.addEventListener(PASSKEY_CHANGED_EVENT, onPasskeys);
    const unsubscribe = subscribeAccountOnboarding(() => {
      void refresh();
    });
    const watch = watchAccountOnboarding(() => {
      void loadAccountOnboarding({ fresh: true }).then(() => refresh());
    });
    return () => {
      stop = true;
      window.removeEventListener(PASSKEY_CHANGED_EVENT, onPasskeys);
      unsubscribe();
      watch.unsubscribe();
    };
  }, [demo]);

  if (demo || !visible) return null;

  return (
    <section className="card stack" data-testid="passkey-home-prompt">
      <h2 style={{ margin: 0 }}>{PASSKEY_PROMPT_TITLE}</h2>
      <p className="muted" style={{ margin: 0 }}>{PASSKEY_PROMPT_COPY}</p>
      {error ? <p className="notice" data-testid="passkey-home-prompt-error">{error}</p> : null}
      <button
        className="btn btn-block"
        type="button"
        data-testid="passkey-home-prompt-setup"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError('');
          void registerAccountPasskey()
            .then((result) => {
              if (result.ok) {
                setVisible(false);
                return;
              }
              if (result.cancelled) return;
              if (result.message) setError(result.message);
            })
            .finally(() => setBusy(false));
        }}
      >
        {busy ? 'Waiting for Face ID…' : label}
      </button>
      <button
        className="btn btn-ghost btn-block"
        type="button"
        data-testid="passkey-home-prompt-dismiss"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError('');
          void dismissPasskeyPrompt()
            .then(() => setVisible(false))
            .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not save that choice.'))
            .finally(() => setBusy(false));
        }}
      >
        Not now
      </button>
    </section>
  );
}
