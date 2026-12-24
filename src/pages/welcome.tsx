import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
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
  requestPasswordReset,
  verifyRecoveryOtp,
  EMAIL_CONFIRMED_COPY,
  SIGN_IN_EMAIL_COPY,
  type AccountHome,
} from '../lib/account';
import {
  RESTORE_CODE_COPY,
  RESTORE_EMAIL_COPY,
  clearPendingRestore,
  readPendingRestore,
  rememberPendingRestore,
} from '../lib/restoreAccount';
import { supabase, takeAuthNotice, takeEmailConfirmedNotice } from '../lib/supabaseClient';
import { useHousehold } from '../lib/householdContext';
import { localAddressSuggestions, remoteAddressSuggestions, type AddressSuggestion } from '../lib/addressSuggest';
import { formatPostalAddress, type PostalAddress } from '../lib/address';
import { contactKind, DEMO_LINK_LABEL, homeNameFromAddress, nextOnboardingStep, oneStepHomeProblem, otpProblem } from '../lib/onboarding';
import { MAGIC_LINK_COPY, OTP_ALTERNATE_LABEL } from '../lib/inviteSignIn';
import { PasswordField, passwordEntry } from '../components/PasswordField';
import { clearHomeCache, readMeta } from '../lib/householdCache';
import { droppedCachedHome, dismissHomeNotice, readHomeNotice, readSeenAccountHomes, rememberAccountHomes, rememberHomeNotice } from '../lib/homeNotice';
import { acceptHomeTransfer, myJoinRequests, myTransferOffers, ownRequestLine, requestJoinHome, type OwnJoinRequest, type TransferOffer } from '../lib/joinHome';
import { LOST_ACCESS_COPY } from '../lib/syncFailure';
import { pendingInvitePath, readPendingInvite } from '../lib/pendingInvite';
import { clearSignupOnboarding, providerOnboardingDone, readSignupRole, rememberProviderOnboardingDone, rememberSignupRole, signupRedirect, type SignupRole } from '../lib/signupRole';

function wantsSignInScreen(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const hashQuery = window.location.hash.split('?')[1] ?? '';
  return params.get('signin') === '1' || new URLSearchParams(hashQuery).get('signin') === '1';
}

function postalFromFreeform(value: string): PostalAddress | null {
  const text = value.replace(/\s+/g, ' ').trim();
  const match = text.match(/^(.*?),\s*(?:(.*?),\s*)?([^,]+),\s*([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
  if (!match) return null;
  return {
    line1: match[1].trim(),
    line2: (match[2] || '').trim(),
    city: match[3].trim(),
    state: match[4].trim().toUpperCase(),
    zip: match[5].trim(),
  };
}

export function AddHomePage() {
  const { startHome, mode } = useHousehold();
  const navigate = useNavigate();
  const [nickname, setNickname] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');
  const create = () => {
    if (!address.trim() && !nickname.trim()) {
      setError('Add a home name or address.');
      return;
    }
    if (mode !== 'home') {
      setError('Sign in before adding a home.');
      navigate('/');
      return;
    }
    startHome({ name: nickname.trim() || 'Home', address: address.trim() });
    navigate('/');
  };
  return (
    <div className="onboard onboard-flow">
      <div className="onboard-card v3-flow-page" data-testid="add-home">
        <header className="v3-screenhead">
          <button type="button" className="v3-back" onClick={() => navigate(-1)}>← Back</button>
          <div className="v3-screenhead-row">
            <div>
              <h1 className="v3-title">Add your home</h1>
              <p className="v3-sub">Step 3 of 3 · Pre-loads nested sections</p>
            </div>
          </div>
        </header>
        <button type="button" className="home-photo-drop">
          <span aria-hidden>🏠📷</span>
          <span>Add Home Photo (Optional)</span>
        </button>
        <label className="field">
          <span className="field-label">Home Nickname & Address</span>
          <span className="hb-input-row">
            <input value={`${nickname} · ${address}`} onChange={(event) => {
              const [nextName, ...rest] = event.target.value.split('·');
              setNickname(nextName.trim());
              setAddress(rest.join('·').trim());
            }} />
            <span className="hb-check" aria-hidden>✓</span>
          </span>
        </label>
        <div className="card stack">
          <strong className="starter-label">Nested Starter Categories</strong>
          <div className="cluster">
            <span className="hb-pill hb-pill-on">✓ Entry & Access</span>
            <span className="hb-pill hb-pill-on">✓ Cleaning & Rooms</span>
            <span className="hb-pill hb-pill-on">✓ Pets & Family</span>
            <span className="hb-pill hb-pill-muted">+ Tutoring / Study</span>
          </div>
        </div>
        {error ? <p className="notice">{error}</p> : null}
        <div className="v3-bottom-cta">
          <button type="button" className="btn btn-block" onClick={create}>Create {nickname || 'home'} →</button>
        </div>
      </div>
    </div>
  );
}

export function Onboarding() {
  const { tryDemo, openKey, openAccountHome, closeHome } = useHousehold();
  const navigate = useNavigate();
  const [contact, setContact] = useState(() => readPendingRestore()?.email ?? '');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'welcome' | 'code' | 'home'>(() => (readPendingRestore()?.kind === 'signin' ? 'code' : 'welcome'));
  const [showCode, setShowCode] = useState(() => Boolean(readPendingRestore()));
  const [session, setSession] = useState<string | null>(null);
  const [homes, setHomes] = useState<AccountHome[]>([]);
  const [homesLoading, setHomesLoading] = useState(true);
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
  const [authNotice] = useState(() => takeAuthNotice() || (takeEmailConfirmedNotice() ? EMAIL_CONFIRMED_COPY : ''));
  const [splash, setSplash] = useState(() => !authNotice && !wantsSignInScreen() && !readPendingRestore());
  const [role, setRole] = useState<SignupRole>(() => readSignupRole() ?? 'owner');
  const [pickedRole, setPickedRole] = useState(() => Boolean(readSignupRole()) || Boolean(authNotice) || wantsSignInScreen() || Boolean(readPendingRestore()));
  const [providerReady, setProviderReady] = useState(() => providerOnboardingDone());
  const [fullName, setFullName] = useState('');
  const [trade, setTrade] = useState('Cleaner');
  const [rate, setRate] = useState('');
  const [venmo, setVenmo] = useState('');
  const [zelle, setZelle] = useState('');
  const [keepCalendar, setKeepCalendar] = useState(true);
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [joinBusy, setJoinBusy] = useState(false);
  const [resetSent, setResetSent] = useState(() => readPendingRestore()?.kind === 'recovery');
  const [restoreCode, setRestoreCode] = useState('');
  const [accountReady, setAccountReady] = useState(false);
  const [signInMode, setSignInMode] = useState(() => Boolean(authNotice) || wantsSignInScreen() || Boolean(readPendingRestore()));
  const location = useLocation();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hashQuery = window.location.hash.split('?')[1] ?? '';
    const hashParams = new URLSearchParams(hashQuery);
    if (params.get('demo') === '1' || hashParams.get('demo') === '1') {
      tryDemo();
      navigate('/', { replace: true });
      return;
    }
    if (params.get('signin') === '1' || hashParams.get('signin') === '1' || new URLSearchParams(location.search).get('signin') === '1') {
      setSplash(false);
      setPickedRole(true);
      setSignInMode(true);
      setPasswordMode(false);
      setAccountReady(false);
    }
  }, [navigate, tryDemo, location.search, location.pathname]);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      const who = await sessionEmail();
      if (stop) return;
      setSession(who);
      if (who) setHomesLoading(true);
      const storedRole = readSignupRole();
      if (storedRole) {
        setRole(storedRole);
        setPickedRole(true);
      }
      const pending = readPendingInvite();
      if (who && pending) {
        navigate(pendingInvitePath(pending), { replace: true });
        return;
      }
      if (who && readPendingRestore()?.kind === 'recovery') {
        clearPendingRestore();
        navigate('/reset-password', { replace: true });
        return;
      }
      if (who) clearPendingRestore();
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
      .catch((caught: unknown) => {
        const message = caught instanceof Error ? caught.message : 'Could not start the home.';
        setError(message);
      })
      .finally(() => setBusy(false));
  };

  const waitingForLink = !signedIn && step === 'code' && contactKind(contact) === 'email' && !showCode;
  const needsRoleChoice = signedIn && !homesLoading && homes.length === 0 && !readSignupRole() && !pickedRole;
  const showProviderSetup = role === 'sp' && !providerReady && (
    (!signedIn && !splash && pickedRole && accountReady)
    || (signedIn && !homesLoading && homes.length === 0)
  );
  const showAccount = (signedIn && !showProviderSetup && !needsRoleChoice) || (!signedIn && !splash && pickedRole && !accountReady);
  const showOwnerHomeForm = signedIn && !homesLoading && homes.length === 0 && role !== 'sp' && !needsRoleChoice;

  return (
    <div className="onboard onboard-flow">
      <div className="onboard-card v3-flow-page" data-testid="welcome-onboarding">
        {!signedIn && splash ? (
          <div className="v3-flow-page splash-layout">
            <div className="splash-hero">
              <div className="splash-mark">H</div>
              <div className="splash-title">Homebook</div>
              <div className="splash-copy">One living manual for your home, your co-owners, and every trusted person who comes inside.</div>
            </div>
            <div className="card stack splash-points">
              <div className="splash-point"><span className="splash-check" aria-hidden>✓</span><span className="splash-label"><strong>Portable notes</strong> gated by<br />provider trade</span></div>
              <div className="splash-point"><span className="splash-check" aria-hidden>✓</span><span className="splash-label"><strong>Clock-in invoicing</strong> &<br />Venmo/Zelle pay</span></div>
              <div className="splash-point"><span className="splash-check" aria-hidden>✓</span><span className="splash-label"><strong>Smart access</strong> unlocked only<br />during visits</span></div>
            </div>
            <div className="v3-bottom-cta">
              <button className="btn btn-block" type="button" onClick={() => { setSplash(false); setPickedRole(false); setSignInMode(false); }}>Create new account</button>
              <Link className="btn btn-soft btn-block splash-scan" to="/scan"><span className="splash-grid" aria-hidden>⊞</span> Have an invite QR code? Scan it</Link>
              <p className="splash-signin">
                Already have an account?{' '}
                <button className="demo-link" type="button" onClick={() => { setSplash(false); setPickedRole(true); setSignInMode(true); setAccountReady(false); }}><strong>Sign in</strong></button>
              </p>
              <button
                className="demo-link splash-demo"
                type="button"
                hidden
                onClick={() => {
                  tryDemo();
                  navigate('/');
                }}
              >
                {DEMO_LINK_LABEL}
              </button>
            </div>
          </div>
        ) : null}

        {(!signedIn && !splash && !pickedRole) || needsRoleChoice ? (
          <div className="v3-flow-page">
            <header className="v3-screenhead">
              <button type="button" className="v3-back" onClick={() => { if (!signedIn) setSplash(true); }}>← Back</button>
              <div className="v3-screenhead-row">
                <div>
                  <h1 className="v3-title">How will you use Homebook?</h1>
                  <p className="v3-sub">Step 1 of 3 · Switch anytime</p>
                </div>
              </div>
            </header>
            <button type="button" className={`card stack role-card${role === 'owner' ? ' is-selected' : ''}`} onClick={() => { setRole('owner'); rememberSignupRole('owner'); }}>
              <div className="role-head">
                <strong><span aria-hidden>🏠</span> Homeowner / Head of House</strong>
                {role === 'owner' ? <span className="hb-pill hb-pill-on">Selected</span> : null}
              </div>
              <div className="role-copy">Build your Homebook, add family & pets, invite co-owners/SPs, schedule visits, and pay via Venmo or Zelle.</div>
            </button>
            <button type="button" className={`card stack role-card${role === 'sp' ? ' is-selected' : ''}`} onClick={() => { setRole('sp'); rememberSignupRole('sp'); }}>
              <div className="role-head">
                <strong><span aria-hidden>🧰</span> Service Provider</strong>
                <span className="hb-pill hb-pill-muted">Cleaner · Walker · Tutor</span>
              </div>
              <div className="muted">View client Homebooks, clock in/out, build multi-session invoices with receipts, and get paid via Venmo/Zelle.</div>
            </button>
            <div className="card role-invite">
              <p className="muted" style={{ margin: 0 }}><strong>Invited as a Co-owner?</strong> Tap <em>Scan Invite QR</em> or open your owner’s link to join their household.</p>
            </div>
            <div className="v3-bottom-cta">
              <button className="btn btn-block" type="button" onClick={() => { rememberSignupRole(role); setPickedRole(true); setAccountReady(false); }}>
                {role === 'owner' ? 'Continue as Homeowner →' : 'Continue as Provider →'}
              </button>
            </div>
          </div>
        ) : null}

        {showProviderSetup ? (
          <div className="v3-flow-page" data-testid="provider-profile-setup">
            <header className="v3-screenhead">
              <button type="button" className="v3-back" onClick={() => { if (signedIn) { clearSignupOnboarding(); void signOutAccount().then(() => closeHome()); } else setAccountReady(false); }}>← Back</button>
              <div className="v3-screenhead-row">
                <div>
                  <h1 className="v3-title">Your Provider Profile</h1>
                  <p className="v3-sub">Step 3 of 3 · Shared with client homes</p>
                </div>
              </div>
            </header>
            <div className="provider-setup-grid">
              <label className="field">
                <span className="field-label">Trade</span>
                <select value={trade} onChange={(event) => setTrade(event.target.value)}>
                  <option>Cleaner</option>
                  <option>Dog walker</option>
                  <option>Tutor</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Default Rate</span>
                <span className="rate-field">
                  <input value={rate.includes('$') ? rate.replace(/\s*\/hr/, '') : `$${rate.replace(/[^\d.]/g, '') || '45'}`} onChange={(event) => setRate(`${event.target.value} /hr`)} aria-label="Default Rate" />
                  <span>/hr</span>
                </span>
              </label>
            </div>
            <div className="card stack">
              <strong>Get Paid (Venmo / Zelle)</strong>
              <label className="pay-row">
                <span>Venmo</span>
                <input value={venmo.startsWith('@') ? venmo : `@${venmo}`} onChange={(event) => setVenmo(event.target.value.replace(/^@/, ''))} />
              </label>
              <label className="pay-row">
                <span>Zelle</span>
                <input value={zelle} onChange={(event) => setZelle(event.target.value)} placeholder="Optional · Add now" />
              </label>
            </div>
            <div className="hb-card-sage split">
              <div>
                <strong>Keep Homebook Calendar Updated</strong>
                <div className="muted">Lets clients pick open reschedule slots</div>
              </div>
              <button type="button" role="switch" aria-checked={keepCalendar} aria-label="Keep Homebook Calendar Updated" className={`hb-toggle${keepCalendar ? '' : ' off'}`} onClick={() => setKeepCalendar(!keepCalendar)} />
            </div>
            <div className="v3-bottom-cta">
              <button className="btn btn-block" type="button" onClick={() => { rememberProviderOnboardingDone(); setProviderReady(true); if (!signedIn) navigate('/'); }}>Finish & Open Today →</button>
            </div>
          </div>
        ) : null}

        {showAccount ? (
        <header className="v3-screenhead">
          {signedIn ? <p className="kicker">Homebook</p> : <button type="button" className="v3-back" onClick={() => { if (signInMode) { setSplash(true); setPickedRole(false); } else setPickedRole(false); }}>← Back</button>}
          <h1 className="v3-title">{signedIn ? (homes.length > 1 ? 'Your homes' : homesLoading ? 'Opening your home' : role === 'sp' ? 'Waiting for a home invite' : 'Add your home') : resetSent ? 'Restore this app' : (passwordMode || signInMode ? 'Sign in' : 'Create your account')}</h1>
          <p className="v3-sub">
            {signedIn
              ? (homes.length > 1 ? 'Choose a home, or add another address.' : homesLoading ? 'Looking up the homes on this account.' : role === 'sp' ? 'Ask a homeowner to invite this email. Their home opens after you accept.' : 'Add a home photo if you have one. Nested starter sections load with the home.')
              : resetSent
                ? 'Enter the restore code here so this app is signed in.'
                : passwordMode
                ? 'Use the email and password for this account.'
                : signInMode
                  ? 'Open the sign-in link, or use a password.'
                  : 'Step 2 of 3 · Synced across devices'}
          </p>
          {authNotice ? <p className="notice" data-testid="auth-landing-notice">{authNotice}</p> : null}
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

        {!signedIn && resetSent && !splash && pickedRole ? (
          <form
            className="card stack"
            data-testid="restore-email-code"
            onSubmit={(event) => {
              event.preventDefault();
              const problem = otpProblem(restoreCode);
              if (problem) {
                setError(problem);
                return;
              }
              setBusy(true);
              setError('');
              void verifyRecoveryOtp(contact, restoreCode)
                .then(() => {
                  clearPendingRestore();
                  navigate('/reset-password');
                })
                .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'That restore code did not work.'))
                .finally(() => setBusy(false));
            }}
          >
            <p className="notice">{RESTORE_EMAIL_COPY}</p>
            <label className="field">
              <span className="field-label">Email</span>
              <input type="email" value={contact} onChange={(event) => setContact(event.target.value)} autoComplete="username" required />
            </label>
            <label className="field">
              <span className="field-label">6-digit restore code</span>
              <input
                value={restoreCode}
                onChange={(event) => setRestoreCode(event.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                data-testid="restore-code-input"
              />
            </label>
            {error ? <p className="notice">{error}</p> : null}
            <button className="btn" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Restore in this app'}</button>
            <button
              className="btn btn-ghost"
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setError('');
                void requestPasswordReset(contact)
                  .then(() => setNotice(RESTORE_EMAIL_COPY))
                  .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send a reset email.'))
                  .finally(() => setBusy(false));
              }}
            >
              Send a new restore email
            </button>
            <button className="btn btn-ghost" type="button" onClick={() => { setResetSent(false); setRestoreCode(''); setError(''); clearPendingRestore(); }}>
              Back to sign in
            </button>
          </form>
        ) : null}

        {!signedIn && !resetSent && !passwordMode && showAccount && !accountReady ? (
          <form
            className="stack account-form v3-flow-page"
            onKeyDown={onFormKeyDown}
            onSubmit={(event) => {
              event.preventDefault();
              setError('');
              const filled = otpDigits.join('');
              const kind = contactKind(contact);
              setNotice('');
              if (step === 'code' && kind === 'email' && !showCode) {
                setBusy(true);
                void requestEmailOtp(contact, signupRedirect(role))
                  .then(() => {
                    rememberPendingRestore({ email: contact, kind: 'signin' });
                    setNotice(RESTORE_EMAIL_COPY);
                  })
                  .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send a sign-in link.'))
                  .finally(() => setBusy(false));
                return;
              }
              if (step === 'code') {
                const problem = otpProblem(code || filled);
                if (problem) {
                  setError(kind === 'email' ? 'Open the sign-in link in your email. This message does not include a 6-digit code unless you asked for one.' : problem);
                  return;
                }
                setBusy(true);
                const verify = kind === 'phone' ? verifyPhoneOtp(contact, code || filled) : verifyEmailOtp(contact, code || filled);
                void verify
                  .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'That code did not work.'))
                  .finally(() => setBusy(false));
                return;
              }
              if (!kind) {
                setError(SIGN_IN_EMAIL_COPY);
                return;
              }
              if (kind === 'phone') {
                setError(SIGN_IN_EMAIL_COPY);
                return;
              }
              setBusy(true);
              const send = requestEmailOtp(contact, signupRedirect(role));
              void send
                .then(() => {
                  rememberPendingRestore({ email: contact, kind: 'signin' });
                  setStep('code');
                  setShowCode(true);
                  setNotice(RESTORE_EMAIL_COPY);
                })
                .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send a code.'))
                .finally(() => setBusy(false));
            }}
          >
            <div className="sso-row">
              <button type="button" className="btn btn-ghost">Apple</button>
              <button type="button" className="btn btn-ghost">Google</button>
            </div>
            <p className="otp-or">— OR EMAIL —</p>
            <div className="name-photo-row">
              <span className="signup-photo" aria-hidden>📷</span>
              <label className="field" style={{ flex: 1 }}>
                <span className="field-label">Full Name</span>
                <input value={fullName} onChange={(event) => setFullName(event.target.value)} />
              </label>
            </div>
            <label className="field">
              <span className="field-label">Email</span>
              <span className="hb-input-row">
                <input
                  value={contact}
                  onChange={(event) => setContact(event.target.value)}
                  autoComplete="username"
                  inputMode="email"
                  placeholder="you@email.com"
                />
              </span>
            </label>
            {showCode ? (
              <>
                <p className="field-label">6-Digit Code</p>
                <div className="otp-grid">
                  {otpDigits.map((digit, index) => (
                    <input
                      key={index}
                      value={digit}
                      inputMode="numeric"
                      maxLength={1}
                      aria-label={`Digit ${index + 1}`}
                      onChange={(event) => {
                        const next = [...otpDigits];
                        next[index] = event.target.value.slice(-1);
                        setOtpDigits(next);
                        setCode(next.join(''));
                      }}
                    />
                  ))}
                </div>
              </>
            ) : null}
            {notice ? <p className="notice" data-testid={notice === MAGIC_LINK_COPY ? 'magic-link-copy' : 'sign-in-notice'}>{notice}</p> : null}
            {waitingForLink ? (
              <p className="notice" data-testid="open-email-link">Open the sign-in link in that email. It does not include a 6-digit code unless you request one.</p>
            ) : null}
            {step === 'code' && contactKind(contact) === 'email' && showCode ? (
              <p className="muted" data-testid="restore-in-app-copy">{RESTORE_CODE_COPY}</p>
            ) : null}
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
            <div className="v3-bottom-cta">
              <button className="btn btn-block" type="submit" disabled={busy}>
                {busy ? (waitingForLink ? 'Sending…' : 'Checking…') : waitingForLink ? 'Resend sign-in link' : showCode || step === 'code' ? 'Verify & Continue' : 'Send link'}
              </button>
              <span hidden>{step === 'code' || otpDigits.join('').length === 6 ? 'Verify & Continue' : 'Send link'}</span>
              {signInMode ? (
                <>
                  <button className="btn btn-ghost btn-block" type="button" onClick={() => { setError(''); setNotice(''); setPasswordMode(true); }}>Use a password</button>
                  <button
                    className="btn btn-ghost btn-block"
                    type="button"
                    onClick={() => {
                      if (!contact.includes('@')) {
                        setError('Enter the account email first.');
                        return;
                      }
                      setBusy(true);
                      setError('');
                      void requestPasswordReset(contact)
                        .then(() => {
                          rememberPendingRestore({ email: contact, kind: 'recovery' });
                          setResetSent(true);
                          setNotice(RESTORE_EMAIL_COPY);
                        })
                        .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send a reset email.'))
                        .finally(() => setBusy(false));
                    }}
                  >
                    Forgot password
                  </button>
                  {resetSent ? (
                    <div className="stack" data-testid="restore-email-code">
                      <p className="notice">{RESTORE_EMAIL_COPY}</p>
                      <p className="muted">{RESTORE_CODE_COPY}</p>
                      <label className="field">
                        <span className="field-label">6-digit restore code</span>
                        <input
                          value={restoreCode}
                          onChange={(event) => setRestoreCode(event.target.value)}
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          data-testid="restore-code-input"
                        />
                      </label>
                      <button
                        className="btn btn-block"
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          const problem = otpProblem(restoreCode);
                          if (problem) {
                            setError(problem);
                            return;
                          }
                          setBusy(true);
                          setError('');
                          void verifyRecoveryOtp(contact, restoreCode)
                            .then(() => {
                              clearPendingRestore();
                              navigate('/reset-password');
                            })
                            .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'That restore code did not work.'))
                            .finally(() => setBusy(false));
                        }}
                      >
                        Restore in this app
                      </button>
                    </div>
                  ) : null}
                </>
              ) : (
                <span hidden>Use a password</span>
              )}
            </div>
          </form>
        ) : null}

        {!signedIn && !resetSent && passwordMode && !splash && pickedRole ? (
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
            <button className="btn btn-ghost" type="button" onClick={() => { setError(''); setNotice(''); setPasswordMode(false); }}>Use a code instead</button>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => {
                if (!contact.includes('@')) {
                  setError('Enter the account email first.');
                  return;
                }
                setBusy(true);
                void requestPasswordReset(contact)
                  .then(() => {
                    rememberPendingRestore({ email: contact, kind: 'recovery' });
                    setResetSent(true);
                    setNotice(RESTORE_EMAIL_COPY);
                  })
                  .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send a reset email.'))
                  .finally(() => setBusy(false));
              }}
            >
              Forgot password
            </button>
            {resetSent ? (
              <div className="stack" data-testid="restore-email-code">
                <p className="notice">{RESTORE_EMAIL_COPY}</p>
                <p className="muted">{RESTORE_CODE_COPY}</p>
                <label className="field">
                  <span className="field-label">6-digit restore code</span>
                  <input
                    value={restoreCode}
                    onChange={(event) => setRestoreCode(event.target.value)}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    data-testid="restore-code-input"
                  />
                </label>
                <button
                  className="btn btn-block"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const problem = otpProblem(restoreCode);
                    if (problem) {
                      setError(problem);
                      return;
                    }
                    setBusy(true);
                    setError('');
                    void verifyRecoveryOtp(contact, restoreCode)
                      .then(() => {
                        clearPendingRestore();
                        navigate('/reset-password');
                      })
                      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'That restore code did not work.'))
                      .finally(() => setBusy(false));
                  }}
                >
                  Restore in this app
                </button>
              </div>
            ) : null}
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
            <button className="btn btn-soft" type="button" onClick={() => { clearSignupOnboarding(); void signOutAccount().then(() => closeHome()); }}>Sign out</button>
            {showOwnerHomeForm ? (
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
              {/already manages this address/i.test(error) ? (
                <button
                  className="btn btn-soft"
                  type="button"
                  disabled={joinBusy}
                  onClick={() => {
                    const parsed = postalFromFreeform(address);
                    if (!parsed) {
                      setError('Use a full address with city, state, and ZIP to request access.');
                      return;
                    }
                    setJoinBusy(true);
                    void requestJoinHome(parsed, 'Please add me to this home.')
                      .then((sentence) => {
                        setNotice(sentence);
                        setError('');
                        return myJoinRequests();
                      })
                      .then(setMine)
                      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send the request.'))
                      .finally(() => setJoinBusy(false));
                  }}
                >
                  {joinBusy ? 'Sending request…' : 'Request access to this home'}
                </button>
              ) : null}
              <FormActions label={busy ? 'Opening…' : 'Open Today'} />
            </form>
            ) : null}
          </section>
        ) : null}

        {signInMode && showAccount ? (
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
