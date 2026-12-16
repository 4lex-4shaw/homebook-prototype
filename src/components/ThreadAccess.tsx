import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CONFIRM_EMAIL_COPY, claimHome, isExistingAccountError, isUnconfirmedAuthError, passwordProblem, requestPasswordReset, signInAccount, signUpAccount } from '../lib/account';
import { ResendConfirmation } from './ResendConfirmation';
import { PasswordField, passwordEntry } from './PasswordField';
import { useHousehold } from '../lib/householdContext';
import { deliverUnsent, loadThreadGate, threadNotice, type ThreadGate } from '../lib/homeMessages';
import { useStore } from '../lib/store';
import type { Provider } from '../lib/types';

export function ThreadAccess({ provider }: { provider: Provider }) {
  const { demo, recoveryKey } = useHousehold();
  const { state, markDelivery } = useStore();
  const [gate, setGate] = useState<ThreadGate | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [purpose, setPurpose] = useState<'sign-in' | 'create'>('sign-in');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [existingAccount, setExistingAccount] = useState(false);

  const refresh = () => {
    const messages = state.messages.filter((message) => {
      const thread = state.threads.find((row) => row.id === message.threadId);
      return thread?.spId === provider.id;
    });
    return deliverUnsent({ provider, messages }).then((result) => {
      markDelivery(result.updates);
      setGate(result.gate);
      return result.notice;
    });
  };

  useEffect(() => {
    if (demo) return;
    let stop = false;
    void loadThreadGate(provider.id).then((next) => {
      if (!stop) setGate(next);
    });
    return () => {
      stop = true;
    };
  }, [demo, provider.id, state.messages.length]);

  if (demo || !gate) return null;
  const notice = threadNotice(provider.name, gate);
  const stuck = state.messages.find((message) => {
    const thread = state.threads.find((row) => row.id === message.threadId);
    return thread?.spId === provider.id && message.pending !== false && message.sendError;
  })?.sendError ?? '';
  const text = note || notice.text || stuck;
  if (!text && notice.action === 'none') return null;

  const run = (task: () => Promise<string>) => {
    setBusy(true);
    setNote('');
    setNeedsConfirm(false);
    setExistingAccount(false);
    void task()
      .then((line) => setNote(line))
      .catch((caught: unknown) => {
        setNote(caught instanceof Error ? caught.message : 'That did not work.');
        setNeedsConfirm(isUnconfirmedAuthError(caught));
        setExistingAccount(isExistingAccountError(caught));
      })
      .finally(() => setBusy(false));
  };

  return (
    <div className="notice stack">
      {text ? <p style={{ margin: 0 }}>{text}</p> : null}
      {notice.action === 'sign-in' ? (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            if (purpose === 'create') {
              const problem = passwordProblem(password);
              if (problem) {
                setNote(problem);
                return;
              }
              run(async () => {
                const pending = await signUpAccount(email, password);
                if (pending) return pending;
                if (recoveryKey) await claimHome(recoveryKey);
                return (await refresh()) || 'Account ready. Messages saved on the server are marked Sent.';
              });
              return;
            }
            run(async () => {
              await signInAccount(email, password);
              if (recoveryKey) await claimHome(recoveryKey);
              return (await refresh()) || 'Signed in. Messages saved on the server are marked Sent.';
            });
          }}
        >
          <label className="field">
            <span className="field-label">Email</span>
            <input type="email" value={email} autoComplete="username" onChange={(event) => setEmail(event.target.value)} required />
          </label>
          <PasswordField
            key={purpose}
            label="Password"
            value={password}
            onChange={setPassword}
            required
            {...passwordEntry(purpose)}
          />
          <div className="cluster">
            <button className="btn btn-small" type="submit" disabled={busy}>
              {purpose === 'create' ? (busy ? 'Creating account…' : 'Create account') : (busy ? 'Signing in…' : 'Sign in')}
            </button>
            <button
              className="btn btn-small btn-ghost"
              type="button"
              disabled={busy}
              onClick={() => {
                setPurpose(purpose === 'sign-in' ? 'create' : 'sign-in');
                setNote('');
                setNeedsConfirm(false);
                setExistingAccount(false);
              }}
            >
              {purpose === 'sign-in' ? 'Create an account' : 'Sign in instead'}
            </button>
            {existingAccount ? (
              <button
                className="btn btn-small btn-ghost"
                type="button"
                disabled={busy || !email.trim()}
                onClick={() => {
                  run(async () => {
                    await requestPasswordReset(email);
                    return 'If an account uses that email, the reset link is in that inbox.';
                  });
                }}
              >
                Forgot password
              </button>
            ) : null}
          </div>
          {note === CONFIRM_EMAIL_COPY || needsConfirm ? <ResendConfirmation email={email} disabled={busy} /> : null}
        </form>
      ) : null}
      {notice.action === 'claim' && recoveryKey ? (
        <button
          className="btn btn-small"
          type="button"
          disabled={busy}
          onClick={() => {
            run(async () => {
              await claimHome(recoveryKey);
              return (await refresh()) || 'This home is on your account.';
            });
          }}
        >
          {busy ? 'Claiming…' : 'Claim this home'}
        </button>
      ) : null}
      {notice.action === 'edit-email' ? (
        <Link className="btn btn-small" to={`/providers/${provider.id}/edit`}>Add an email</Link>
      ) : null}
      {notice.action === 'invite' ? (
        <button
          className="btn btn-small"
          type="button"
          disabled={busy}
          onClick={() => {
            run(async () => {
              const result = await deliverUnsent({
                provider,
                messages: state.messages.filter((message) => state.threads.some((thread) => thread.id === message.threadId && thread.spId === provider.id)),
                resend: true,
              });
              markDelivery(result.updates);
              setGate(result.gate);
              return result.notice;
            });
          }}
        >
          {busy ? 'Sending invite…' : 'Send invite'}
        </button>
      ) : null}
    </div>
  );
}
