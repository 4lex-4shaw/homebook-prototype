import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { generateHouseholdKey } from '../lib/household';
import { profileForPush } from '../lib/customerPhone';
import { homeCreate, homePush } from '../lib/householdRemote';
import {
  acceptInvites,
  claimHome,
  listAccountHomes,
  requestEmailOtp,
  sessionEmail,
  signInAccount,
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

export function AddHomePage() {
  const { tryDemo, startHome, mode } = useHousehold();
  const navigate = useNavigate();
  const [nickname, setNickname] = useState('Chelsea Apt 4B');
  const [address, setAddress] = useState('412 W 22nd St');
  const create = () => {
    if (mode !== 'home') tryDemo();
    else startHome({ name: nickname.trim() || 'Home', address: address.trim() });
    navigate('/');
  };
  return (
    <div className="onboard">
      <div className="onboard-card stack" data-testid="add-home">
        <p className="kicker">← Back</p>
        <h1 className="page-title">Add your home</h1>
        <p className="lede">Step 3 of 3 · Pre-loads nested sections</p>
        <button type="button" className="card" style={{ borderStyle: 'dashed', textAlign: 'center' }}>Add Home Photo (Optional)</button>
        <label className="field">
          <span className="field-label">Home Nickname & Address</span>
          <input value={`${nickname} · ${address}`} onChange={(event) => {
            const [nextName, ...rest] = event.target.value.split('·');
            setNickname(nextName.trim());
            setAddress(rest.join('·').trim());
          }} />
        </label>
        <p className="field-label">Nested Starter Categories</p>
        <div className="cluster">
          <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Entry & Access</span>
          <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Cleaning & Rooms</span>
          <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Pets & Family</span>
          <span className="hb-pill">Tutoring / Study</span>
        </div>
        <button type="button" className="btn" onClick={create}>Create {nickname || 'home'}</button>
      </div>
    </div>
  );
}

export function Onboarding() {
  const { tryDemo, openKey, openAccountHome, closeHome } = useHousehold();
  const navigate = useNavigate();
  const [contact, setContact] = useState('(917) 555-0148');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'welcome' | 'code' | 'home'>('welcome');
  const [showCode, setShowCode] = useState(false);
  const [session, setSession] = useState<string | null>(null);
  const [homes, setHomes] = useState<AccountHome[]>([]);
  const [homesLoading, setHomesLoading] = useState(false);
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
  const [splash, setSplash] = useState(true);
  const [role, setRole] = useState<'owner' | 'sp'>('owner');
  const [pickedRole, setPickedRole] = useState(false);
  const [providerReady, setProviderReady] = useState(false);
  const [fullName, setFullName] = useState('Alex Chen');
  const [trade, setTrade] = useState('Cleaner');
  const [rate, setRate] = useState('$45 /hr');
  const [venmo, setVenmo] = useState('maria-clean');
  const [zelle, setZelle] = useState('');
  const [keepCalendar, setKeepCalendar] = useState(true);
  const [otpDigits, setOtpDigits] = useState(['4', '8', '2', '9', '1', '6']);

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
        setHomesLoading(false);
        return;
      }
      setHomesLoading(true);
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
        if (!stop && rows.length === 1 && !readPendingInvite()) {
          await openAccountHome(rows[0]);
          navigate(rows[0].role === 'provider' ? '/sp' : '/', { replace: true });
          return;
        }
        if (!stop && rows.length === 0) setStep('home');
      } catch {
        if (!stop) setStep('home');
      } finally {
        if (!stop) setHomesLoading(false);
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
        {!signedIn && splash ? (
          <div className="stack-lg">
            <div className="splash-hero">
              <div className="splash-mark">H</div>
              <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.03em' }}>Homebook</div>
              <div style={{ color: '#D6ECDF' }}>One living manual for your home, your co-owners, and every trusted person who comes inside.</div>
            </div>
            <div className="card stack">
              <div className="cluster"><span className="hb-pill">✓</span><span><strong>Portable notes</strong> gated by provider trade</span></div>
              <div className="cluster"><span className="hb-pill">✓</span><span><strong>Clock-in invoicing</strong> & Venmo/Zelle pay</span></div>
              <div className="cluster"><span className="hb-pill">✓</span><span><strong>Smart access</strong> unlocked only during visits</span></div>
            </div>
            <button className="btn btn-block" type="button" onClick={() => { setSplash(false); setPickedRole(false); }}>Create new account</button>
            <Link className="btn btn-soft btn-block" to="/scan">Have an invite QR code? Scan it</Link>
            <p className="muted" style={{ textAlign: 'center', margin: 0 }}>
              Already have an account?{' '}
              <button className="demo-link" type="button" onClick={() => { setSplash(false); setPickedRole(true); }}>Sign in</button>
            </p>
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
        ) : null}

        {!signedIn && !splash && !pickedRole ? (
          <div className="stack-lg">
            <header className="stack">
              <h1 className="page-title">How will you use Homebook?</h1>
              <p className="lede">Step 1 of 3 · Switch anytime</p>
            </header>
            <button type="button" className={`card stack${role === 'owner' ? ' hb-card-sage' : ''}`} onClick={() => setRole('owner')} style={{ textAlign: 'left' }}>
              <div className="split"><strong>Homeowner / Head of House</strong>{role === 'owner' ? <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Selected</span> : null}</div>
              <div className="muted">Build your Homebook, add family & pets, invite co-owners and providers, schedule visits, and pay via Venmo or Zelle.</div>
            </button>
            <button type="button" className={`card stack${role === 'sp' ? ' hb-card-sage' : ''}`} onClick={() => setRole('sp')} style={{ textAlign: 'left' }}>
              <div className="split"><strong>Service Provider</strong><span className="hb-pill hb-pill-muted">Cleaner · Walker · Tutor</span></div>
              <div className="muted">View client Homebooks, clock in/out, build invoices with receipts, and get paid via Venmo/Zelle.</div>
            </button>
            <div className="card" style={{ borderStyle: 'dashed' }}>
              <p className="muted" style={{ margin: 0 }}><strong>Invited as a Co-owner?</strong> Scan an invite QR or open your owner’s link to join their household.</p>
            </div>
            <button className="btn" type="button" onClick={() => setPickedRole(true)}>
              {role === 'owner' ? 'Continue as Homeowner' : 'Continue as Provider'}
            </button>
          </div>
        ) : null}

        {!signedIn && !splash && pickedRole && role === 'sp' && !providerReady ? (
          <div className="stack-lg" data-testid="provider-profile-setup">
            <header className="stack">
              <p className="kicker">← Back</p>
              <h1 className="page-title">Your Provider Profile</h1>
              <p className="lede">Step 3 of 3 · Shared with client homes</p>
            </header>
            <div className="cluster">
              <label className="field" style={{ flex: 1 }}>
                <span className="field-label">Trade</span>
                <select value={trade} onChange={(event) => setTrade(event.target.value)}>
                  <option>Cleaner</option>
                  <option>Dog walker</option>
                  <option>Tutor</option>
                </select>
              </label>
              <label className="field" style={{ flex: 1 }}>
                <span className="field-label">Default Rate</span>
                <input value={rate} onChange={(event) => setRate(event.target.value)} aria-label="Default Rate" />
              </label>
            </div>
            <p className="field-label">Get Paid (Venmo / Zelle)</p>
            <label className="field">
              <span className="field-label">Venmo</span>
              <input value={venmo} onChange={(event) => setVenmo(event.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Zelle</span>
              <input value={zelle} onChange={(event) => setZelle(event.target.value)} placeholder="Optional · Add now" />
            </label>
            <div className="hb-card-sage split">
              <div>
                <strong>Keep Homebook Calendar Updated</strong>
                <div className="muted">Lets clients pick open reschedule slots</div>
              </div>
              <button type="button" role="switch" aria-checked={keepCalendar} aria-label="Keep Homebook Calendar Updated" className={`hb-toggle${keepCalendar ? '' : ' off'}`} onClick={() => setKeepCalendar(!keepCalendar)} />
            </div>
            <button className="btn" type="button" onClick={() => setProviderReady(true)}>Finish & Open Today</button>
          </div>
        ) : null}

        {signedIn || (!splash && pickedRole && (role !== 'sp' || providerReady)) ? (
        <header className="stack">
          <p className="kicker">{signedIn ? 'Homebook' : '← Back'}</p>
          <h1 className="page-title">{signedIn ? (homes.length > 1 ? 'Your homes' : homesLoading ? 'Opening your home' : 'Add your home') : 'Create your account'}</h1>
          <p className="lede">
            {signedIn
              ? (homes.length > 1 ? 'Choose a home, or add another address.' : homesLoading ? 'Looking up the homes on this account.' : 'Add a home photo if you have one. Nested starter sections load with the home.')
              : 'Step 2 of 3 · Phone or email across devices'}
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
        ) : null}

        {!signedIn && !passwordMode && !splash && pickedRole && (role !== 'sp' || providerReady) ? (
          <form
            className="stack"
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
                setError('Use an email address.');
                return;
              }
              if (kind === 'phone') {
                setError('Text codes are turned off. Use an email address.');
                return;
              }
              setBusy(true);
              const send = requestEmailOtp(contact);
              void send
                .then(() => {
                  setStep('code');
                  setShowCode(false);
                  setNotice(MAGIC_LINK_COPY);
                })
                .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send a code.'))
                .finally(() => setBusy(false));
            }}
          >
            <div className="cluster">
              <button type="button" className="btn btn-ghost" style={{ flex: 1 }}>Apple</button>
              <button type="button" className="btn btn-ghost" style={{ flex: 1 }}>Google</button>
            </div>
            <p className="faint" style={{ textAlign: 'center', margin: 0 }}>OR PHONE / EMAIL</p>
            <label className="field">
              <span className="field-label">Full Name</span>
              <input value={fullName} onChange={(event) => setFullName(event.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Mobile Phone or Email</span>
              <input
                value={contact}
                onChange={(event) => setContact(event.target.value)}
                autoComplete="username"
                inputMode="email"
                placeholder="(917) 555-0148"
              />
            </label>
            <p className="field-label">6-Digit Code</p>
            <div className="cluster" style={{ justifyContent: 'space-between' }}>
              {otpDigits.map((digit, index) => (
                <input
                  key={index}
                  value={digit}
                  inputMode="numeric"
                  maxLength={1}
                  aria-label={`Digit ${index + 1}`}
                  style={{ width: 44, textAlign: 'center' }}
                  onChange={(event) => {
                    const next = [...otpDigits];
                    next[index] = event.target.value.slice(-1);
                    setOtpDigits(next);
                    setCode(next.join(''));
                  }}
                />
              ))}
            </div>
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
              <FormActions label={step === 'code' || otpDigits.join('').length === 6 ? (busy ? 'Checking…' : 'Verify & Continue') : (busy ? 'Sending…' : 'Send link')} />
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
            <button className="btn btn-ghost" type="button" onClick={() => setPasswordMode(true)}>Use a password</button>
          </form>
        ) : null}

        {!signedIn && passwordMode && !splash && pickedRole ? (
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
            {homesLoading ? <p className="muted">Loading your homes…</p> : null}
            {homes.length > 1 ? <h2 style={{ margin: 0 }}>Your homes</h2> : null}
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
                {home.name} · {home.role === 'provider' ? 'Helper' : home.role === 'co_owner' ? 'Co-owner' : 'Owner'}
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

        {signedIn || (!splash && pickedRole && (role !== 'sp' || providerReady)) ? (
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
        ) : null}
      </div>
    </div>
  );
}
