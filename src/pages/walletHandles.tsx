import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ScreenHeader } from '../components/V3Header';
import { useToast } from '../components/ui';
import { withOwnerHandles } from '../lib/ownerHandles';
import { pushSharedHomeNow } from '../lib/sharedPhoto';
import { useStore } from '../lib/store';

export function WalletHandlesPage() {
  const { state, replaceState } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const profile = state.ownerProfile;
  const [venmo, setVenmo] = useState(profile?.venmo ?? '');
  const [zelle, setZelle] = useState(profile?.zelle ?? '');
  const [busy, setBusy] = useState(false);

  const save = () => {
    const next = withOwnerHandles(state, { venmo, zelle });
    replaceState(next);
    setBusy(true);
    void pushSharedHomeNow(next)
      .catch(() => undefined)
      .finally(() => {
        setBusy(false);
        toast('Payment handles saved');
        navigate('/wallet');
      });
  };

  return (
    <div className="stack-lg v3-flow-page wallet-handles" data-testid="wallet-handles">
      <ScreenHeader title="Payment Handles" sub="Wallet · Venmo and Zelle" backTo="/wallet" />
      <p className="muted" style={{ margin: 0 }}>
        Saved with this home. Venmo and Zelle open outside Homebook. No payment is taken here.
      </p>
      <div className="card stack">
        <label className="field">
          <span className="field-label">Venmo Handle</span>
          <span className="hb-input">
            <input
              className="hb-mono"
              value={venmo.startsWith('@') ? venmo : venmo ? `@${venmo}` : ''}
              onChange={(event) => setVenmo(event.target.value.replace(/^@/, ''))}
              placeholder="@your-venmo"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-label="Venmo Handle"
            />
          </span>
        </label>
        <label className="field">
          <span className="field-label">Zelle Email or Phone</span>
          <span className="hb-input">
            <input
              value={zelle}
              onChange={(event) => setZelle(event.target.value)}
              placeholder="Email or phone"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-label="Zelle Email or Phone"
            />
          </span>
        </label>
      </div>
      <div className="v3-bottom-cta">
        <button className="btn btn-block" type="button" onClick={save} disabled={busy}>
          {busy ? 'Saving…' : 'Save handles'}
        </button>
      </div>
    </div>
  );
}
