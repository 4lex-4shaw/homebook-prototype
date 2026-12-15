import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { formatKey, generateHouseholdKey, keyOk, normalizeKey, recoveryLink } from '../lib/household';
import { homeCreate, homePush } from '../lib/householdRemote';
import { cleanPhone, phoneProblem } from '../lib/providers';
import { acceptInvites, claimHome, listAccountHomes, sessionEmail, signInAccount, signOutAccount, signUpAccount, type AccountHome } from '../lib/account';
import { supabase } from '../lib/supabaseClient';
import { useHousehold } from '../lib/householdContext';
import { US_STATES, emptyPostalAddress, formatPostalAddress, postalAddressError, type PostalAddress } from '../lib/address';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { InstallApp } from '../components/InstallApp';
import { feedbackMuted, setFeedbackMuted } from '../lib/tap';

function HomeSwitcher() {
  const { openKey } = useHousehold();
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
        <button key={home.id} type="button" className="btn btn-ghost" onClick={() => void openKey(home.recovery_key).then(() => navigate('/'))}>
          {home.name}
        </button>
      ))}
    </section>
  );
}

export function PrivacyNote() {
  return (
    <p className="muted">
      Sign in to keep a home on your account. A recovery code claims a home that already exists. Voice and photos stay on this phone.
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
  const { startHome, tryDemo, openKey } = useHousehold();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [postal, setPostal] = useState<PostalAddress>(emptyPostalAddress);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [session, setSession] = useState<string | null>(null);
  const [homes, setHomes] = useState<AccountHome[]>([]);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let stop = false;
    const load = async () => {
      const who = await sessionEmail();
      if (stop) return;
      setSession(who);
      if (!who) return;
      void acceptInvites();
      try {
        setHomes(await listAccountHomes());
      } catch (caught) {
        if (!stop) setNotice(caught instanceof Error ? caught.message : 'Homes could not be listed.');
      }
    };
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
          <h1 className="page-title">{session ? 'Your homes' : 'Sign in to Homebook'}</h1>
          <p className="lede">
            {session ? `Signed in as ${session}. A home stays with this account.` : 'Customers and providers sign in. The sample apartment does not.'}
          </p>
        </header>
        <InstallApp />
        {!session ? (
          <form
            className="card stack"
            onSubmit={(event) => {
              event.preventDefault();
              setBusy(true);
              setError('');
              void signInAccount(email, password)
                .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not sign in.'))
                .finally(() => setBusy(false));
            }}
          >
            <label className="field">
              <span className="field-label">Email</span>
              <input type="email" value={email} autoComplete="username" onChange={(event) => setEmail(event.target.value)} required />
            </label>
            <label className="field">
              <span className="field-label">Password</span>
              <input type="password" value={password} autoComplete="current-password" onChange={(event) => setPassword(event.target.value)} required />
            </label>
            {error ? <p className="notice">{error}</p> : null}
            {notice ? <p className="notice">{notice}</p> : null}
            <div className="cluster">
              <button className="btn" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
              <button
                className="btn btn-ghost"
                type="button"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  setError('');
                  void signUpAccount(email, password)
                    .then((message) => setNotice(message))
                    .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not create the account.'))
                    .finally(() => setBusy(false));
                }}
              >
                Create account
              </button>
            </div>
          </form>
        ) : null}
        {session ? (
          <section className="card stack">
            <h2 style={{ margin: 0 }}>Open a home</h2>
            {homes.length === 0 ? <p className="muted">No homes on this account yet.</p> : null}
            {homes.map((home) => (
              <button
                key={home.id}
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  void openKey(home.recovery_key).then(() => navigate('/'));
                }}
              >
                {home.name}
              </button>
            ))}
            <button className="btn btn-soft" type="button" onClick={() => void signOutAccount()}>Sign out</button>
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
            const key = generateHouseholdKey();
            const label = name.trim() || address;
            const now = new Date().toISOString();
            void homeCreate(key, label, address)
              .then(() => (phoneClean
                ? homePush(key, [], { name: label, address, phone: phoneClean, updated_at: now })
                : undefined))
              .then(() => claimHome(key))
              .then(() => openKey(key, phoneClean))
              .then(() => navigate('/'))
              .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not start the home.'))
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
            setError('');
            if (!session) {
              setError('Sign in, then claim the recovery code.');
              setBusy(false);
              return;
            }
            void claimHome(normalizeKey(code))
              .then(() => openKey(code))
              .then(() => navigate('/'))
              .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'That code didn’t open a home.'))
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
  const { demo, recoveryKey, syncLabel, syncWarning, deleteHome, leaveDemo, name } = useHousehold();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(() => feedbackMuted());

  if (demo) {
    return (
      <div className="stack-lg">
        <header className="stack">
          <p className="kicker">Demo</p>
          <h1 className="page-title">This is the sample apartment</h1>
          <p className="lede">Sample people and notes. They stay on this phone and are not backed up.</p>
        </header>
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

  const link = recoveryKey ? recoveryLink(recoveryKey) : '';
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
          Save the link. Open it on the other phone, or paste the code.
        </p>
        <p data-testid="sync-status">{syncLabel}</p>
        {syncWarning ? <p className="notice">{syncWarning}</p> : null}
      </header>
      <section className="card stack" id="your-phone">
        <h2 style={{ margin: 0 }}>Your phone</h2>
        <CustomerPhoneForm />
      </section>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Recovery code</h2>
        <p className="recovery-code" data-testid="recovery-code">
          {recoveryKey ? formatKey(recoveryKey) : 'The code appears once this phone has a home.'}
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
      <HomeSwitcher />
      <section className="card stack">
        <h2 style={{ margin: 0 }}>What is saved</h2>
        <PrivacyNote />
        <p className="muted">Voice stays here. Type a note to keep the words.</p>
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
      <section className="card stack">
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
      </section>
    </div>
  );
}
