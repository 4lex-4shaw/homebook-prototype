import { useEffect, useRef, useState } from 'react';
import {
  abortConditionalPasskeyRequest,
  canOfferPasskeyUi,
  passkeySignInLabel,
  signInWithAccountPasskey,
  startConditionalPasskeySignIn,
  stopConditionalPasskeySignIn,
  webAuthnAvailable,
} from '../lib/passkeyAuth';

export function PasskeySignInButton({
  onError,
}: {
  onError?: (message: string) => void;
}) {
  // Show the button as soon as the browser can do WebAuthn. Hide it only after
  // the project probe confirms passkeys are disabled.
  const [visible, setVisible] = useState(() => webAuthnAvailable());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [label] = useState(() => passkeySignInLabel());
  const owner = useRef(Symbol('passkey-sign-in'));
  const onScreen = useRef(true);

  const armConditional = () => {
    if (!onScreen.current || !webAuthnAvailable()) return;
    void (async () => {
      const available = await window.PublicKeyCredential?.isConditionalMediationAvailable?.().catch(() => false);
      if (!available || !onScreen.current) return;
      const result = await startConditionalPasskeySignIn(owner.current);
      // Success sets the Auth session. Welcome and invite screens already land
      // through onAuthStateChange, the same path as the modal button.
      if (result.ok || result.cancelled || result.disabled) return;
    })();
  };

  useEffect(() => {
    onScreen.current = true;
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
      onScreen.current = false;
      stopConditionalPasskeySignIn(owner.current);
    };
  }, []);

  useEffect(() => {
    if (!visible) {
      stopConditionalPasskeySignIn(owner.current);
      return;
    }
    armConditional();
    return () => {
      stopConditionalPasskeySignIn(owner.current);
    };
  }, [visible]);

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
          void abortConditionalPasskeyRequest()
            .then(() => signInWithAccountPasskey())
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
            .finally(() => {
              setBusy(false);
              if (onScreen.current) armConditional();
            });
        }}
      >
        {busy ? 'Waiting for Face ID…' : label}
      </button>
      {error ? <p className="notice" data-testid="passkey-sign-in-error">{error}</p> : null}
      <p className="otp-or">— OR PHONE —</p>
    </div>
  );
}
