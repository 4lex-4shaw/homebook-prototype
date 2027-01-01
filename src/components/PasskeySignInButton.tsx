import { useEffect, useState } from 'react';
import {
  canOfferPasskeyUi,
  passkeySignInLabel,
  signInWithAccountPasskey,
} from '../lib/passkeyAuth';

export function PasskeySignInButton({
  onError,
}: {
  onError?: (message: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [label] = useState(() => passkeySignInLabel());

  useEffect(() => {
    let stop = false;
    void canOfferPasskeyUi({ fresh: true }).then((ok) => {
      if (!stop) setVisible(ok);
    });
    return () => {
      stop = true;
    };
  }, []);

  if (!visible) return null;

  return (
    <div className="stack" data-testid="passkey-sign-in">
      <button
        className="btn btn-block"
        type="button"
        data-testid="passkey-sign-in-button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError('');
          onError?.('');
          void signInWithAccountPasskey()
            .then((result) => {
              if (result.ok || result.cancelled) return;
              if (result.disabled) {
                setVisible(false);
                return;
              }
              if (result.message) {
                setError(result.message);
                onError?.(result.message);
              }
            })
            .finally(() => setBusy(false));
        }}
      >
        {busy ? 'Waiting for Face ID…' : label}
      </button>
      {error ? <p className="notice" data-testid="passkey-sign-in-error">{error}</p> : null}
      <p className="otp-or">— OR PHONE —</p>
    </div>
  );
}
