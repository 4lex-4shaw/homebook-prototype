import { useEffect, useState } from 'react';
import { sessionAuthPhone, sessionPhoneAccount, sessionSignedIn, sessionUserId } from '../lib/account';
import { ADD_PHONE_PROMPT_COPY } from '../lib/phoneSignIn';
import { sessionAccountPhone } from '../lib/signupPhone';
import { formatDisplayPhone, PHONE_NOT_VERIFIED_COPY } from '../lib/phoneSignIn';
import { OwnPhoneVerify } from './OwnPhoneVerify';

const DISMISS_PREFIX = 'homebook.addPhonePromptDismissed.';

function dismissKey(userId: string): string {
  return `${DISMISS_PREFIX}${userId}`;
}

export function AddPhonePrompt() {
  const [open, setOpen] = useState(false);
  const [userId, setUserId] = useState('');
  const [contact, setContact] = useState('');

  useEffect(() => {
    let stop = false;
    void (async () => {
      const signedIn = await sessionSignedIn();
      if (!signedIn || stop) return;
      const phoneAccount = await sessionPhoneAccount();
      if (phoneAccount || stop) return;
      const verified = await sessionAuthPhone();
      if (verified || stop) return;
      const id = await sessionUserId();
      if (!id || stop) return;
      try {
        if (sessionStorage.getItem(dismissKey(id)) === '1') return;
      } catch {
        /* Private mode can refuse storage. */
      }
      const saved = await sessionAccountPhone();
      if (!stop) setContact(saved);
      setUserId(id);
      setOpen(true);
    })();
    return () => {
      stop = true;
    };
  }, []);

  if (!open) return null;

  return (
    <section className="card stack" data-testid="add-phone-prompt">
      <h2 style={{ margin: 0 }}>Add a phone for sign-in</h2>
      <p className="muted" style={{ margin: 0 }}>{ADD_PHONE_PROMPT_COPY}</p>
      {contact ? <p className="notice" data-testid="add-phone-unverified">{formatDisplayPhone(contact)} · {PHONE_NOT_VERIFIED_COPY}</p> : null}
      <OwnPhoneVerify defaultPhone={contact} testId="add-phone" onVerified={() => setOpen(false)} />
      <button
        className="btn btn-ghost"
        type="button"
        data-testid="dismiss-add-phone"
        onClick={() => {
          try {
            if (userId) sessionStorage.setItem(dismissKey(userId), '1');
          } catch {
            /* Private mode can refuse storage. */
          }
          setOpen(false);
        }}
      >
        Not now
      </button>
    </section>
  );
}
