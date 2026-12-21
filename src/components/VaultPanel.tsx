import { useEffect, useMemo, useState } from 'react';
import { WifiQrCard } from './WifiQrCard';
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
  const [pin, setPin] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [secrets, setSecrets] = useState<VaultSecret[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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

  return (
    <section className="card stack vault-card" data-testid="access-vault">
      <div className="split">
        <div>
          <p className="kicker">Access vault</p>
          <h2 style={{ margin: 0 }}>Door, Wi-Fi, alarm</h2>
        </div>
        <span className={`chip ${canUnlock ? 'chip-ok' : 'chip-warn'}`} data-testid="vault-status">
          {canUnlock ? (unlocked ? 'Open' : 'Locked') : 'Visit lock'}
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
