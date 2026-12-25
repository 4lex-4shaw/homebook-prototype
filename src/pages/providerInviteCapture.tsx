import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '../components/ui';
import { sessionEmail } from '../lib/account';
import { STORAGE_KEY } from '../data/load';
import { homeStateStorageKey, readMode } from '../lib/householdCache';
import { myProviderAccount } from '../lib/providerIdentityRemote';
import { shareProfileWithoutRate } from '../lib/providerInviteSession';
import { captureProviderInviteSession, peekProviderInviteSession } from '../lib/providerInviteSessionRemote';
import {
  clearPendingProviderInvite,
  rememberPendingProviderInvite,
} from '../lib/pendingProviderInvite';
import { TRADES, type TradeId } from '../lib/types';
import type { Provider, State } from '../lib/types';
import type { ProviderAccountProfile } from '../lib/providerIdentity';

function localProviderProfile(): ProviderAccountProfile | null {
  try {
    const key = readMode() === 'home' ? homeStateStorageKey() : STORAGE_KEY;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const state = JSON.parse(raw) as State;
    if (state.persona !== 'provider') return null;
    const provider = state.providers.find((row: Provider) => row.id === state.activeSpId);
    if (!provider) return null;
    return shareProfileWithoutRate({
      name: provider.name,
      kind: provider.kind,
      kinds: provider.kinds,
      trade: provider.trade,
      bio: provider.bio,
      phone: provider.phone,
      email: provider.email,
      durationMin: provider.durationMin,
      slotTemplates: provider.slotTemplates,
      language: provider.language,
      venmo: provider.venmo,
      zelle: provider.zelle,
    });
  } catch {
    return null;
  }
}

export function ProviderInviteCapturePage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState('Checking this invite QR…');
  const [error, setError] = useState('');
  const [homeName, setHomeName] = useState('this home');
  const [signedIn, setSignedIn] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState<ProviderAccountProfile>({});
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (token) rememberPendingProviderInvite(token);
  }, [token]);

  useEffect(() => {
    let stop = false;
    void (async () => {
      try {
        const session = await peekProviderInviteSession(token);
        if (stop) return;
        setHomeName(session.homeName || 'this home');
        if (session.status === 'expired' || Date.parse(session.expiresAt) <= Date.now()) {
          setExpired(true);
          setStatus('This invite QR has expired.');
          return;
        }
        if (session.status !== 'open') {
          setError('This invite QR was already used.');
          setStatus('');
          return;
        }
        setStatus('Share your Provider profile with the homeowner. Hourly rate stays with each home.');
        const email = await sessionEmail().catch(() => null);
        const local = localProviderProfile();
        if (!stop) setSignedIn(Boolean(email) || readMode() === 'demo' || Boolean(local));
        if (readMode() === 'home' && email) {
          const account = await myProviderAccount().catch(() => null);
          if (!stop && account) {
            setProfile(shareProfileWithoutRate({
              ...account.profile,
              phone: account.profile.phone || account.phone,
              email: account.profile.email || account.email,
            }));
          } else if (!stop && local) {
            setProfile(local);
          }
        } else if (!stop && local) {
          setProfile(local);
        }
      } catch (caught) {
        if (!stop) setError(caught instanceof Error ? caught.message : 'This invite QR could not be opened.');
      }
    })();
    return () => {
      stop = true;
    };
  }, [token]);

  const share = async () => {
    setBusy(true);
    setError('');
    try {
      await captureProviderInviteSession(token, profile);
      clearPendingProviderInvite();
      setDone(true);
      setStatus('Profile shared. The homeowner will set the hourly rate for this home.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The profile could not be shared.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-lg" data-testid="provider-invite-capture">
      <PageHeader
        kicker="Provider invite"
        title={done ? 'Profile shared' : `Join ${homeName}`}
        lede={status}
        back={{ to: '/', label: 'Home' }}
      />
      {expired ? <p className="notice notice-bad">Ask the homeowner to generate a new QR code.</p> : null}
      {error ? <p className="notice notice-bad">{error}</p> : null}
      {!signedIn && !done && !expired ? (
        <div className="stack">
          <p className="muted">Sign in to share your Provider profile. This QR stays valid for 15 minutes.</p>
          <button className="btn" type="button" onClick={() => navigate('/?signin=1')}>Sign in to continue</button>
        </div>
      ) : null}
      {signedIn && !done && !expired && !error ? (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void share();
          }}
        >
          <label className="field">
            <span className="field-label">Name</span>
            <input value={profile.name ?? ''} onChange={(event) => setProfile((current) => ({ ...current, name: event.target.value }))} />
          </label>
          <label className="field">
            <span className="field-label">Phone number</span>
            <input value={profile.phone ?? ''} onChange={(event) => setProfile((current) => ({ ...current, phone: event.target.value }))} />
          </label>
          <label className="field">
            <span className="field-label">Email Address</span>
            <input value={profile.email ?? ''} onChange={(event) => setProfile((current) => ({ ...current, email: event.target.value }))} />
          </label>
          <fieldset className="field">
            <legend className="field-label">Provider types</legend>
            <div className="cluster">
              {TRADES.map((trade) => {
                const selected = (profile.kinds ?? (profile.trade ? [profile.trade] : [])).includes(trade.id);
                return (
                  <button
                    key={trade.id}
                    type="button"
                    className={`hb-pill${selected ? ' hb-pill-dark' : ''}`}
                    aria-pressed={selected}
                    onClick={() => {
                      const current = (profile.kinds ?? (profile.trade ? [profile.trade] : [])) as string[];
                      const next = selected ? current.filter((row) => row !== trade.id) : [...current, trade.id];
                      setProfile((row) => ({ ...row, kinds: next, trade: next[0] as TradeId | undefined, kind: next[0] }));
                    }}
                  >
                    {trade.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <p className="muted">Hourly rate is set by the homeowner for this home and is never shared from another home.</p>
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Sharing…' : 'Share profile'}</button>
        </form>
      ) : null}
      {done ? <Link className="btn" to="/">Done</Link> : null}
    </div>
  );
}
