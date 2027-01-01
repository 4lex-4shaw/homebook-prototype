import { useEffect, useState } from 'react';
import {
  canOfferPasskeyUi,
  passkeySignInLabel,
  signInWithAccountPasskey,
  webAuthnAvailable,
} from '../lib/passkeyAuth';

export function PasskeySignInButton({
  onError,
}: {
  onError?: (message: string) => void;
}) {
  // Show the button as soon as the browser can do WebAuthn. Hide it only after
  // the project probe confirms passkeys are disabled. Starting hidden made the
  // sign-in screen look like Face ID was missing after Log out.
  const [visible, setVisible] = useState(() => webAuthnAvailable());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [label] = useState(() => passkeySignInLabel());

  useEffect(() => {
    let stop = false;
    if (!webAuthnAvailable()) {
      setVisible(false);
      return;
    }
    void canOfferPasskeyUi({ fresh: true }).then((ok) => {
      if (!stop) setVisible(ok);
    }).catch(() => {
      if (!stop) setVisible(webAuthnAvailable());
    });
    return () => {
      stop = true;
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    void (async () => {
      const available = await window.PublicKeyCredential?.isConditionalMediationAvailable?.().catch(() => false);
      if (!available || controller.signal.aborted) return;
      const result = await signInWithAccountPasskey({ mediation: 'conditional', signal: controller.signal });
      if (result.ok || result.cancelled || result.disabled) return;
    })();
    return () => controller.abort();
  }, [visible, onError]);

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
