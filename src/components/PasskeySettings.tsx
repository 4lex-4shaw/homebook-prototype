import { useEffect, useState } from 'react';
import {
  PASSKEY_CHANGED_EVENT,
  PASSKEY_LAST_DELETE_COPY,
  canOfferPasskeyUi,
  deleteAccountPasskey,
  formatPasskeyWhen,
  listAccountPasskeys,
  passkeySetupLabel,
  registerAccountPasskey,
  renameAccountPasskey,
  type HomebookPasskey,
} from '../lib/passkeyAuth';

export function PasskeySettings() {
  const [available, setAvailable] = useState(false);
  const [rows, setRows] = useState<HomebookPasskey[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [draftName, setDraftName] = useState('');
  const [pendingDelete, setPendingDelete] = useState<HomebookPasskey | null>(null);
  const addLabel = passkeySetupLabel().replace(/^Set up/, 'Add');

  const reload = async () => {
    const offer = await canOfferPasskeyUi();
    setAvailable(offer);
    if (!offer) {
      setRows([]);
      return;
    }
    setRows(await listAccountPasskeys());
  };

  useEffect(() => {
    let stop = false;
    void reload().catch((caught: unknown) => {
      if (!stop) setError(caught instanceof Error ? caught.message : 'Could not load Face ID and passkeys.');
    });
    const onChange = () => {
      void reload().catch(() => undefined);
    };
    window.addEventListener(PASSKEY_CHANGED_EVENT, onChange);
    return () => {
      stop = true;
      window.removeEventListener(PASSKEY_CHANGED_EVENT, onChange);
    };
  }, []);

  if (!available) return null;

  return (
    <section className="card stack" data-testid="passkey-settings">
      <h2 style={{ margin: 0 }}>Face ID & passkeys</h2>
      <p className="muted" style={{ margin: 0 }}>
        Sign in with Face ID, Touch ID, or a device passkey. Homebook stores only a public key.
      </p>
      {rows.length === 0 ? (
        <p className="muted" data-testid="passkey-settings-empty" style={{ margin: 0 }}>
          No Face ID or passkey is registered yet. Sign-in uses a text code until you add one.
        </p>
      ) : (
        <ul className="stack" data-testid="passkey-settings-list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {rows.map((row) => (
            <li key={row.id} className="stack" data-testid={`passkey-row-${row.id}`}>
              {editingId === row.id ? (
                <label className="field">
                  <span className="field-label">Name</span>
                  <input
                    value={draftName}
                    onChange={(event) => setDraftName(event.target.value)}
                    data-testid="passkey-rename-input"
                    maxLength={120}
                  />
                </label>
              ) : (
                <strong>{row.friendlyName}</strong>
              )}
              <p className="muted" style={{ margin: 0 }}>
                Added {formatPasskeyWhen(row.createdAt)} · Last used {formatPasskeyWhen(row.lastUsedAt)}
              </p>
              <div className="cluster">
                {editingId === row.id ? (
                  <>
                    <button
                      className="btn btn-small"
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setBusy(true);
                        setError('');
                        void renameAccountPasskey(row.id, draftName)
                          .then(() => {
                            setEditingId('');
                            return reload();
                          })
                          .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not rename that passkey.'))
                          .finally(() => setBusy(false));
                      }}
                    >
                      Save name
                    </button>
                    <button className="btn btn-small btn-ghost" type="button" onClick={() => setEditingId('')}>Cancel</button>
                  </>
                ) : (
                  <>
                    <button
                      className="btn btn-small btn-ghost"
                      type="button"
                      data-testid="passkey-rename"
                      onClick={() => {
                        setEditingId(row.id);
                        setDraftName(row.friendlyName);
                      }}
                    >
                      Rename
                    </button>
                    <button
                      className="btn btn-small btn-ghost"
                      type="button"
                      data-testid="passkey-delete"
                      onClick={() => setPendingDelete(row)}
                    >
                      Delete
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {pendingDelete ? (
        <div className="notice" data-testid="passkey-delete-confirm">
          <p style={{ margin: 0 }}>
            {rows.length <= 1 ? PASSKEY_LAST_DELETE_COPY : `Delete ${pendingDelete.friendlyName}?`}
          </p>
          <div className="cluster">
            <button
              className="btn btn-small"
              type="button"
              data-testid="passkey-delete-confirm-button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setError('');
                void deleteAccountPasskey(pendingDelete.id)
                  .then(() => {
                    setPendingDelete(null);
                    return reload();
                  })
                  .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not delete that passkey.'))
                  .finally(() => setBusy(false));
              }}
            >
              Delete passkey
            </button>
            <button className="btn btn-small btn-ghost" type="button" onClick={() => setPendingDelete(null)}>Keep</button>
          </div>
        </div>
      ) : null}
      {error ? <p className="notice" data-testid="passkey-settings-error">{error}</p> : null}
      <button
        className="btn btn-block"
        type="button"
        data-testid="passkey-add-another"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError('');
          void registerAccountPasskey()
            .then((result) => {
              if (result.ok) return reload();
              if (result.cancelled) return;
              if (result.message) setError(result.message);
            })
            .finally(() => setBusy(false));
        }}
      >
        {busy ? 'Waiting for Face ID…' : rows.length ? 'Add another' : addLabel}
      </button>
    </section>
  );
}
