import { useEffect, useState, type ReactNode } from 'react';
import { forgetAccountHomesCache, listAccountHomes, requestAccountEmail, sessionPhoneAccount, sessionSignedIn, sessionUserId, sessionVerifiedEmail } from '../lib/account';
import { persistAccountContacts } from '../lib/signupContacts';
import { sessionAccountPhone } from '../lib/signupPhone';
import { signupEmailProblem } from '../lib/signupContacts';
import { CONFIRM_EMAIL_COPY } from '../lib/account';
import { LogOutButton } from './LogOutButton';
import { syncMyProviderHomes } from '../lib/providerIdentityRemote';
import { notifyHomesChanged } from '../lib/removeHome';
import { supabase } from '../lib/supabaseClient';

let syncedReadyUser = '';

async function syncReadyProviderHomes(): Promise<void> {
  const signedIn = await sessionSignedIn();
  if (!signedIn) {
    syncedReadyUser = '';
    return;
  }
  const userId = await sessionUserId();
  if (!userId || syncedReadyUser === userId) return;
  syncedReadyUser = userId;
  try {
    await syncMyProviderHomes();
    forgetAccountHomesCache();
    await listAccountHomes({ fresh: true });
    notifyHomesChanged();
  } catch {
    syncedReadyUser = '';
  }
}

export function resetProviderHomeSyncForTests(): void {
  syncedReadyUser = '';
}

type GateState = 'checking' | 'ready' | 'blocked';

async function readGateState(): Promise<GateState> {
  try {
    const signedIn = await sessionSignedIn();
    if (!signedIn) return 'ready';
    const phoneAccount = await sessionPhoneAccount();
    if (!phoneAccount) return 'ready';
    const confirmed = await sessionVerifiedEmail();
    return confirmed ? 'ready' : 'blocked';
  } catch {
    return 'ready';
  }
}

function ConfirmedEmailForm({ onConfirmed }: { onConfirmed?: () => void }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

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
            onConfirmed?.();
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
      <LogOutButton />
    </form>
  );
}

export function ConfirmedEmailGate({ children, onConfirmed }: { children?: ReactNode; onConfirmed?: () => void }) {
  const [state, setState] = useState<GateState>('checking');

  useEffect(() => {
    let stop = false;
    const refresh = async () => {
      const next = await readGateState();
      if (stop) return;
      if (next === 'ready') void syncReadyProviderHomes();
      else syncedReadyUser = '';
      setState(next);
      if (next === 'ready') onConfirmed?.();
    };
    void refresh();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'USER_UPDATED' || event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'SIGNED_OUT') {
        void refresh();
      }
    });
    return () => {
      stop = true;
      data.subscription.unsubscribe();
    };
  }, [onConfirmed]);

  if (state === 'checking') return null;
  if (state === 'blocked') return <ConfirmedEmailForm onConfirmed={onConfirmed} />;
  return children ?? null;
}

export function useConfirmedEmailReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let stop = false;
    const refresh = async () => {
      const next = await readGateState();
      if (!stop) setReady(next === 'ready');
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
