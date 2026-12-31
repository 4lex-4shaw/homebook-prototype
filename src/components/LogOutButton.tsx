import { useState } from 'react';
import { signOutAccount } from '../lib/account';
import { goToSignInAfterLogout } from '../lib/sessionCleanup';
import { Modal } from './ui';

export function LogOutButton({ className = 'btn btn-ghost' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const finish = async (scope: 'local' | 'global') => {
    setBusy(true);
    setError('');
    try {
      await signOutAccount(scope);
      goToSignInAfterLogout();
    } catch (caught) {
      setBusy(false);
      setError(caught instanceof Error ? caught.message : 'Could not log out. Try again.');
    }
  };

  return (
    <>
      <button
        type="button"
        className={className}
        data-testid="log-out"
        onClick={() => {
          setError('');
          setOpen(true);
        }}
      >
        Log out
      </button>
      {open ? (
        <Modal title="Log out of Homebook?" onClose={() => { if (!busy) setOpen(false); }}>
          <div className="stack" data-testid="log-out-confirm">
            <h2 style={{ margin: 0 }}>Log out of Homebook?</h2>
            <p className="muted" style={{ margin: 0 }}>This device will forget the signed-in home until you sign in again.</p>
            {error ? <p className="notice" role="alert">{error}</p> : null}
            <button
              type="button"
              className="btn btn-danger"
              data-testid="log-out-this-device"
              disabled={busy}
              onClick={() => { void finish('local'); }}
            >
              {busy ? 'Logging out…' : 'Log out'}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              data-testid="log-out-all-devices"
              disabled={busy}
              onClick={() => { void finish('global'); }}
            >
              Log out of all devices
            </button>
            <button type="button" className="btn btn-soft" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
