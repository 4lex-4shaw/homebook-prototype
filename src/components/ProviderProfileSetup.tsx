import { useEffect, useState } from 'react';
import { forgetAccountHomesCache, sessionSignedIn } from '../lib/account';
import type { ProviderAccountProfile } from '../lib/providerIdentity';
import { ensureProviderAccount, myProviderAccount } from '../lib/providerIdentityRemote';
import { TRADES, tradeIdFromStored, tradeLabel } from '../lib/providers';
import { notifyHomesChanged } from '../lib/removeHome';
import { persistAccountContacts, sessionAccountEmail, signupContactsProblem } from '../lib/signupContacts';
import { sessionAccountPhone } from '../lib/signupPhone';
import type { TradeId } from '../lib/types';
import { ProviderQrShare } from './ProviderQrShare';
import { SignupContactFields } from './SignupContactFields';
import { OwnPhoneVerify } from './OwnPhoneVerify';

export function knownTrades(profile: ProviderAccountProfile): TradeId[] {
  const listed = profile.kinds?.length ? profile.kinds : [profile.trade ?? profile.kind ?? ''];
  const ids = listed.flatMap((value) => {
    const id = tradeIdFromStored(value);
    return id ? [id] : [];
  });
  return TRADES.filter((trade) => ids.includes(trade.id)).map((trade) => trade.id);
}

function saveProblem(caught: unknown): string {
  const message = caught instanceof Error ? caught.message : '';
  if (/provider keys conflict/i.test(message)) return 'That phone or email is already on another provider account.';
  if (/sign in first|permission denied|jwt/i.test(message)) return 'Sign in to save your provider profile.';
  return 'Could not save your provider profile. Try again.';
}

/** The account's own provider profile, editable before any home has invited this person. */
export function ProviderProfileSetup() {
  const [profile, setProfile] = useState<ProviderAccountProfile>({});
  const [name, setName] = useState('');
  const [trades, setTrades] = useState<TradeId[]>([]);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [venmo, setVenmo] = useState('');
  const [zelle, setZelle] = useState('');
  const [shareCode, setShareCode] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stop = false;
    void (async () => {
      const [account, accountEmail, accountPhone] = await Promise.all([
        myProviderAccount().catch(() => null),
        sessionAccountEmail(),
        sessionAccountPhone(),
      ]);
      if (stop) return;
      const current = account?.profile ?? {};
      const savedEmail = current.email || account?.email || '';
      const savedPhone = current.phone || account?.phone || '';
      // Keep anything typed while the profile was loading.
      setProfile(current);
      setName((value) => value || current.name || '');
      setTrades((value) => (value.length ? value : knownTrades(current)));
      setEmail((value) => value || savedEmail || accountEmail);
      setPhone((value) => value || savedPhone || accountPhone);
      setVenmo((value) => value || current.venmo || '');
      setZelle((value) => value || current.zelle || '');
      if (account && current.name && savedEmail && savedPhone) setShareCode(account.shareCode);
    })();
    return () => {
      stop = true;
    };
  }, []);

  const save = async () => {
    setSaved(false);
    const problem = !name.trim() ? 'Add your name.' : !trades.length ? 'Choose at least one service.' : signupContactsProblem({ email, phone });
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (!(await sessionSignedIn())) throw new Error('sign in first');
      const contacts = await persistAccountContacts({ email, phone });
      const account = await ensureProviderAccount({
        ...profile,
        ...contacts,
        name: name.trim(),
        kind: trades[0],
        trade: trades[0],
        kinds: trades,
        service: trades.map(tradeLabel).join(' · '),
        venmo: venmo.trim(),
        zelle: zelle.trim(),
      });
      if (!account) throw new Error('not saved');
      setProfile(account.profile);
      setShareCode(account.shareCode);
      setSaved(true);
      forgetAccountHomesCache();
      notifyHomesChanged();
    } catch (caught) {
      setError(saveProblem(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form
        className="card stack"
        data-testid="provider-profile-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className="muted" style={{ margin: 0 }}>Homes that invite you see this profile. Each home sets your rate.</p>
        <label className="field">
          <span className="field-label">Name</span>
          <input value={name} autoComplete="name" onChange={(event) => setName(event.target.value)} />
        </label>
        <fieldset className="field provider-services">
          <legend className="field-label">Services</legend>
          <div className="cluster">
            {TRADES.map((trade) => {
              const on = trades.includes(trade.id);
              return (
                <button
                  key={trade.id}
                  type="button"
                  className={on ? 'hb-pill' : 'hb-pill hb-pill-muted'}
                  aria-pressed={on}
                  onClick={() => setTrades(on ? trades.filter((id) => id !== trade.id) : [...trades, trade.id])}
                >
                  {trade.label}
                </button>
              );
            })}
          </div>
        </fieldset>
        <SignupContactFields email={email} phone={phone} onEmail={setEmail} onPhone={setPhone} />
        <OwnPhoneVerify defaultPhone={phone} testId="provider-own-phone" onContactSaved={setPhone} onVerified={setPhone} />
        <label className="field">
          <span className="field-label">Venmo (optional)</span>
          <input value={venmo} autoCapitalize="none" onChange={(event) => setVenmo(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Zelle email or phone (optional)</span>
          <input value={zelle} autoCapitalize="none" onChange={(event) => setZelle(event.target.value)} />
        </label>
        {error ? <p className="notice" role="alert" style={{ margin: 0 }}>{error}</p> : null}
        {saved ? <p className="muted" role="status" style={{ margin: 0 }}>Profile saved.</p> : null}
        <button className="btn btn-block" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save provider profile'}</button>
      </form>
      {shareCode ? <ProviderQrShare key={shareCode} /> : null}
    </>
  );
}
