import { useState } from 'react';
import { signOutAccount } from '../lib/account';
import { pendingSaveCount, waitForPendingSaves } from '../lib/pendingSaves';
import { goToSignInAfterLogout } from '../lib/sessionCleanup';
import { rememberAuthNotice } from '../lib/supabaseClient';
import { Modal } from './ui';

export function LogOutButton({ className = 'btn btn-ghost' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [unsynced, setUnsynced] = useState(false);
  const [error, setError] = useState('');

  const openDialog = async () => {
    setError('');
    setUnsynced(false);
    setOpen(true);
    setSaving(true);
    const finished = await waitForPendingSaves(5000);
    setSaving(false);
    setUnsynced(!finished || pendingSaveCount() > 0);
  };

  const finish = async (scope: 'local' | 'global') => {
    setBusy(true);
    setError('');
    try {
      const result = await signOutAccount(scope);
      if (result.warning) rememberAuthNotice(result.warning);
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
        onClick={() => { void openDialog(); }}
      >
        Log out
      </button>
      {open ? (
        <Modal title="Log out of Homebook?" onClose={() => { if (!busy) setOpen(false); }}>
          <div className="stack" data-testid="log-out-confirm">
            <h2 style={{ margin: 0 }}>Log out of Homebook?</h2>
            <p className="muted" style={{ margin: 0 }}>This device will forget the signed-in home until you sign in again.</p>
            {saving ? <p className="notice" data-testid="log-out-saving">Finishing saving...</p> : null}
            {unsynced ? <p className="notice" data-testid="log-out-unsynced">Some changes haven't synced yet and will be lost.</p> : null}
            {error ? <p className="notice" role="alert">{error}</p> : null}
            <button
              type="button"
              className="btn btn-danger"
              data-testid="log-out-this-device"
              disabled={busy || saving}
              onClick={() => { void finish('local'); }}
            >
              {busy ? 'Logging out…' : 'Log out'}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              data-testid="log-out-all-devices"
              disabled={busy || saving}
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
