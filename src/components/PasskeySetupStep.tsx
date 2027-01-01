import { useEffect, useState } from 'react';
import {
  PASSKEY_SETUP_COPY,
  accountHasPasskey,
  canOfferPasskeyUi,
  passkeySetupLabel,
  registerAccountPasskey,
} from '../lib/passkeyAuth';
import { loadAccountOnboarding } from '../lib/accountOnboarding';
import { sessionSignedIn } from '../lib/account';

export function PasskeySetupStep({
  onDone,
  force = false,
}: {
  onDone: () => void;
  /** When true, skip the new-account check and offer setup if this account has no passkey yet. */
  force?: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [label] = useState(() => passkeySetupLabel());

  useEffect(() => {
    let stop = false;
    void (async () => {
      const signedIn = await sessionSignedIn();
      if (!signedIn || stop) {
        onDone();
        return;
      }
      const offer = await canOfferPasskeyUi();
      if (!offer || stop) {
        onDone();
        return;
      }
      if (!force) {
        const status = await loadAccountOnboarding();
        if (stop) return;
        // Invite accept marks the account established immediately. First-run
        // completion is the signal that this is no longer a new account.
        if (status.completed) {
          onDone();
          return;
        }
      }
      const hasPasskey = await accountHasPasskey();
      if (stop) return;
      if (hasPasskey) {
        onDone();
        return;
      }
      setShow(true);
      setReady(true);
    })();
    return () => {
      stop = true;
    };
    // Run once when this step mounts after account creation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [force]);

  if (!ready || !show) return null;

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
        onClick={onDone}
      >
        Not now
      </button>
    </section>
  );
}

export function usePasskeySetupGate(active: boolean): { holding: boolean; finish: () => void } {
  const [holding, setHolding] = useState(active);
  useEffect(() => {
    setHolding(active);
  }, [active]);
  return {
    holding,
    finish: () => setHolding(false),
  };
}
