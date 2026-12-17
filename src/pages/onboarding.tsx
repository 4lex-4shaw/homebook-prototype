import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { formatKey, generateHouseholdKey, keyOk, normalizeKey, recoveryLink } from '../lib/household';
import { homeCreate, homePush } from '../lib/householdRemote';
import { cleanPhone, phoneProblem } from '../lib/providers';
import { CONFIRM_EMAIL_COPY, EMAIL_CONFIRMED_COPY, MIN_PASSWORD_LENGTH, SAME_PASSWORD_COPY, acceptInvites, claimHome, isUnconfirmedAuthError, listAccountHomes, passwordProblem, pickInvitedProviderHome, requestPasswordReset, sessionEmail, signInAccount, signOutAccount, signUpAccount, updatePassword, type AccountHome } from '../lib/account';
import { supabase, takeEmailConfirmedNotice } from '../lib/supabaseClient';
import { useHousehold } from '../lib/householdContext';
import { clearHomeCache, readMeta, writeMeta } from '../lib/householdCache';
import { inviteThreadPath } from '../lib/inbox';
import { droppedCachedHome, dismissHomeNotice, readHomeNotice, readSeenAccountHomes, rememberAccountHomes, rememberHomeNotice } from '../lib/homeNotice';
import { ADDRESS_OWNED_COPY, acceptHomeTransfer, cancelHomeTransfer, myJoinRequests, myOutgoingTransfers, myTransferOffers, ownRequestLine, requestJoinHome, transferHome, transferProblem, type OwnJoinRequest, type TransferOffer } from '../lib/joinHome';
import { backupSyncLines, LOST_ACCESS_COPY, showPhoneCard, showRecoveryTools } from '../lib/syncFailure';
import { US_STATES, emptyPostalAddress, formatPostalAddress, postalAddressError, type PostalAddress } from '../lib/address';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { ResendConfirmation } from '../components/ResendConfirmation';
import { InstallApp } from '../components/InstallApp';
import { PasswordField, passwordEntry } from '../components/PasswordField';
import { feedbackMuted, setFeedbackMuted } from '../lib/tap';

function HomeSwitcher() {
  const { openAccountHome } = useHousehold();
  const navigate = useNavigate();
  const [homes, setHomes] = useState<AccountHome[]>([]);
  useEffect(() => {
    let stop = false;
    void sessionEmail().then(async (email) => {
      if (!email || stop) return;
      try {
        const rows = await listAccountHomes();
        if (!stop) setHomes(rows);
      } catch {
        /* The accounts migration may not be applied yet. */
      }
    });
    return () => {
      stop = true;
    };
  }, []);
  if (homes.length < 2) return null;
  return (
    <section className="card stack">
      <h2 style={{ margin: 0 }}>Switch home</h2>
      {homes.map((home) => (
        <button key={home.id} type="button" className="btn btn-ghost" onClick={() => void openAccountHome(home).then(() => navigate(home.role === 'provider' ? '/sp' : '/'))}>
          {homeLabel(home)}
        </button>
      ))}
    </section>
  );
}

function homeLabel(home: AccountHome): string {
  const place = home.address?.trim();
  const role = home.role === 'provider' ? 'Provider' : 'Owner';
  return [home.name, place, role].filter(Boolean).join(' · ');
}

export function PrivacyNote() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    void sessionEmail().then((email) => setSignedIn(Boolean(email)));
  }, []);
  return (
    <p className="muted">
      {signedIn
        ? 'This home is on your account. Door codes, voice, and photos stay on the phone that saved them.'
        : 'Sign in to keep a home on your account. A recovery link opens a home that has no account yet. Pasting a code needs you to be signed in. Door codes, voice, and photos stay on the phone that saved them.'}
    </p>
  );
}

export function CustomerPhoneForm() {
  const { phone, savePhone } = useHousehold();
  const [value, setValue] = useState(phone);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setValue(phone);
  }, [phone]);

  return (
    <form
      className="stack"
      onKeyDown={onFormKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        const problem = savePhone(value);
        setError(problem);
        setSaved(!problem);
      }}
    >
      <label className="field">
        <span className="field-label">Phone</span>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={value}
          maxLength={40}
          placeholder="917-555-0100"
          data-testid="customer-phone"
          onChange={(event) => {
            setValue(event.target.value);
            setSaved(false);
          }}
        />
      </label>
      {error ? <p className="notice">{error}</p> : null}
      {saved ? <p className="muted">Phone saved.</p> : null}
      <FormActions label="Save phone" />
    </form>
  );
}

export function Onboarding() {
  const { startHome, tryDemo, openKey, openAccountHome, closeHome } = useHousehold();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [postal, setPostal] = useState<PostalAddress>(emptyPostalAddress);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [signError, setSignError] = useState('');
  const [confirmPending, setConfirmPending] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [claimError, setClaimError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const emailRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [purpose, setPurpose] = useState<'sign-in' | 'create'>('sign-in');
  const [session, setSession] = useState<string | null>(null);
  const [homes, setHomes] = useState<AccountHome[]>([]);
  const [homesReady, setHomesReady] = useState(false);
  const [notice, setNotice] = useState('');
  const [ownedAddress, setOwnedAddress] = useState(false);
  const [joinNote, setJoinNote] = useState('');
  const [mine, setMine] = useState<OwnJoinRequest[]>([]);
  const [offers, setOffers] = useState<TransferOffer[]>([]);
  const [homeNotice, setHomeNotice] = useState(() => readHomeNotice());

  useEffect(() => {
    let stop = false;
    let flight: Promise<void> | null = null;
    const load = () => {
      if (flight) return flight;
      flight = loadHomes().finally(() => {
        flight = null;
      });
      return flight;
    };
    const loadHomes = async () => {
      const who = await sessionEmail();
      if (stop) return;
      setSession(who);
      if (!who) {
        setHomes([]);
        setMine([]);
        setHomesReady(true);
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
        setHomes(rows);
        setHomesReady(true);
        setMine(await myJoinRequests());
        setOffers(await myTransferOffers().catch(() => []));
      } catch (caught) {
        if (!stop) {
          setHomesReady(true);
          setNotice(caught instanceof Error ? caught.message : 'Homes could not be listed.');
        }
      }
    };
    if (takeEmailConfirmedNotice()) setNotice(EMAIL_CONFIRMED_COPY);
    void load();
    const { data } = supabase.auth.onAuthStateChange(() => void load());
    return () => {
      stop = true;
      data.subscription.unsubscribe();
    };
  }, []);

  return (
    <div className="onboard">
      <div className="onboard-card stack-lg">
        <header className="stack">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">{session ? 'Your homes' : purpose === 'create' ? 'Create your account' : 'Sign in to Homebook'}</h1>
          <p className="lede">
            {session
              ? `Signed in as ${session}. A home stays with this account.`
              : purpose === 'create'
                ? 'The password stays visible while you choose it. You can hide it.'
                : 'Customers and providers sign in. The sample apartment does not.'}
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
        <InstallApp />
        {!session ? (
          <form
            className="card stack"
            onSubmit={(event) => {
              event.preventDefault();
              if (purpose === 'create' && confirmPending) {
                setNotice(CONFIRM_EMAIL_COPY);
                setSignError('Use the first confirmation email. Another tap replaces the sign-in code, and the account keeps the first password.');
                return;
              }
              setSignError('');
              setNotice('');
              setConfirmPending(false);
              setNeedsConfirm(false);
              if (purpose === 'create') {
                const problem = passwordProblem(password);
                if (problem) {
                  setSignError(problem);
                  return;
                }
                setBusy(true);
                void signUpAccount(email, password)
                  .then((message) => {
                    setNotice(message);
                    setConfirmPending(message === CONFIRM_EMAIL_COPY);
                  })
                  .catch((caught: unknown) => {
                    setSignError(caught instanceof Error ? caught.message : 'Could not create the account.');
                    setNeedsConfirm(isUnconfirmedAuthError(caught));
                  })
                  .finally(() => setBusy(false));
                return;
              }
              setBusy(true);
              void signInAccount(email, password)
                  .catch((caught: unknown) => {
                    setSignError(caught instanceof Error ? caught.message : 'Could not sign in.');
                    setNeedsConfirm(isUnconfirmedAuthError(caught));
                    emailRef.current?.focus();
                  })
                .finally(() => setBusy(false));
            }}
          >
            <label className="field">
              <span className="field-label">Email</span>
              <input
                ref={emailRef}
                type="email"
                value={email}
                autoComplete="username"
                aria-invalid={signError ? true : undefined}
                aria-describedby={signError ? 'sign-error' : undefined}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <PasswordField
              key={purpose}
              label="Password"
              value={password}
              onChange={setPassword}
              required
              {...passwordEntry(purpose)}
            />
            {signError ? <p className="notice" id="sign-error" role="alert">{signError}</p> : null}
            {notice ? <p className="notice">{notice}</p> : null}
            {confirmPending || needsConfirm ? <ResendConfirmation email={email} disabled={busy} /> : null}
            <div className="cluster">
              <button className="btn" type="submit" disabled={busy}>
                {purpose === 'create' ? (busy ? 'Creating account…' : 'Create account') : (busy ? 'Signing in…' : 'Sign in')}
              </button>
              <button
                className="btn btn-ghost"
                type="button"
                disabled={busy}
                onClick={() => {
                  const next = purpose === 'sign-in' ? 'create' : 'sign-in';
                  setPurpose(next);
                  setSignError('');
                  setNotice('');
                  setConfirmPending(false);
                  setNeedsConfirm(false);
                  if (next === 'create') emailRef.current?.focus();
                }}
              >
                {purpose === 'sign-in' ? 'Create an account' : 'Sign in instead'}
              </button>
              <button
                className="btn btn-ghost"
                type="button"
                disabled={busy || !email.trim()}
                onClick={() => {
                  setBusy(true);
                  setSignError('');
                  setNotice('');
                  setConfirmPending(false);
                  setNeedsConfirm(false);
                  void requestPasswordReset(email)
                    .then(() => setNotice('If an account uses that email, the reset link is in that inbox.'))
                    .catch((caught: unknown) => setSignError(caught instanceof Error ? caught.message : 'Could not send a reset link.'))
                    .finally(() => setBusy(false));
                }}
              >
                Forgot password
              </button>
            </div>
            <p className="faint">Passwords need at least {MIN_PASSWORD_LENGTH} characters. The project email service sends the reset link.</p>
          </form>
        ) : null}
        {session ? (
          <section className="card stack">
            <h2 style={{ margin: 0 }}>Open a home</h2>
            {!homesReady ? <p className="muted">Loading homes…</p> : null}
            {homesReady && homes.length === 0 ? <p className="muted">No homes on this account yet.</p> : null}
            {homes.map((home) => (
              <button
                key={home.id}
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  void openAccountHome(home)
                    .then(() => navigate(home.role === 'provider' ? '/sp' : '/'))
                    .catch((caught: unknown) => setNotice(caught instanceof Error ? caught.message : 'Could not open that home.'));
                }}
              >
                {homeLabel(home)}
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
                        setOffers((current) => current.filter((row) => row.id !== offer.id));
                        const home = rows.find((row) => row.id === offer.home_id);
                        if (!home) return;
                        return openAccountHome(home).then(() => navigate(home.role === 'provider' ? '/sp' : '/'));
                      })
                      .catch((caught: unknown) => setNotice(caught instanceof Error ? caught.message : 'Could not accept the transfer.'));
                  }}
                >
                  Accept {offer.home_name || 'this home'}
                </button>
              </div>
            ))}
            <button className="btn btn-soft" type="button" onClick={() => { void signOutAccount().then(() => closeHome()); }}>Sign out</button>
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
            {notice ? <p className="notice">{notice}</p> : null}
          </section>
        ) : null}
        <form
          className="card stack"
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            const problem = postalAddressError(postal);
            if (problem) {
              setPhoneError('');
              setError(problem);
              return;
            }
            const phoneClean = cleanPhone(phone);
            const phoneIssue = phoneProblem(phoneClean);
            if (phoneIssue) {
              setError('');
              setPhoneError(phoneIssue);
              return;
            }
            setPhoneError('');
            const address = formatPostalAddress(postal);
            if (!session) {
              try {
                startHome({ name, address, phone: phoneClean });
                navigate('/');
              } catch (caught) {
                setError(caught instanceof Error ? caught.message : 'Add a name or an address.');
              }
              return;
            }
            setBusy(true);
            setOwnedAddress(false);
            void (async () => {
              const key = generateHouseholdKey();
              const label = name.trim() || address;
              const now = new Date().toISOString();
              await homeCreate(key, label, address);
              if (phoneClean) await homePush(key, [], { name: label, address, phone: phoneClean, updated_at: now });
              await claimHome(key);
              await openKey(key, phoneClean);
              navigate('/');
            })()
              .catch((caught: unknown) => {
                const message = caught instanceof Error ? caught.message : 'Could not start the home.';
                if (message === ADDRESS_OWNED_COPY) {
                  setOwnedAddress(true);
                  setError('');
                  return;
                }
                setError(message);
              })
              .finally(() => setBusy(false));
          }}
        >
          <label className="field">
            <span className="field-label">Home name</span>
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Riverside" autoComplete="organization" />
          </label>
          <label className="field">
            <span className="field-label">Address Line 1</span>
            <input
              value={postal.line1}
              onChange={(event) => setPostal({ ...postal, line1: event.target.value })}
              placeholder="412 West 22nd Street"
              autoComplete="address-line1"
            />
          </label>
          <label className="field">
            <span className="field-label">Address Line 2</span>
            <input
              value={postal.line2}
              onChange={(event) => setPostal({ ...postal, line2: event.target.value })}
              placeholder="Apt, suite, unit"
              autoComplete="address-line2"
            />
          </label>
          <label className="field">
            <span className="field-label">City</span>
            <input
              value={postal.city}
              onChange={(event) => setPostal({ ...postal, city: event.target.value })}
              placeholder="New York"
              autoComplete="address-level2"
            />
          </label>
          <div className="field-pair">
            <label className="field">
              <span className="field-label">State</span>
              <select value={postal.state} onChange={(event) => setPostal({ ...postal, state: event.target.value })} autoComplete="address-level1">
                <option value="">Choose</option>
                {US_STATES.map((state) => (
                  <option key={state.code} value={state.code}>
                    {state.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Zip</span>
              <input
                value={postal.zip}
                onChange={(event) => setPostal({ ...postal, zip: event.target.value })}
                placeholder="10011"
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={10}
              />
            </label>
          </div>
          <label className="field">
            <span className="field-label">Phone</span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              maxLength={40}
              placeholder="917-555-0100"
              onChange={(event) => {
                setPhone(event.target.value);
                setPhoneError('');
              }}
            />
          </label>
          {phoneError ? <p className="notice">{phoneError}</p> : null}
          {error ? <p className="notice">{error}</p> : null}
          {ownedAddress ? (
            <div className="notice stack">
              <p style={{ margin: 0 }}>{ADDRESS_OWNED_COPY}</p>
              <label className="field">
                <span className="field-label">Note</span>
                <textarea value={joinNote} onChange={(event) => setJoinNote(event.target.value)} maxLength={500} placeholder="Optional note for the person who manages this address" />
              </label>
              <button
                className="btn"
                type="button"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void requestJoinHome(postal, joinNote)
                    .then((sentence) => {
                      setNotice(sentence);
                      setOwnedAddress(false);
                      return myJoinRequests().then(setMine);
                    })
                    .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not send the request.'))
                    .finally(() => setBusy(false));
                }}
              >
                Request to join
              </button>
            </div>
          ) : null}
          <FormActions label="Start my home" />
        </form>
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Try the demo</h2>
          <p className="muted" style={{ margin: 0 }}>
            A sample apartment with made-up people. Kept separate from your home.
          </p>
          <button
            className="btn btn-ghost"
            type="button"
            onClick={() => {
              tryDemo();
              navigate('/');
            }}
          >
            Try the demo
          </button>
        </section>
        <form
          className="card stack"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            setClaimError('');
            const trimmed = code.trim();
            if (!trimmed) {
              setClaimError('Paste a recovery code.');
              setBusy(false);
              return;
            }
            if (!keyOk(normalizeKey(trimmed))) {
              setClaimError('That recovery code doesn’t look right.');
              setBusy(false);
              return;
            }
            if (!session) {
              setClaimError('Sign in, then claim the recovery code.');
              setBusy(false);
              return;
            }
            const already = homes.some((home) => home.recovery_key === normalizeKey(trimmed));
            void claimHome(normalizeKey(trimmed))
              .then(() => openKey(trimmed))
              .then(() => {
                if (already) setNotice('This home is already on your account.');
                navigate('/');
              })
              .catch((caught: unknown) => setClaimError(caught instanceof Error ? caught.message : 'That code didn’t open a home.'))
              .finally(() => setBusy(false));
          }}
        >
          <label className="field">
            <span className="field-label">Recovery code</span>
            <input
              value={code}
              onChange={(event) => setCode(event.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Paste a code from another phone"
            />
          </label>
          {claimError ? <p className="notice">{claimError}</p> : null}
          <button className="btn btn-soft" type="submit" disabled={busy}>
            {busy ? 'Opening…' : 'Open my home'}
          </button>
        </form>
        <PrivacyNote />
      </div>
    </div>
  );
}

export function RecoverPage() {
  const { code = '' } = useParams();
  const { openKey, recoveryKey } = useHousehold();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const key = normalizeKey(decodeURIComponent(code));

  useEffect(() => {
    if (!keyOk(key)) {
      setError('That recovery link is incomplete.');
      return;
    }
    if (recoveryKey === key) {
      navigate('/', { replace: true });
      return;
    }
    let cancel = false;
    void openKey(key)
      .then(() => {
        if (!cancel) navigate('/', { replace: true });
      })
      .catch((caught: unknown) => {
        if (!cancel) setError(caught instanceof Error ? caught.message : 'That code didn’t open a home.');
      });
    return () => {
      cancel = true;
    };
  }, [key, recoveryKey, openKey, navigate]);

  return (
    <div className="onboard">
      <div className="onboard-card card stack">
        <h1 className="page-title">Opening your home</h1>
        {error ? <p className="notice">{error}</p> : <p className="muted">Checking the recovery code.</p>}
        {error ? (
          <Link className="btn" to="/">
            Back
          </Link>
        ) : null}
      </div>
    </div>
  );
}

export function BackupPage() {
  const { demo, recoveryKey, syncLabel, syncPhase, syncWarning, deleteHome, leaveDemo, closeHome, name, address, phone, setProfile } = useHousehold();
  const [transferEmail, setTransferEmail] = useState('');
  const [transferConfirm, setTransferConfirm] = useState(false);
  const [transferMessage, setTransferMessage] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);
  const [outgoing, setOutgoing] = useState<TransferOffer[]>([]);
  const [homeName, setHomeName] = useState(name);
  const [homeAddress, setHomeAddress] = useState(address);
  const [homeMessage, setHomeMessage] = useState('');
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(() => feedbackMuted());
  const homeId = readMeta()?.homeId ?? '';

  useEffect(() => {
    if (!recoveryKey || !homeId) return;
    let stop = false;
    void myOutgoingTransfers(homeId)
      .then((rows) => {
        if (!stop) setOutgoing(rows);
      })
      .catch(() => {
        if (!stop) setOutgoing([]);
      });
    return () => {
      stop = true;
    };
  }, [recoveryKey, homeId, transferMessage]);

  if (demo) {
    return (
      <div className="stack-lg">
        <header className="stack">
          <p className="kicker">Demo</p>
          <h1 className="page-title">This is the sample apartment</h1>
          <p className="lede">Sample people and notes. They stay on this phone and are not backed up.</p>
        </header>
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Sounds and haptics</h2>
          <p className="muted">A quiet tick for navigation, a different tone when something is saved or refused.</p>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              const next = !muted;
              setFeedbackMuted(next);
              setMuted(next);
            }}
          >
            {muted ? 'Turn sounds on' : 'Mute sounds and haptics'}
          </button>
        </section>
        <button
          className="btn"
          type="button"
          onClick={() => {
            leaveDemo();
            navigate('/');
          }}
        >
          {name ? 'Back to my home' : 'Start my home'}
        </button>
      </div>
    );
  }

  if (syncPhase === 'blocked' && syncWarning === LOST_ACCESS_COPY) {
    return (
      <div className="stack-lg">
        <header className="stack">
          <h1 className="page-title">{LOST_ACCESS_COPY}</h1>
          <p className="lede">Notes, providers, and the address were removed from this phone.</p>
        </header>
        <button className="btn" type="button" onClick={() => { closeHome(); navigate('/'); }}>All homes</button>
      </div>
    );
  }

  const link = recoveryKey ? recoveryLink(recoveryKey) : '';
  const lines = backupSyncLines({ syncLabel, syncPhase, syncWarning });
  const recoveryTools = Boolean(recoveryKey) && showRecoveryTools({ syncPhase, syncWarning });
  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
    } catch {
      setCopied('');
    }
  };

  return (
    <div className="stack-lg">
      <header className="stack">
        <p className="kicker">Back up</p>
        <h1 className="page-title">Open this home on another phone</h1>
        <p className="lede">
          {recoveryTools
            ? 'Save the recovery link. On another phone, open that link. If this home is on an account, sign in there too. Pasting the code needs a signed-in account.'
            : recoveryKey
              ? 'This phone cannot open a backup for this home.'
              : 'This home is shared with you. The recovery code stays with the customer.'}
        </p>
        {lines.status ? <p data-testid="sync-status">{lines.status}</p> : null}
        {lines.notice ? <p className="notice" data-testid={lines.status ? undefined : 'sync-status'}>{lines.notice}</p> : null}
      </header>
      {recoveryKey ? (
        <form
          className="card stack"
          onSubmit={(event) => {
            event.preventDefault();
            const meta = readMeta();
            if (!meta?.key) {
              setHomeMessage('Open the home on this phone first.');
              return;
            }
            const nextName = homeName.trim();
            const nextAddress = homeAddress.trim();
            if (!nextName && !nextAddress) {
              setHomeMessage('Add a name or an address.');
              return;
            }
            const label = nextName || nextAddress;
            setBusy(true);
            void homePush(meta.key, [], { name: label, address: nextAddress, phone, updated_at: new Date().toISOString() })
              .then(() => {
                writeMeta({ ...meta, name: label, address: nextAddress });
                setProfile(label, nextAddress, phone);
                setHomeMessage('Saved.');
              })
              .catch((caught: unknown) => setHomeMessage(caught instanceof Error ? caught.message : 'Could not save the home.'))
              .finally(() => setBusy(false));
          }}
        >
          <h2 style={{ margin: 0 }}>Home name and address</h2>
          <label className="field">
            <span className="field-label">Home name</span>
            <input value={homeName} onChange={(event) => setHomeName(event.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Address</span>
            <input value={homeAddress} onChange={(event) => setHomeAddress(event.target.value)} />
          </label>
          {homeMessage ? <p className="notice">{homeMessage}</p> : null}
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save home'}</button>
        </form>
      ) : null}
      {recoveryKey && showPhoneCard({ ask: true, syncPhase, syncWarning }) ? (
        <section className="card stack" id="your-phone" data-testid="customer-phone-settings">
          <h2 style={{ margin: 0 }}>Your phone</h2>
          <CustomerPhoneForm />
        </section>
      ) : null}
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Account</h2>
        <div className="cluster">
          <button className="btn btn-ghost" type="button" onClick={() => { closeHome(); navigate('/'); }}>
            All homes
          </button>
          <button
            className="btn btn-ghost"
            type="button"
            onClick={() => {
              void signOutAccount().finally(() => {
                closeHome();
                navigate('/');
              });
            }}
          >
            Sign out
          </button>
        </div>
      </section>
      {recoveryTools ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Recovery code</h2>
          <p className="recovery-code" data-testid="recovery-code">
            {formatKey(recoveryKey)}
          </p>
          <div className="cluster">
            <button className="btn" type="button" onClick={() => void copy(link, 'Link copied')} disabled={!link}>
              Copy recovery link
            </button>
            <button className="btn btn-ghost" type="button" onClick={() => void copy(recoveryKey, 'Code copied')} disabled={!recoveryKey}>
              Copy code
            </button>
          </div>
          {copied ? <p className="muted">{copied}</p> : null}
          {link ? <p className="faint">Treat the link like a password.</p> : null}
        </section>
      ) : !recoveryKey ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Shared with you</h2>
          <p className="muted">
            {readMeta()?.role === 'provider'
              ? 'The recovery code stays with the customer. You see the notes for your trade, your visits, and your messages.'
              : 'The recovery code stays with the owner. You can use this home. You cannot delete it or transfer it.'}
          </p>
        </section>
      ) : null}
      <HomeSwitcher />
      <section className="card stack">
        <h2 style={{ margin: 0 }}>What is saved</h2>
        <PrivacyNote />
        <p className="muted">Door codes, voice, and photos stay on the phone that saved them. The words of a door code are not in the backup.</p>
      </section>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Sounds and haptics</h2>
        <p className="muted">A quiet tick for navigation, a different tone when something is saved or refused. Reduced motion turns both off.</p>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            const next = !muted;
            setFeedbackMuted(next);
            setMuted(next);
          }}
        >
          {muted ? 'Turn sounds on' : 'Mute sounds and haptics'}
        </button>
      </section>
      {recoveryKey ? <section className="card stack">
        <h2 style={{ margin: 0 }}>Transfer this home</h2>
        <p className="muted">They accept from Your homes before anything moves. You can cancel until then. Messages and provider threads stay. A person who is already a provider on this home cannot become the owner here.</p>
        {outgoing.map((offer) => (
          <div key={offer.id} className="notice">
            <p style={{ margin: 0 }}>Waiting for {offer.email} to accept. This home is still yours.</p>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => {
                void cancelHomeTransfer(offer.id)
                  .then(() => {
                    setOutgoing((current) => current.filter((row) => row.id !== offer.id));
                    setTransferMessage('Transfer cancelled. This home stays with you.');
                  })
                  .catch((caught: unknown) => setTransferMessage(caught instanceof Error ? caught.message : 'Could not cancel the transfer.'));
              }}
            >
              Cancel transfer
            </button>
          </div>
        ))}
        <label className="field">
          <span className="field-label">New owner email</span>
          <input type="email" value={transferEmail} onChange={(event) => { setTransferEmail(event.target.value); setTransferConfirm(false); }} />
        </label>
        {transferMessage ? <p className="notice">{transferMessage}</p> : null}
        {transferConfirm ? (
          <div className="cluster">
            <button
              className="btn btn-danger"
              type="button"
              disabled={transferBusy || !transferEmail.trim()}
              onClick={() => {
                const homeId = readMeta()?.homeId;
                if (!homeId) {
                  setTransferMessage('Open the home on this phone first.');
                  return;
                }
                setTransferBusy(true);
                void sessionEmail().then((self) => {
                  const problem = transferProblem(transferEmail, self ?? '');
                  if (problem) {
                    setTransferMessage(problem);
                    setTransferBusy(false);
                    return;
                  }
                  return transferHome(homeId, transferEmail.trim(), self ?? '')
                  .then((sentence) => {
                    setTransferMessage(sentence);
                    setTransferConfirm(false);
                    setTransferEmail('');
                    return myOutgoingTransfers(homeId).then(setOutgoing);
                  })
                  .catch((caught: unknown) => setTransferMessage(caught instanceof Error ? caught.message : 'Could not transfer the home.'))
                  .finally(() => setTransferBusy(false));
                });
              }}
            >
              {transferBusy ? 'Sending…' : 'Send transfer request'}
            </button>
            <button className="btn btn-ghost" type="button" onClick={() => setTransferConfirm(false)}>Keep my home</button>
          </div>
        ) : (
          <button
            className="btn btn-soft"
            type="button"
            disabled={!transferEmail.trim()}
            onClick={() => {
              const problem = transferProblem(transferEmail);
              if (problem) {
                setTransferMessage(problem);
                return;
              }
              setTransferMessage('');
              setTransferConfirm(true);
            }}
          >
            Review transfer
          </button>
        )}
      </section> : null}
      {recoveryKey ? <section className="card stack">
        <h2 style={{ margin: 0 }}>Delete my home</h2>
        <p className="muted">Removes the server copy and this phone’s copy. The demo is left alone.</p>
        {error ? <p className="notice">{error}</p> : null}
        {confirm ? (
          <div className="cluster">
            <button
              className="btn btn-danger"
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setError('');
                void deleteHome()
                  .then(() => navigate('/'))
                  .catch((caught: unknown) => {
                    setError(caught instanceof Error ? caught.message : 'Could not delete the backup.');
                    setBusy(false);
                  });
              }}
            >
              {busy ? 'Deleting…' : 'Delete the server copy'}
            </button>
            <button className="btn btn-ghost" type="button" onClick={() => setConfirm(false)}>
              Keep my home
            </button>
          </div>
        ) : (
          <button className="btn btn-danger" type="button" onClick={() => setConfirm(true)}>
            Delete my home
          </button>
        )}
      </section> : null}
    </div>
  );
}

export function SetPasswordPage() {
  const navigate = useNavigate();
  const { openAccountHome } = useHousehold();
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const openHome = async () => {
    const accepted = await acceptInvites();
    const homes = await listAccountHomes();
    const home = pickInvitedProviderHome(homes, accepted);
    if (!home?.sp_id) {
      setMessage('This invite did not open a thread.');
      return;
    }
    await openAccountHome(home);
    navigate(inviteThreadPath(home.sp_id), { replace: true });
  };
  useEffect(() => {
    void sessionEmail().then((email) => setSignedIn(Boolean(email)));
  }, []);
  if (signedIn === null) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack">
          <p className="muted">Checking the invite link.</p>
        </div>
      </div>
    );
  }
  if (!signedIn) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack">
          <h1 className="page-title">Open the invite again</h1>
          <p className="muted">This page sets a password after the invite link signs you in. This link did not finish a session.</p>
          <Link className="btn" to="/">Back</Link>
        </div>
      </div>
    );
  }
  return (
    <div className="onboard">
      <form
        className="onboard-card card stack"
        onSubmit={(event) => {
          event.preventDefault();
          const problem = passwordProblem(password);
          if (problem) {
            setMessage(problem);
            return;
          }
          void updatePassword(password)
            .then(() => openHome())
            .catch((caught: unknown) => {
              const text = caught instanceof Error ? caught.message : 'Could not set the password.';
              if (text === SAME_PASSWORD_COPY) {
                void openHome();
                return;
              }
              setMessage(text);
            });
        }}
      >
        <p className="kicker">Homebook</p>
        <h1 className="page-title">Choose a password</h1>
        <p className="muted">Use at least {MIN_PASSWORD_LENGTH} characters. If you already chose a password, keep it and open the home.</p>
        <PasswordField label="Password" value={password} onChange={setPassword} required {...passwordEntry('setup')} />
        {message ? <p className="notice">{message}</p> : null}
        <div className="cluster">
          <button className="btn" type="submit">Save password</button>
          <button className="btn btn-ghost" type="button" onClick={() => void openHome().catch((caught: unknown) => setMessage(caught instanceof Error ? caught.message : 'Could not open the home.'))}>
            I already have a password
          </button>
        </div>
      </form>
    </div>
  );
}

export function ResetPasswordPage() {
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);
  return (
    <div className="onboard">
      <form
        className="onboard-card card stack"
        onSubmit={(event) => {
          event.preventDefault();
          const problem = passwordProblem(password);
          if (problem) {
            setMessage(problem);
            return;
          }
          void updatePassword(password)
            .then(() => {
              setDone(true);
              setMessage('Password updated. Sign in with the new one.');
            })
            .catch((caught: unknown) => setMessage(caught instanceof Error ? caught.message : 'Could not update the password.'));
        }}
      >
        <p className="kicker">Homebook</p>
        <h1 className="page-title">Choose a new password</h1>
        <p className="muted">Use the link from the reset email. This page sets the password for the account that link signed in.</p>
        <PasswordField label="New password" value={password} onChange={setPassword} required {...passwordEntry('setup')} />
        {message ? <p className="notice">{message}</p> : null}
        {done ? <Link className="btn" to="/">Continue</Link> : <button className="btn" type="submit">Update password</button>}
      </form>
    </div>
  );
}
