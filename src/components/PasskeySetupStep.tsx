import { useEffect, useState } from 'react';
import {
  PASSKEY_SETUP_COPY,
  accountHasPasskey,
  canOfferPasskeyUi,
  passkeySetupLabel,
  registerAccountPasskey,
} from '../lib/passkeyAuth';
import { loadAccountOnboarding, skipPasskeySetup } from '../lib/accountOnboarding';
import { sessionSignedIn } from '../lib/account';

export function PasskeySetupStep({
  onDone,
  onVisible,
  force = false,
}: {
  onDone: () => void;
  onVisible?: (visible: boolean) => void;
  /** When true, skip the new-account check and offer setup if this account has no passkey yet. */
  force?: boolean;
}) {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [label] = useState(() => passkeySetupLabel());

  useEffect(() => {
    let stop = false;
    const finishHidden = () => {
      if (stop) return;
      setShow(false);
      onVisible?.(false);
      onDone();
    };
    void (async () => {
      const signedIn = await sessionSignedIn();
      if (!signedIn || stop) {
        finishHidden();
        return;
      }
      const offer = await canOfferPasskeyUi();
      if (!offer || stop) {
        finishHidden();
        return;
      }
      const status = await loadAccountOnboarding();
      if (stop) return;
      if (!force && (status.completed || status.passkeySetupSkipped || status.passkeyRegistered)) {
        finishHidden();
        return;
      }
      if (status.passkeySetupSkipped || status.passkeyRegistered) {
        finishHidden();
        return;
      }
      const hasPasskey = await accountHasPasskey();
      if (stop) return;
      if (hasPasskey) {
        finishHidden();
        return;
      }
      setShow(true);
      onVisible?.(true);
    })();
    return () => {
      stop = true;
    };
    // Run once when this step mounts after account creation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [force]);

  if (!show) return null;

  return (
    <section className="card stack" data-testid="passkey-setup-step">
      <h2 style={{ margin: 0 }}>{label}</h2>
      <p className="muted" style={{ margin: 0 }}>{PASSKEY_SETUP_COPY}</p>
      {error ? <p className="notice" data-testid="passkey-setup-error">{error}</p> : null}
      <button
        className="btn btn-block"
        type="button"
        data-testid="passkey-setup-register"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError('');
          void registerAccountPasskey()
            .then((result) => {
              if (result.ok) {
                onVisible?.(false);
                onDone();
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
        data-testid="passkey-setup-skip"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError('');
          void skipPasskeySetup()
            .then(() => {
              onVisible?.(false);
              onDone();
            })
            .catch((caught: unknown) => {
              setError(caught instanceof Error ? caught.message : 'Could not save that choice.');
            })
            .finally(() => setBusy(false));
        }}
      >
        Not now
      </button>
    </section>
  );
}
