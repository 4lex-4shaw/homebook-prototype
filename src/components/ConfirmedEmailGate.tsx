import { useEffect, useState } from 'react';
import { requestAccountEmail, sessionSignedIn, sessionVerifiedEmail } from '../lib/account';
import { persistAccountContacts } from '../lib/signupContacts';
import { sessionAccountPhone } from '../lib/signupPhone';
import { signupEmailProblem } from '../lib/signupContacts';
import { CONFIRM_EMAIL_COPY } from '../lib/account';
import { supabase } from '../lib/supabaseClient';

export function ConfirmedEmailGate({ onConfirmed }: { onConfirmed?: () => void }) {
  const [needed, setNeeded] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let stop = false;
    const refresh = async () => {
      const signedIn = await sessionSignedIn();
      const confirmed = signedIn ? await sessionVerifiedEmail() : '';
      if (stop) return;
      const block = signedIn && !confirmed;
      setNeeded(block);
      if (!block) onConfirmed?.();
    };
    void refresh();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'USER_UPDATED' || event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') {
        void refresh();
      }
    });
    return () => {
      stop = true;
      data.subscription.unsubscribe();
    };
  }, [onConfirmed]);

  if (!needed) return null;

  return (
    <form
      className="card stack"
      data-testid="confirmed-email-gate"
      onSubmit={(event) => {
        event.preventDefault();
        const problem = signupEmailProblem(email);
        if (problem) {
          setError(problem);
          return;
        }
        setBusy(true);
        setError('');
        void requestAccountEmail(email)
          .then(async () => {
            const phone = await sessionAccountPhone().catch(() => '');
            if (phone) await persistAccountContacts({ email, phone }).catch(() => undefined);
            setNotice(CONFIRM_EMAIL_COPY);
          })
          .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The email address could not be saved.'))
          .finally(() => setBusy(false));
      }}
    >
      <h2 style={{ margin: 0 }}>Add and verify an email address</h2>
      <p className="muted" style={{ margin: 0 }}>Homebook needs a confirmed email before this account can finish setup or join a home.</p>
      <label className="field">
        <span className="field-label">Email</span>
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} data-testid="confirmed-email-input" />
      </label>
      {notice ? <p className="notice">{notice}</p> : null}
      {error ? <p className="notice">{error}</p> : null}
      <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Send confirmation'}</button>
    </form>
  );
}

export function useConfirmedEmailReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let stop = false;
    const refresh = async () => {
      const signedIn = await sessionSignedIn();
      if (!signedIn) {
        if (!stop) setReady(true);
        return;
      }
      const confirmed = await sessionVerifiedEmail();
      if (!stop) setReady(Boolean(confirmed));
    };
    void refresh();
    const { data } = supabase.auth.onAuthStateChange(() => {
      void refresh();
    });
    return () => {
      stop = true;
      data.subscription.unsubscribe();
    };
  }, []);
  return ready;
}
