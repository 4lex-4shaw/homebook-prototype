import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { WifiQrCard } from './WifiQrCard';
import { useToast } from './ui';
import { useStore } from '../lib/store';
import { pushSharedHomeNow } from '../lib/sharedPhoto';
import { uid } from '../lib/time';
import { parseWifiSecret } from '../lib/wifiQr';
import {
  demoVault,
  ensureDemoVault,
  openEncryptedVault,
  persistEncryptedVault,
  readStoredVault,
  readVaultSettings,
  vaultLockCopy,
  writeVaultSettings,
  type VaultSecret,
} from '../lib/vault';
import {
  DEMO_VAULT_PIN,
  pinProblem,
  registerVaultPasskey,
  unlockWithPasskey,
  webAuthnAvailable,
} from '../lib/vaultCrypto';
import type { CategoryId, KbItem } from '../lib/types';

export function VaultPanel({
  demo,
  helper,
  windowOpen,
  visitWindowLock,
  onToggleLock,
}: {
  demo: boolean;
  helper: boolean;
  windowOpen: boolean;
  visitWindowLock: boolean;
  onToggleLock?: (next: boolean) => void;
}) {
  const { state, saveItem } = useStore();
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [secrets, setSecrets] = useState<VaultSecret[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newCategory, setNewCategory] = useState<'apartment_access' | 'wifi'>('apartment_access');
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const role = helper ? 'helper' : 'owner';
  const canUnlock = !helper || windowOpen;
  const lockCopy = vaultLockCopy({ role, open: windowOpen, visitWindowLock });

  useEffect(() => {
    if (!demo) return;
    void ensureDemoVault(DEMO_VAULT_PIN);
  }, [demo]);

  useEffect(() => {
    if (!unlocked) return;
    const timer = window.setTimeout(() => {
      setUnlocked(false);
      setSecrets([]);
    }, 90_000);
    return () => window.clearTimeout(timer);
  }, [unlocked]);

  const wifi = useMemo(() => secrets.find((row) => row.kind === 'wifi'), [secrets]);
  const accessNotes = useMemo(
    () => state.items.filter((item) => item.category === 'apartment_access' || item.category === 'wifi'),
    [state.items],
  );
  const liveWifi = useMemo(
    () => accessNotes.find((item) => item.category === 'wifi' && parseWifiSecret(item.body)),
    [accessNotes],
  );

  const reveal = async (nextPin: string) => {
    const problem = pinProblem(nextPin);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (!readStoredVault()) {
        await persistEncryptedVault(demo ? demoVault() : [], nextPin);
      }
      const rows = await openEncryptedVault(nextPin);
      setSecrets(rows);
      setUnlocked(true);
      setPin('');
    } catch {
      setError('That PIN did not match.');
    } finally {
      setBusy(false);
    }
  };

  const saveAccessNote = async () => {
    const title = newTitle.trim() || (newCategory === 'wifi' ? 'Wi-Fi' : 'Entry & door code');
    const body = newBody.trim();
    if (!body) {
      setError('Add the door code, Wi-Fi details, or entry steps.');
      return;
    }
    setBusy(true);
    setError('');
    const now = new Date().toISOString();
    const item: KbItem = {
      id: uid('kb'),
      title,
      body,
      category: newCategory as CategoryId,
      audienceMode: 'auto',
      audience: ['all'],
      providerIds: ['all'],
      images: [],
      createdAt: now,
      updatedAt: now,
    };
    if (!saveItem(item)) {
      setError('This browser is out of storage space.');
      setBusy(false);
      return;
    }
    void pushSharedHomeNow({ ...state, items: [item, ...state.items] }).catch(() => undefined);
    setNewTitle('');
    setNewBody('');
    setAdding(false);
    setBusy(false);
    toast('Entry details saved');
  };

  return (
    <section className="card stack vault-card" data-testid="access-vault">
      <div className="split">
        <div>
          <p className="kicker">Access vault</p>
          <h2 style={{ margin: 0 }}>Door, Wi-Fi, alarm</h2>
        </div>
        <span className={`chip ${canUnlock ? 'chip-ok' : 'chip-warn'}`} data-testid="vault-status">
          {canUnlock ? (demo ? (unlocked ? 'Open' : 'Locked') : 'Open') : 'Visit lock'}
        </span>
      </div>
      <p className="muted" style={{ margin: 0 }}>{lockCopy}</p>
      {!helper ? (
        <label className="split vault-lock-toggle">
          <span>Visit lock</span>
          <input
            type="checkbox"
            checked={visitWindowLock}
            onChange={(event) => {
              writeVaultSettings({ visitWindowLock: event.target.checked });
              onToggleLock?.(event.target.checked);
            }}
          />
        </label>
      ) : null}
      {!canUnlock ? (
        <p className="notice" data-testid="vault-helper-locked">Codes open 30 minutes before a visit and close 30 minutes after.</p>
      ) : !demo ? (
        <div className="stack" data-testid="vault-live-access">
          {accessNotes.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              {helper ? 'No entry or Wi-Fi notes shared with you yet.' : 'No door codes or Wi-Fi saved yet.'}
            </p>
          ) : (
            accessNotes.map((item) => (
              <div key={item.id} className="split">
                <div>
                  <strong>{item.title}</strong>
                  <div className="muted">{item.body}</div>
                </div>
                {!helper ? (
                  <Link to={`/knowledge/${item.id}`} className="btn btn-small btn-ghost">Edit</Link>
                ) : null}
              </div>
            ))
          )}
          {liveWifi ? <WifiQrCard value={liveWifi.body} /> : null}
          {!helper && !adding ? (
            <button type="button" className="btn btn-small" data-testid="vault-add-open" onClick={() => setAdding(true)}>
              Add entry or Wi-Fi
            </button>
          ) : null}
          {!helper && adding ? (
            <form
              className="stack"
              data-testid="vault-add-form"
              onSubmit={(event) => {
                event.preventDefault();
                void saveAccessNote();
              }}
            >
              <label className="field">
                <span className="field-label">Type</span>
                <select
                  value={newCategory}
                  onChange={(event) => setNewCategory(event.target.value as 'apartment_access' | 'wifi')}
                >
                  <option value="apartment_access">Apartment access / door code</option>
                  <option value="wifi">Wi-Fi</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Label</span>
                <input
                  value={newTitle}
                  onChange={(event) => setNewTitle(event.target.value)}
                  placeholder={newCategory === 'wifi' ? 'Home Wi-Fi' : 'Front door code'}
                />
              </label>
              <label className="field">
                <span className="field-label">Details</span>
                <textarea
                  value={newBody}
                  onChange={(event) => setNewBody(event.target.value)}
                  placeholder={newCategory === 'wifi' ? 'NetworkName · password123' : 'Keypad 1948#, lockbox on rail'}
                />
              </label>
              {error ? <p className="notice">{error}</p> : null}
              <div className="cluster">
                <button type="submit" className="btn btn-small" disabled={busy}>
                  {busy ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() => {
                    setAdding(false);
                    setError('');
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}
        </div>
      ) : unlocked ? (
        <div className="stack" data-testid="vault-unlocked">
          {secrets.map((row) => (
            <div key={row.id} className="split">
              <strong>{row.label}</strong>
              <span>{row.value}</span>
            </div>
          ))}
          {wifi ? <WifiQrCard value={wifi.value} /> : null}
          <button type="button" className="btn btn-small" onClick={() => { setUnlocked(false); setSecrets([]); }}>
            Hide
          </button>
        </div>
      ) : (
        <form
          className="stack"
          data-testid="vault-unlock"
          onSubmit={(event) => {
            event.preventDefault();
            void reveal(pin);
          }}
        >
          {webAuthnAvailable() ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                void (async () => {
                  const stored = readStoredVault();
                  if (stored?.credentialId && await unlockWithPasskey(stored.credentialId)) {
                    await reveal(demo ? DEMO_VAULT_PIN : pin);
                    return;
                  }
                  const id = await registerVaultPasskey('Homebook vault');
                  if (id && demo) {
                    await persistEncryptedVault(demoVault(), DEMO_VAULT_PIN, localStorage, id);
                    await reveal(DEMO_VAULT_PIN);
                  }
                })();
              }}
            >
              Face ID
            </button>
          ) : null}
          <label className="field">
            <span className="field-label">Device PIN</span>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
              aria-label="Device PIN"
            />
          </label>
          {demo ? <p className="faint" style={{ margin: 0 }}>Demo PIN 1948</p> : null}
          {error ? <p className="notice">{error}</p> : null}
          <button type="submit" className="btn" disabled={busy}>Unlock</button>
        </form>
      )}
    </section>
  );
}

export function currentVisitLock(): boolean {
  return readVaultSettings().visitWindowLock;
}
