import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { generateHouseholdKey } from '../lib/household';
import { profileForPush, savedCustomerPhone } from '../lib/customerPhone';
import { knownAccountPhone, persistAccountPhone, readSignupPhone, rememberSignupPhone, sessionAccountPhone } from '../lib/signupPhone';
import { persistAccountContacts, sessionAccountEmail, signupContactsProblem, signupContactsReady, signupEmailProblem } from '../lib/signupContacts';
import { PhoneSignInPanel } from '../components/PhoneSignInPanel';
import { AccountSignIn } from '../components/AccountSignIn';
import { OwnPhoneVerify } from '../components/OwnPhoneVerify';
import { EMAIL_SIGN_IN_LABEL, PHONE_SIGN_IN_LABEL } from '../lib/phoneSignIn';
import { SignupContactFields } from '../components/SignupContactFields';
import { homeCreate, homePush } from '../lib/householdRemote';
import {
  acceptInvites,
  claimHome,
  forgetAccountHomesCache,
  homesListErrorCopy,
  listAccountHomes,
  nextHomeAfterLoss,
  requestEmailOtp,
  requestAccountEmail,
  sessionEmail,
  sessionSignedIn,
  sessionPhoneAccount,
  sessionVerifiedEmail,
  sessionUserId,
  signInAccount,
  requestPasswordReset,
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
import { emptyPostalAddress, formatPostalAddress, requiredPostalAddressError } from '../lib/address';
import { contactKind, DEMO_LINK_LABEL, homeNameFromAddress } from '../lib/onboarding';
import { PostalAddressFields, revealAddressNotice } from '../components/PostalAddressFields';
import { MAGIC_LINK_COPY } from '../lib/inviteSignIn';
import { PasswordField, passwordEntry } from '../components/PasswordField';
import { InviteHomeScreenClaim } from '../components/InviteHomeScreenPrompt';
import { isStandaloneApp } from '../lib/install';
import { clearHomeCache, readMeta } from '../lib/householdCache';
import { clearLostAccessIfRestored, droppedCachedHome, dismissHomeNotice, readHomeNotice, readSeenAccountHomes, rememberAccountHomes, rememberHomeNotice } from '../lib/homeNotice';
import { acceptHomeTransfer, myJoinRequests, myTransferOffers, ownRequestLine, requestJoinHome, type OwnJoinRequest, type TransferOffer } from '../lib/joinHome';
import { LOST_ACCESS_COPY } from '../lib/syncFailure';
import { magicInviteHasEnded } from '../lib/inviteRemote';
import { refreshOwnerSetupPending, rememberOwnerSetupPending, subscribeOwnerSetupPending } from '../lib/ownerSetup';
import { watchHomeTables, type HomeChannelHandle } from '../lib/homeRealtime';
import { ConfirmedEmailGate } from '../components/ConfirmedEmailGate';
import { LogOutButton } from '../components/LogOutButton';
import { trackPendingSave } from '../lib/pendingSaves';
import { clearPendingInvite, pendingInvitePath, readPendingInvite } from '../lib/pendingInvite';
import { providerOnboardingDone, readSignupRole, rememberProviderOnboardingDone, rememberSignupRole, signupRedirect, type SignupRole } from '../lib/signupRole';
import { loadAccountOnboarding } from '../lib/accountOnboarding';
import { PasskeySetupStep } from '../components/PasskeySetupStep';

function wantsSignInScreen(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (sessionStorage.getItem('homebook.signedOutLanding') === '1') return true;
  } catch {
    /* Private mode can refuse storage. */
  }
  const params = new URLSearchParams(window.location.search);
  const hashQuery = window.location.hash.split('?')[1] ?? '';
  return params.get('signin') === '1' || new URLSearchParams(hashQuery).get('signin') === '1';
}

function wantsSignupScreen(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const hashQuery = window.location.hash.split('?')[1] ?? '';
  return params.get('signup') === '1' || new URLSearchParams(hashQuery).get('signup') === '1';
}

function standaloneHomeScreenStart(): boolean {
  return typeof window !== 'undefined' && isStandaloneApp();
}

export function AddHomePage() {
  const { startHome, mode } = useHousehold();
  const navigate = useNavigate();
  const [nickname, setNickname] = useState('');
  const [address, setAddress] = useState(emptyPostalAddress);
  const [phone, setPhone] = useState(() => readSignupPhone());
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    void sessionAccountEmail().then((value) => {
      if (value) setEmail(value);
    });
  }, []);
  const create = () => {
    const problem = requiredPostalAddressError(address);
    if (problem) {
      setError(problem);
      revealAddressNotice();
      return;
    }
    const contactIssue = signupContactsProblem({ email, phone });
    if (contactIssue) {
      setError(contactIssue);
      return;
    }
    if (mode !== 'home') {
      setError('Sign in before adding a home.');
      navigate('/');
      return;
    }
    const stored = formatPostalAddress(address);
    void persistAccountContacts({ email, phone }).catch(() => undefined);
    startHome({ name: nickname.trim() || homeNameFromAddress(stored), address: stored, phone });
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
          <span className="field-label">Home Nickname</span>
          <input value={nickname} onChange={(event) => setNickname(event.target.value)} />
        </label>
        <PostalAddressFields value={address} onChange={setAddress} suggest />
        <SignupContactFields email={email} phone={phone} onEmail={setEmail} onPhone={setPhone} />
        <OwnPhoneVerify defaultPhone={phone} testId="add-home-own-phone" onContactSaved={setPhone} onVerified={setPhone} />
        <div className="card stack">
          <strong className="starter-label">Nested Starter Categories</strong>
          <div className="cluster">
            <span className="hb-pill hb-pill-on">✓ Entry & Access</span>
            <span className="hb-pill hb-pill-on">✓ Cleaning & Rooms</span>
            <span className="hb-pill hb-pill-on">✓ Pets & Family</span>
            <span className="hb-pill hb-pill-muted">+ Tutoring / Study</span>
          </div>
        </div>
        {error ? <p className="notice" data-testid="address-error">{error}</p> : null}
        <div className="v3-bottom-cta">
          <button type="button" className="btn btn-block" onClick={create} disabled={!signupContactsReady({ email, phone })}>Create {nickname || 'home'} →</button>
        </div>
      </div>
    </div>
  );
}

export function Onboarding() {
  return (
    <ConfirmedEmailGate>
      <OnboardingScreen />
    </ConfirmedEmailGate>
  );
}

function OnboardingScreen() {
  const { tryDemo, openKey, openAccountHome } = useHousehold();
  const navigate = useNavigate();
  const [contact, setContact] = useState(() => readPendingRestore()?.email ?? '');
  const [step, setStep] = useState<'welcome' | 'code' | 'home'>(() => (readPendingRestore()?.kind === 'signin' ? 'code' : 'welcome'));
  const [showCode, setShowCode] = useState(false);
  const [session, setSession] = useState<string | null>(null);
  const [homes, setHomes] = useState<AccountHome[]>([]);
  const [homesLoading, setHomesLoading] = useState(true);
  const [homesError, setHomesError] = useState('');
  const [homesReload, setHomesReload] = useState(0);
  const [address, setAddress] = useState(emptyPostalAddress);
  const [passwordMode, setPasswordMode] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [offers, setOffers] = useState<TransferOffer[]>([]);
  const [mine, setMine] = useState<OwnJoinRequest[]>([]);
  const [homeNotice, setHomeNotice] = useState(() => readHomeNotice());
  const [authNotice] = useState(() => takeAuthNotice() || (takeEmailConfirmedNotice() ? EMAIL_CONFIRMED_COPY : ''));
  const [splash, setSplash] = useState(false);
  const [role, setRole] = useState<SignupRole>(() => readSignupRole() ?? 'owner');
  const [pickedRole, setPickedRole] = useState(() => !wantsSignupScreen() || Boolean(readSignupRole()) || Boolean(authNotice) || wantsSignInScreen() || Boolean(readPendingRestore()) || standaloneHomeScreenStart());
  const [providerReady, setProviderReady] = useState(() => providerOnboardingDone());
  const [fullName, setFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState(() => readPendingRestore()?.email ?? '');
  const [accountEmail, setAccountEmail] = useState('');
  const [signupPhone, setSignupPhone] = useState(() => readSignupPhone());
  const [accountPhone, setAccountPhone] = useState(() => readSignupPhone());
  const [phoneReady, setPhoneReady] = useState(() => Boolean(readSignupPhone()));
  const [phoneAccount, setPhoneAccount] = useState(false);
  const emailConfirmedRef = useRef<boolean | null>(null);
  const [trade, setTrade] = useState('Cleaner');
  const [rate, setRate] = useState('');
  const [venmo, setVenmo] = useState('');
  const [zelle, setZelle] = useState('');
  const [keepCalendar, setKeepCalendar] = useState(true);
  const [joinBusy, setJoinBusy] = useState(false);
  const [resetSent, setResetSent] = useState(() => readPendingRestore()?.kind === 'recovery');
  const [accountReady, setAccountReady] = useState(false);
  const [ownerSetupPending, setOwnerSetupPending] = useState(false);
  const [signInMode, setSignInMode] = useState(() => !wantsSignupScreen());
  const [phoneMode, setPhoneMode] = useState(false);
  const [passkeySetupDone, setPasskeySetupDone] = useState(false);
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
    let signedOutLanding = false;
    try {
      signedOutLanding = sessionStorage.getItem('homebook.signedOutLanding') === '1';
      if (signedOutLanding) sessionStorage.removeItem('homebook.signedOutLanding');
    } catch {
      signedOutLanding = false;
    }
    if (params.get('signup') === '1' || hashParams.get('signup') === '1' || new URLSearchParams(location.search).get('signup') === '1') {
      const pendingPhone = params.get('phone') || hashParams.get('phone') || new URLSearchParams(location.search).get('phone') || '';
      if (pendingPhone) {
        try {
          rememberSignupPhone(pendingPhone);
        } catch {
          /* Keep going with the query phone even if storage refuses it. */
        }
        setSignupPhone(pendingPhone);
      }
      setSplash(false);
      setPickedRole(false);
      setSignInMode(false);
      setPasswordMode(false);
      setAccountReady(false);
      return;
    }
    if (signedOutLanding || params.get('signin') === '1' || hashParams.get('signin') === '1' || new URLSearchParams(location.search).get('signin') === '1' || !wantsSignupScreen()) {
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
      const signedIn = await sessionSignedIn();
      const who = signedIn ? ((await sessionEmail()) || 'signed-in') : null;
      if (stop) return;
      setSession(who);
      if (who) {
        const pendingPhone = readSignupPhone();
        const verifiedPhone = await sessionAccountPhone();
        if (pendingPhone && (!verifiedPhone || pendingPhone.replace(/\D/g, '') === verifiedPhone.replace(/\D/g, ''))) {
          void persistAccountPhone(pendingPhone).catch(() => undefined);
        }
        const known = verifiedPhone || await sessionAccountPhone();
        if (!stop && known) setAccountPhone(known);
        const knownEmail = await sessionVerifiedEmail();
        const phoneSignup = await sessionPhoneAccount();
        if (!stop) setPhoneAccount(phoneSignup);
        if (!stop) emailConfirmedRef.current = Boolean(knownEmail);
        if (!stop && knownEmail) {
          setSignupEmail(knownEmail);
          setAccountEmail(knownEmail);
        } else if (!stop) {
          setAccountEmail('');
        }
        if (!stop) setPhoneReady(true);
      } else if (!stop) {
        setPhoneReady(true);
      }
      if (who) setHomesLoading(true);
      if (who) {
        void loadAccountOnboarding({ fresh: true }).then((status) => {
          if (stop) return;
          if (status.completed || status.hasProviderProfile || status.hasMembership) {
            setProviderReady(true);
          }
        }).catch(() => undefined);
      }
      const storedRole = readSignupRole();
      if (storedRole) {
        setRole(storedRole);
        setPickedRole(true);
      }
      const pending = readPendingInvite();
      if (who && pending) {
        const ended = await magicInviteHasEnded(pending).catch(() => false);
        if (stop) return;
        if (ended) clearPendingInvite();
        else {
          navigate(pendingInvitePath(pending), { replace: true });
          return;
        }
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
        setPasskeySetupDone(false);
        return;
      }
      setHomesLoading(true);
      await acceptInvites();
      try {
        const rows = await listAccountHomes({ fresh: true });
        const ids = rows.map((home) => home.id);
        const cachedHomeId = readMeta()?.homeId ?? null;
        const seenIds = readSeenAccountHomes();
        const dropped = droppedCachedHome({ cachedHomeId, seenIds, currentIds: ids });
        const remaining = dropped ? nextHomeAfterLoss(rows, cachedHomeId) : undefined;
        if (dropped) {
          clearHomeCache();
          if (!remaining && !readHomeNotice()) rememberHomeNotice(LOST_ACCESS_COPY);
          setHomeNotice(readHomeNotice());
        } else if (clearLostAccessIfRestored(ids, seenIds)) {
          setHomeNotice(null);
        }
        rememberAccountHomes(ids);
        if (!stop) {
          setHomes(rows);
          setHomesError('');
        }
        const homePhone = rows.map((home) => home.phone ?? '').find((value) => savedCustomerPhone(value)) ?? '';
        if (!stop && homePhone) setAccountPhone(homePhone);
        if (!stop) setMine(await myJoinRequests());
        if (!stop) setOffers(await myTransferOffers().catch(() => []));
        let pendingOwnerSetup = false;
        let pendingOwnerSetupKnown = true;
        try {
          pendingOwnerSetup = await refreshOwnerSetupPending();
        } catch {
          pendingOwnerSetupKnown = false;
        }
        if (!stop) setOwnerSetupPending(pendingOwnerSetup);
        if (pendingOwnerSetup) {
          rememberSignupRole('owner');
          setRole('owner');
          setPickedRole(true);
        }
        const onboarding = await loadAccountOnboarding({ fresh: true }).catch(() => null);
        const holdForPasskeySetup = Boolean(onboarding && !onboarding.completed && !passkeySetupDone);
        if (!stop && remaining && !readPendingInvite() && pendingOwnerSetupKnown && !pendingOwnerSetup && !holdForPasskeySetup) {
          try {
            await openAccountHome(remaining);
            navigate(remaining.role === 'provider' ? '/sp' : '/', { replace: true });
            return;
          } catch {
            /* The list loaded. Stay on the chooser if this home cannot open yet. */
          }
        }
        if (!stop && rows.length === 1 && !readPendingInvite() && pendingOwnerSetupKnown && !pendingOwnerSetup && !holdForPasskeySetup) {
          try {
            await openAccountHome(rows[0]);
            navigate(rows[0].role === 'provider' ? '/sp' : '/', { replace: true });
            return;
          } catch {
            /* The list loaded. Stay on the chooser if this home cannot open yet. */
          }
        }
        if (!stop && rows.length === 0) setStep('home');
      } catch (caught) {
        if (!stop) {
          const message = caught instanceof Error ? caught.message : '';
          setHomesError(homesListErrorCopy(message));
        }
      } finally {
        if (!stop) setHomesLoading(false);
      }
    };
    void load();
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'USER_UPDATED') {
        const confirmed = Boolean(
          session?.user?.email
          && session.user.email_confirmed_at
          && !session.user.email.toLowerCase().endsWith('@invite.homebook.local'),
        );
        if (emailConfirmedRef.current === confirmed) return;
        emailConfirmedRef.current = confirmed;
      }
      void load();
    });
    return () => {
      stop = true;
      data.subscription.unsubscribe();
    };
  }, [homesReload]);

  useEffect(() => {
    const refresh = () => setHomesReload((value) => value + 1);
    window.addEventListener('homebook:homes-changed', refresh);
    return () => window.removeEventListener('homebook:homes-changed', refresh);
  }, []);

  useEffect(() => subscribeOwnerSetupPending((pending) => {
    setOwnerSetupPending(pending);
    if (!pending) return;
    rememberSignupRole('owner');
    setRole('owner');
    setPickedRole(true);
  }), []);

  useEffect(() => {
    if (!session) return;
    let stop = false;
    let handle: HomeChannelHandle = { unsubscribe: () => undefined };
    void sessionUserId().then((userId) => {
      if (stop || !userId) return;
      handle = watchHomeTables(`welcome-access-${userId}`, [
        { table: 'home_transfers' },
        { table: 'memberships', filter: `user_id=eq.${userId}` },
        { table: 'provider_memberships', filter: `user_id=eq.${userId}` },
        { table: 'home_join_requests', filter: `requester_id=eq.${userId}` },
        { table: 'owner_setup_pending', filter: `user_id=eq.${userId}` },
      ], () => {
        if (!stop) setHomesReload((value) => value + 1);
      });
    });
    return () => {
      stop = true;
      handle.unsubscribe();
    };
  }, [session]);

  const signedIn = Boolean(session);

  const startHome = () => {
    const problem = requiredPostalAddressError(address);
    if (problem) {
      setError(problem);
      revealAddressNotice();
      return;
    }
    const stored = formatPostalAddress(address);
    const phone = knownAccountPhone({ homePhone: accountPhone || signupPhone });
    const email = signupEmail || session || '';
    const contactIssue = signupContactsProblem({ email, phone });
    if (contactIssue) {
      setError(contactIssue);
      return;
    }
    setBusy(true);
    setError('');
    void trackPendingSave((async () => {
      const saved = await persistAccountContacts({ email, phone });
      const savedPhone = saved.phone;
      const key = generateHouseholdKey();
      const label = homeNameFromAddress(stored);
      await homeCreate(key, label, stored);
      await homePush(key, [], profileForPush({ name: label, address: stored, phone: savedPhone, updated_at: new Date().toISOString() }));
      await claimHome(key);
      rememberOwnerSetupPending(false);
      forgetAccountHomesCache();
      await openKey(key, savedPhone);
      navigate('/');
    })())
      .catch((caught: unknown) => {
        const message = caught instanceof Error ? caught.message : 'Could not start the home.';
        setError(message);
      })
      .finally(() => setBusy(false));
  };

  const waitingForLink = !signedIn && step === 'code' && contactKind(contact) === 'email' && !showCode;
  const homesUnknown = Boolean(homesError);
  const ownsHome = homes.some((home) => home.role === 'customer');
  const needsOwnerHome = ownerSetupPending && !ownsHome;
  const creatingAccount = !signInMode;
  const needsRoleChoice = signedIn && creatingAccount && !homesLoading && !homesUnknown && homes.length === 0 && !needsOwnerHome && !readSignupRole() && !pickedRole;
  const needsAccountPhone = signedIn && creatingAccount && phoneReady && !homesLoading && (homes.length === 0 || needsOwnerHome) && !savedCustomerPhone(accountPhone) && !savedCustomerPhone(signupPhone);
  const needsAccountEmail = signedIn && phoneAccount && phoneReady && !homesLoading && !needsAccountPhone && !accountEmail;
  const showProviderSetup = role === 'sp' && !providerReady && !needsAccountPhone && !needsAccountEmail && !needsOwnerHome && (
    (!signedIn && !splash && pickedRole && accountReady)
    || (signedIn && creatingAccount && !homesLoading && !homesUnknown && homes.length === 0)
  );
  const showAccount = (signedIn && !showProviderSetup && !needsRoleChoice && !needsAccountPhone && !needsAccountEmail) || (!signedIn && !splash && pickedRole && !accountReady);
  const showOwnerHomeForm = signedIn && (creatingAccount || needsOwnerHome) && !homesLoading && !homesUnknown && (homes.length === 0 || needsOwnerHome) && role !== 'sp' && !needsRoleChoice && !needsAccountPhone && !needsAccountEmail;
  const holdPasskeySetup = signedIn && !passkeySetupDone;

  return (
    <div className="onboard onboard-flow">
      <div className="onboard-card v3-flow-page" data-testid="welcome-onboarding">
        {!signedIn && splash ? (
          <div className="v3-flow-page splash-layout">
            <div className="splash-hero">
              <div className="splash-mark">H</div>
              <div className="splash-title">Homebook</div>
              <div className="splash-copy">One living manual for your home, every owner, and every trusted person who comes inside.</div>
            </div>
            <div className="card stack splash-points">
              <div className="splash-point"><span className="splash-check" aria-hidden>✓</span><span className="splash-label"><strong>Portable notes</strong> gated by<br />provider trade</span></div>
              <div className="splash-point"><span className="splash-check" aria-hidden>✓</span><span className="splash-label"><strong>Clock-in invoicing</strong> &<br />Venmo/Zelle pay</span></div>
              <div className="splash-point"><span className="splash-check" aria-hidden>✓</span><span className="splash-label"><strong>Smart access</strong> for people<br />you invite</span></div>
            </div>
            <InviteHomeScreenClaim />
            <div className="v3-bottom-cta">
              <button className="btn btn-block" type="button" onClick={() => { setSplash(false); setPickedRole(true); setSignInMode(true); setAccountReady(false); }}>Sign in</button>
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

        {((!signedIn && !splash && !pickedRole) || needsRoleChoice) && !holdPasskeySetup ? (
          <div className="v3-flow-page">
            <header className="v3-screenhead">
              <button type="button" className="v3-back" onClick={() => { if (!signedIn) { setSignInMode(true); setPickedRole(true); setSplash(false); } }}>← Back</button>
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
              <div className="role-copy">Build your Homebook, add family & pets, invite owners and providers, schedule visits, and pay via Venmo or Zelle.</div>
            </button>
            <button type="button" className={`card stack role-card${role === 'sp' ? ' is-selected' : ''}`} onClick={() => { setRole('sp'); rememberSignupRole('sp'); }}>
              <div className="role-head">
                <strong><span aria-hidden>🧰</span> Service Provider</strong>
                <span className="hb-pill hb-pill-muted">Cleaner · Walker · Tutor</span>
              </div>
              <div className="muted">View client Homebooks, clock in/out, build multi-session invoices with receipts, and get paid via Venmo/Zelle.</div>
            </button>
            <div className="card role-invite">
              <p className="muted" style={{ margin: 0 }}><strong>Invited as an Owner?</strong> Open the invite to create your own home. <strong>Invited as a Co-Owner?</strong> Open that link to join the existing home.</p>
            </div>
            <div className="v3-bottom-cta">
              <button className="btn btn-block" type="button" onClick={() => { rememberSignupRole(role); setPickedRole(true); setAccountReady(false); }}>
                {role === 'owner' ? 'Continue as Homeowner →' : 'Continue as Provider →'}
              </button>
              {signedIn ? <LogOutButton /> : null}
            </div>
          </div>
        ) : null}

        {holdPasskeySetup ? (
          <PasskeySetupStep onDone={() => {
            setPasskeySetupDone(true);
            setHomesReload((value) => value + 1);
          }} />
        ) : null}

        {showProviderSetup && !holdPasskeySetup ? (
          <div className="v3-flow-page" data-testid="provider-profile-setup">
            <header className="v3-screenhead">
              <button type="button" className="v3-back" onClick={() => {
                if (signedIn) {
                  try { localStorage.removeItem('homebook.signupRole'); } catch { /* Private mode can refuse storage. */ }
                  setPickedRole(false);
                  setProviderReady(false);
                } else setAccountReady(false);
              }}>← Back</button>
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
              <button className="btn btn-block" type="button" onClick={() => {
                const email = signupEmail || session || '';
                const phone = signupPhone || accountPhone;
                if (email && phone) void persistAccountContacts({ email, phone }).catch(() => undefined);
                rememberProviderOnboardingDone();
                setProviderReady(true);
                if (!signedIn) navigate('/');
              }}>Finish & Open Today →</button>
              {signedIn ? <LogOutButton /> : null}
            </div>
          </div>
        ) : null}

        {showAccount && !(!signedIn && signInMode) ? (
        <header className="v3-screenhead">
          {signedIn ? <p className="kicker">Homebook</p> : signInMode ? <p className="kicker">Homebook</p> : <button type="button" className="v3-back" onClick={() => { setSignInMode(true); setPickedRole(true); }}>← Back</button>}
          <h1 className="v3-title">{signedIn ? (homesError ? 'Could not load your homes' : needsOwnerHome ? 'Add your home' : homes.length > 1 ? 'Your homes' : homes.length === 1 ? 'Opening your home' : creatingAccount ? (role === 'sp' ? 'Waiting for a home invite' : 'Add your home') : role === 'sp' ? 'Waiting for a home invite' : 'Your homes') : resetSent ? 'Restore this app' : (passwordMode || signInMode ? (isStandaloneApp() ? 'Sign in with email' : 'Sign in') : 'Create your account')}</h1>
          <p className="v3-sub">
            {signedIn
              ? (homesError ? homesError : homes.length > 1 ? 'Choose a home, or add another address.' : homesLoading ? 'Looking up the homes on this account.' : role === 'sp' ? 'Ask a homeowner to invite this email. Their home opens after you accept.' : 'Add a home photo if you have one. Nested starter sections load with the home.')
              : resetSent
                ? 'Tap the email link, then paste the restore ticket here.'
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
              navigate('/restore-handoff');
            }}
          >
            <p className="notice">{RESTORE_EMAIL_COPY}</p>
            <Link className="btn" to="/restore-handoff">Paste restore ticket</Link>
            {error ? <p className="notice">{error}</p> : null}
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
            <button className="btn btn-ghost" type="button" onClick={() => { setResetSent(false); setError(''); clearPendingRestore(); }}>
              Back to sign in
            </button>
          </form>
        ) : null}

        {!signedIn && !resetSent && !passwordMode && showAccount && !accountReady && signInMode ? (
          <AccountSignIn
            defaultEmail={contact}
            defaultPhone={signupPhone}
            onCreateAccount={(phone) => {
              if (phone) {
                try {
                  rememberSignupPhone(phone);
                } catch {
                  /* Keep the typed number even if local storage refuses it. */
                }
                setSignupPhone(phone);
              }
              setSignInMode(false);
              setPickedRole(false);
              setAccountReady(false);
              setSplash(false);
            }}
          />
        ) : null}

        {!signedIn && !resetSent && !passwordMode && showAccount && !accountReady && !signInMode ? (
          <>
          {isStandaloneApp() ? <InviteHomeScreenClaim /> : null}
          {phoneMode ? (
            <div className="stack account-form v3-flow-page" data-testid="welcome-phone-signin">
              <p className="otp-or">— OR PHONE —</p>
              <PhoneSignInPanel
                defaultPhone={signupPhone}
                knownEmail={contact}
                intent="signup"
                onUnpaired={(phone) => {
                  try {
                    rememberSignupPhone(phone);
                  } catch {
                    /* Keep the typed number even if storage refuses it. */
                  }
                  setSignupPhone(phone);
                  setPhoneMode(false);
                  setError('');
                }}
                onSignInInstead={(phone) => {
                  if (phone) setSignupPhone(phone);
                  setPhoneMode(false);
                  setSignInMode(true);
                  setPickedRole(true);
                  setError('');
                }}
                onUseEmail={() => {
                  setPhoneMode(false);
                  setSignInMode(true);
                  setPickedRole(true);
                  setError('');
                }}
              />
              <button className="btn btn-ghost btn-block" type="button" onClick={() => { setPhoneMode(false); setError(''); }}>
                {EMAIL_SIGN_IN_LABEL}
              </button>
            </div>
          ) : (
          <form
            className="stack account-form v3-flow-page"
            data-testid="welcome-email-signin"
            onKeyDown={onFormKeyDown}
            onSubmit={(event) => {
              event.preventDefault();
              setError('');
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
              if (!kind) {
                setError(SIGN_IN_EMAIL_COPY);
                return;
              }
              if (kind === 'phone') {
                setError(SIGN_IN_EMAIL_COPY);
                return;
              }
              if (!signInMode) {
                const contactIssue = signupContactsProblem({ email: contact, phone: signupPhone });
                if (contactIssue) {
                  setError(contactIssue);
                  return;
                }
                try {
                  rememberSignupPhone(signupPhone);
                  void persistAccountContacts({ email: contact, phone: signupPhone }).catch(() => undefined);
                } catch (caught) {
                  setError(caught instanceof Error ? caught.message : 'Add both your email address and phone number.');
                  return;
                }
              } else {
                const emailIssue = signupEmailProblem(contact);
                if (emailIssue) {
                  setError(emailIssue);
                  return;
                }
              }
              setBusy(true);
              const send = requestEmailOtp(contact, signupRedirect(role), signInMode ? undefined : { phone: signupPhone, email: contact.trim() });
              void send
                .then(() => {
                  rememberPendingRestore({ email: contact, kind: 'signin' });
                  setStep('code');
                  setShowCode(false);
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
            {!signInMode ? (
              <div className="name-photo-row">
                <span className="signup-photo" aria-hidden>📷</span>
                <label className="field" style={{ flex: 1 }}>
                  <span className="field-label">Full Name</span>
                  <input value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Your name" />
                </label>
              </div>
            ) : null}
            {signInMode ? (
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
            ) : (
              <SignupContactFields
                email={contact}
                phone={signupPhone}
                onEmail={setContact}
                onPhone={setSignupPhone}
              />
            )}
            {notice ? <p className="notice" data-testid={notice === MAGIC_LINK_COPY ? 'magic-link-copy' : 'sign-in-notice'}>{notice}</p> : null}
            {waitingForLink ? (
              <p className="notice" data-testid="open-email-link">Open the sign-in link in that email. It does not include a 6-digit code unless you request one.</p>
            ) : null}
            {step === 'code' && contactKind(contact) === 'email' && showCode ? (
              <p className="muted" data-testid="restore-in-app-copy">{RESTORE_CODE_COPY}</p>
            ) : null}
            {step === 'code' && contactKind(contact) === 'email' ? (
              <Link className="btn btn-ghost" to="/restore-handoff">Paste restore ticket</Link>
            ) : null}
            {error ? <p className="notice">{error}</p> : null}
            <div className="v3-bottom-cta">
              <button className="btn btn-block" type="submit" disabled={busy || (!signInMode && !signupContactsReady({ email: contact, phone: signupPhone }))}>
                {busy ? (waitingForLink ? 'Sending…' : 'Checking…') : waitingForLink ? 'Resend sign-in link' : showCode || step === 'code' ? 'Verify & Continue' : 'Send link'}
              </button>
              <span hidden>{step === 'code' ? 'Verify & Continue' : 'Send link'}</span>
              {signInMode ? (
                <>
                  <button className="btn btn-ghost btn-block" type="button" data-testid="use-phone-sign-in" onClick={() => { setError(''); setNotice(''); setPhoneMode(true); }}>{PHONE_SIGN_IN_LABEL}</button>
                  <button className="btn btn-ghost btn-block" type="button" onClick={() => { setError(''); setNotice(''); setPasswordMode(true); }}>Use a password</button>
                  <Link className="btn btn-ghost btn-block" to="/restore-handoff">Paste restore ticket</Link>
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
                </>
              ) : (
                <>
                  <button className="btn btn-ghost btn-block" type="button" data-testid="use-phone-sign-in" onClick={() => { setError(''); setNotice(''); setPhoneMode(true); }}>Text a code to my phone</button>
                  <span hidden>Use a password</span>
                </>
              )}
              {isStandaloneApp() && signInMode ? (
                <button
                  className="btn btn-ghost btn-block"
                  type="button"
                  onClick={() => {
                    setSignInMode(false);
                    setPickedRole(false);
                    setAccountReady(false);
                    setSplash(false);
                  }}
                >
                  Create new account
                </button>
              ) : null}
            </div>
          </form>
          )}
          </>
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
          </form>
        ) : null}

        {needsAccountEmail && !holdPasskeySetup ? (
          <form
            className="card stack"
            data-testid="signup-email-step"
            onSubmit={(event) => {
              event.preventDefault();
              const emailIssue = signupEmailProblem(signupEmail);
              if (emailIssue) {
                setError(emailIssue);
                return;
              }
              setBusy(true);
              setError('');
              void requestAccountEmail(signupEmail)
                .then(() => persistAccountContacts({ email: signupEmail, phone: accountPhone || signupPhone }).catch(() => undefined))
                .then(() => sessionVerifiedEmail())
                .then((confirmed) => {
                  if (confirmed) setAccountEmail(confirmed);
                  setNotice('Add and verify an email address. Check your inbox for the confirmation link.');
                })
                .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The email address could not be saved.'))
                .finally(() => setBusy(false));
            }}
          >
            <h2 style={{ margin: 0 }}>Add and verify an email address</h2>
            <p className="muted" style={{ margin: 0 }}>Add and verify an email address before finishing setup.</p>
            <label className="field">
              <span className="field-label">Email</span>
              <input type="email" value={signupEmail} onChange={(event) => setSignupEmail(event.target.value)} data-testid="signup-email-verify" />
            </label>
            {notice ? <p className="notice">{notice}</p> : null}
            {error ? <p className="notice">{error}</p> : null}
            <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save email'}</button>
          </form>
        ) : null}

        {needsAccountPhone && !holdPasskeySetup ? (
          <div className="card stack" data-testid="signup-phone-step">
            <h2 style={{ margin: 0 }}>Your phone</h2>
            <p className="muted" style={{ margin: 0 }}>Verify this number with a text code so it can sign you in later. You can also save it as a contact only.</p>
            <OwnPhoneVerify
              defaultPhone={signupPhone}
              testId="signup-phone"
              onContactSaved={(phone) => {
                setAccountPhone(phone);
                setSignupPhone(phone);
              }}
              onVerified={(phone) => {
                setAccountPhone(phone);
                setSignupPhone(phone);
              }}
            />
          </div>
        ) : null}

        {signedIn && !needsAccountPhone && !holdPasskeySetup ? (
          <section className="card stack">
            {homesLoading ? <p className="muted">Loading your homes…</p> : null}
            {homesError ? (
              <div className="stack" data-testid="homes-list-retry">
                <p className="notice">{homesError}</p>
                <button
                  className="btn"
                  type="button"
                  onClick={() => {
                    forgetAccountHomesCache();
                    setHomesError('');
                    setHomesLoading(true);
                    setHomesReload((value) => value + 1);
                  }}
                >
                  Try again
                </button>
              </div>
            ) : null}
            {homes.length > 1 ? <h2 style={{ margin: 0 }}>Your homes</h2> : null}
            {homes.map((home) => (
              <button
                key={`${home.id}:${home.role}`}
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setError('');
                  void openAccountHome(home)
                    .then(() => navigate(home.role === 'provider' ? '/sp' : '/'))
                    .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not open that home.'));
                }}
              >
                {home.name} · {home.role === 'provider' ? 'Helper' : 'Owner'}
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
                      .then(() => {
                        forgetAccountHomesCache();
                        return listAccountHomes({ fresh: true });
                      })
                      .then((rows) => {
                        setHomes(rows);
                        setOffers((currentOffers) => currentOffers.filter((row) => row.id !== offer.id));
                        const home = rows.find((row) => row.id === offer.home_id && row.role !== 'provider')
                          ?? rows.find((row) => row.id === offer.home_id);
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
            <LogOutButton className="btn btn-soft" />
            {showOwnerHomeForm ? (
            <form
              className="stack"
              onKeyDown={onFormKeyDown}
              onSubmit={(event) => {
                event.preventDefault();
                startHome();
              }}
            >
              <PostalAddressFields value={address} onChange={setAddress} suggest />
              <SignupContactFields
                email={signupEmail || session || ''}
                phone={signupPhone || accountPhone}
                onEmail={setSignupEmail}
                onPhone={(value) => {
                  setSignupPhone(value);
                  setAccountPhone(value);
                }}
              />
              <OwnPhoneVerify
                defaultPhone={signupPhone || accountPhone}
                testId="onboard-own-phone"
                onContactSaved={(phone) => {
                  setSignupPhone(phone);
                  setAccountPhone(phone);
                }}
                onVerified={(phone) => {
                  setSignupPhone(phone);
                  setAccountPhone(phone);
                }}
              />
              {error ? <p className="notice" data-testid="address-error">{error}</p> : null}
              {/already manages this address/i.test(error) ? (
                <button
                  className="btn btn-soft"
                  type="button"
                  disabled={joinBusy}
                  onClick={() => {
                    const problem = requiredPostalAddressError(address);
                    if (problem) {
                      setError(problem);
                      revealAddressNotice();
                      return;
                    }
                    setJoinBusy(true);
                    void requestJoinHome(address, 'Please add me to this home.')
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
              <FormActions label={busy ? 'Opening…' : 'Open Today'} disabled={busy || !signupContactsReady({ email: signupEmail || session || '', phone: signupPhone || accountPhone })} />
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
