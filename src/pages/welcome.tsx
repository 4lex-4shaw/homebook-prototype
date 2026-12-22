import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { generateHouseholdKey } from '../lib/household';
import { profileForPush } from '../lib/customerPhone';
import { homeCreate, homePush } from '../lib/householdRemote';
import {
  acceptInvites,
  claimHome,
  listAccountHomes,
  requestEmailOtp,
  requestPhoneOtp,
  sessionEmail,
  signInAccount,
  signInWithProvider,
  signOutAccount,
  verifyEmailOtp,
  verifyPhoneOtp,
  type AccountHome,
} from '../lib/account';
import { supabase } from '../lib/supabaseClient';
import { useHousehold } from '../lib/householdContext';
import { localAddressSuggestions, remoteAddressSuggestions, type AddressSuggestion } from '../lib/addressSuggest';
import { formatPostalAddress } from '../lib/address';
import { contactKind, DEMO_LINK_LABEL, homeNameFromAddress, nextOnboardingStep, oneStepHomeProblem, otpProblem } from '../lib/onboarding';
import { MAGIC_LINK_COPY, OTP_ALTERNATE_LABEL } from '../lib/inviteSignIn';
import { PasswordField, passwordEntry } from '../components/PasswordField';
import { clearHomeCache, readMeta } from '../lib/householdCache';
import { droppedCachedHome, dismissHomeNotice, readHomeNotice, readSeenAccountHomes, rememberAccountHomes, rememberHomeNotice } from '../lib/homeNotice';
import { acceptHomeTransfer, myJoinRequests, myTransferOffers, ownRequestLine, type OwnJoinRequest, type TransferOffer } from '../lib/joinHome';
import { LOST_ACCESS_COPY } from '../lib/syncFailure';
import { pendingInvitePath, readPendingInvite } from '../lib/pendingInvite';

export function Onboarding() {
  const { tryDemo, openKey, openAccountHome, closeHome } = useHousehold();
  const navigate = useNavigate();
  const [contact, setContact] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'welcome' | 'code' | 'home'>('welcome');
  const [showCode, setShowCode] = useState(false);
  const [session, setSession] = useState<string | null>(null);
  const [homes, setHomes] = useState<AccountHome[]>([]);
  const [address, setAddress] = useState('');
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [passwordMode, setPasswordMode] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [offers, setOffers] = useState<TransferOffer[]>([]);
  const [mine, setMine] = useState<OwnJoinRequest[]>([]);
  const [homeNotice, setHomeNotice] = useState(() => readHomeNotice());

  useEffect(() => {
    let stop = false;
    const load = async () => {
      const who = await sessionEmail();
      if (stop) return;
      setSession(who);
      const pending = readPendingInvite();
      if (who && pending) {
        navigate(pendingInvitePath(pending), { replace: true });
        return;
      }
      if (!who) {
        setHomes([]);
        setOffers([]);
        setMine([]);
        return;
      }
      await acceptInvites();
      try {
        const rows = await listAccountHomes();
        const ids = rows.map((home) => home.id);
        const cachedHomeId = readMeta()?.homeId ?? null;
        const dropped = droppedCachedHome({ cachedHomeId, seenIds: readSeenAccountHomes(), currentIds: ids });
        rememberAccountHomes(ids);
        if (dropped) {
          clearHomeCache();
          if (!readHomeNotice()) rememberHomeNotice(LOST_ACCESS_COPY);
          setHomeNotice(readHomeNotice());
        }
        if (!stop) setHomes(rows);
        if (!stop) setMine(await myJoinRequests());
        if (!stop) setOffers(await myTransferOffers().catch(() => []));
        if (!stop && rows.length === 0) setStep('home');
      } catch {
        if (!stop) setStep('home');
      }
    };
    void load();
    const { data } = supabase.auth.onAuthStateChange(() => void load());
    return () => {
      stop = true;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const local = localAddressSuggestions(address);
    setSuggestions(local);
    if (address.trim().length < 4) return;
    const timer = window.setTimeout(() => {
      void remoteAddressSuggestions(address).then((rows) => {
        if (rows.length) setSuggestions(rows);
      }).catch(() => undefined);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [address]);

  const signedIn = Boolean(session);
  const current = nextOnboardingStep({
    step: signedIn ? 'home' : step,
    channel: contactKind(contact) === 'phone' ? 'phone' : 'email',
    contact,
    signedIn,
    homeReady: false,
  });

  const startHome = () => {
    const problem = oneStepHomeProblem(address);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    void (async () => {
      const key = generateHouseholdKey();
      const label = homeNameFromAddress(address);
      await homeCreate(key, label, address.trim());
      await homePush(key, [], profileForPush({ name: label, address: address.trim(), phone: '', updated_at: new Date().toISOString() }));
      await claimHome(key);
      await openKey(key);
      navigate('/');
    })()
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not start the home.'))
      .finally(() => setBusy(false));
  };

  return (
    <div className="onboard">
      <div className="onboard-card stack-lg" data-testid="welcome-onboarding">
        <header className="stack">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">{signedIn ? 'Add your home' : 'Open your home'}</h1>
          <p className="lede">
            {signedIn
              ? 'One address is enough. You can add notes after you land on Today.'
              : 'A sign-in link by email, or a code by phone. No password to invent.'}
          </p>
          {homeNotice ? (
            <p className="notice" data-testid="home-notice">
              {homeNotice}{' '}
              <button
                className="btn btn-small btn-ghost"
                type="button"
                onClick={() => {
                  dismissHomeNotice();
                  setHomeNotice(null);
                }}
              >
                Dismiss
              </button>
            </p>
          ) : null}
        </header>

        {!signedIn && !passwordMode ? (
          <form
            className="card stack"
            onKeyDown={onFormKeyDown}
            onSubmit={(event) => {
              event.preventDefault();
              setError('');
              const kind = contactKind(contact);
              if (step === 'code' && kind === 'email' && !showCode) return;
              setNotice('');
              if (step === 'code') {
                const problem = otpProblem(code);
                if (problem) {
                  setError(problem);
                  return;
                }
                setBusy(true);
                const verify = kind === 'phone' ? verifyPhoneOtp(contact, code) : verifyEmailOtp(contact, code);
                void verify
                  .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'That code did not work.'))
                  .finally(() => setBusy(false));
                return;
              }
              if (!kind) {
                setError('Use an email or a phone number.');
                return;
              }
              setBusy(true);
              const send = kind === 'phone' ? requestPhoneOtp(contact) : requestEmailOtp(contact);
              void send
                .then(() => {
                  setStep('code');
                  setShowCode(kind === 'phone');
                  setNotice(kind === 'phone' ? 'Check your texts for the code.' : MAGIC_LINK_COPY);
                })
                .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send a code.'))
                .finally(() => setBusy(false));
            }}
          >
            <label className="field">
              <span className="field-label">Email or phone</span>
              <input
                value={contact}
                onChange={(event) => setContact(event.target.value)}
                autoComplete="username"
                inputMode="email"
              />
            </label>
            {notice ? <p className="notice" data-testid={notice === MAGIC_LINK_COPY ? 'magic-link-copy' : 'sign-in-notice'}>{notice}</p> : null}
            {(step === 'code' || current === 'code') && (contactKind(contact) !== 'email' || showCode) ? (
              <label className="field">
                <span className="field-label">6-digit code</span>
                <input value={code} onChange={(event) => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" data-testid="email-otp-code" />
              </label>
            ) : null}
            {step === 'code' && contactKind(contact) === 'email' && !showCode ? (
              <button className="btn btn-ghost" type="button" data-testid="show-email-code" onClick={() => setShowCode(true)}>
                {OTP_ALTERNATE_LABEL}
              </button>
            ) : null}
            {error ? <p className="notice">{error}</p> : null}
            {step === 'code' && contactKind(contact) === 'email' && !showCode ? null : (
              <FormActions label={step === 'code' ? (busy ? 'Checking…' : 'Continue') : (busy ? 'Sending…' : 'Send code')} />
            )}
            {step === 'code' ? (
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => {
                  setStep('welcome');
                  setCode('');
                  setShowCode(false);
                  setNotice('');
                  setError('');
                }}
              >
                Use a different email or phone
              </button>
            ) : null}
            <div className="cluster">
              <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => void signInWithProvider('apple').catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Apple sign-in did not start.'))}>
                Apple
              </button>
              <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => void signInWithProvider('google').catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Google sign-in did not start.'))}>
                Google
              </button>
            </div>
            <button className="btn btn-ghost" type="button" onClick={() => setPasswordMode(true)}>Use a password</button>
          </form>
        ) : null}

        {!signedIn && passwordMode ? (
          <form
            className="card stack"
            onSubmit={(event) => {
              event.preventDefault();
              setBusy(true);
              setError('');
              void signInAccount(contact, password)
                .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not sign in.'))
                .finally(() => setBusy(false));
            }}
          >
            <label className="field">
              <span className="field-label">Email</span>
              <input type="email" value={contact} onChange={(event) => setContact(event.target.value)} autoComplete="username" required />
            </label>
            <PasswordField label="Password" value={password} onChange={setPassword} required {...passwordEntry('sign-in')} />
            {error ? <p className="notice">{error}</p> : null}
            <button className="btn" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
            <button className="btn btn-ghost" type="button" onClick={() => setPasswordMode(false)}>Use a code instead</button>
          </form>
        ) : null}

        {signedIn ? (
          <section className="card stack">
            {homes.map((home) => (
              <button
                key={home.id}
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setError('');
                  void openAccountHome(home)
                    .then(() => navigate(home.role === 'provider' ? '/sp' : '/'))
                    .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not open that home.'));
                }}
              >
                {home.name}
              </button>
            ))}
            {offers.map((offer) => (
              <div key={offer.id} className="notice">
                <p style={{ margin: 0 }}>{offer.home_name || 'A home'} was offered to this account. Nothing moves until you accept.</p>
                <button
                  className="btn"
                  type="button"
                  onClick={() => {
                    void acceptHomeTransfer(offer.id)
                      .then(() => listAccountHomes())
                      .then((rows) => {
                        setHomes(rows);
                        setOffers((currentOffers) => currentOffers.filter((row) => row.id !== offer.id));
                        const home = rows.find((row) => row.id === offer.home_id);
                        if (!home) return;
                        return openAccountHome(home).then(() => navigate(home.role === 'provider' ? '/sp' : '/'));
                      })
                      .catch((caught: unknown) => setNotice(caught instanceof Error ? caught.message : 'Could not accept the transfer.'));
                  }}
                >
                  Accept home
                </button>
              </div>
            ))}
            {mine.length > 0 ? (
              <div className="stack">
                <h3 style={{ margin: 0 }}>Your address requests</h3>
                {mine.map((row) => (
                  <p key={row.id} className="muted" style={{ margin: 0 }}>
                    {ownRequestLine(row)}
                  </p>
                ))}
              </div>
            ) : null}
            <button className="btn btn-soft" type="button" onClick={() => { void signOutAccount().then(() => closeHome()); }}>Sign out</button>
            <form
              className="stack"
              onKeyDown={onFormKeyDown}
              onSubmit={(event) => {
                event.preventDefault();
                startHome();
              }}
            >
              <label className="field">
                <span className="field-label">Home address</span>
                <input
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  placeholder="412 West 22nd Street"
                  autoComplete="street-address"
                  data-testid="home-address"
                />
              </label>
              {suggestions.length > 0 ? (
                <div className="stack" data-testid="address-suggestions">
                  {suggestions.map((row) => (
                    <button
                      key={row.label}
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        setAddress(formatPostalAddress(row.address) || row.label);
                        setSuggestions([]);
                      }}
                    >
                      {row.label}
                    </button>
                  ))}
                </div>
              ) : null}
              {error ? <p className="notice">{error}</p> : null}
              <FormActions label={busy ? 'Opening…' : 'Open Today'} />
            </form>
          </section>
        ) : null}

        <p className="muted" style={{ margin: 0 }}>
          <button
            className="demo-link"
            type="button"
            onClick={() => {
              tryDemo();
              navigate('/');
            }}
          >
            {DEMO_LINK_LABEL}
          </button>
        </p>
      </div>
    </div>
  );
}
