import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { formatKey, keyOk, normalizeKey, recoveryLink } from '../lib/household';
import { useHousehold } from '../lib/householdContext';

export function PrivacyNote() {
  return (
    <p className="muted">
      Homebook backs up your address, providers, typed notes, visits, and calendar events so you can open them on another phone.
      There is no account. The recovery link is the password: anyone with it can open your home. Voice clips and photos stay on this
      phone, and iOS can delete them. Typed notes are the copy that syncs. Delete my home removes the server copy.
    </p>
  );
}

export function Onboarding() {
  const { startHome, tryDemo, openKey } = useHousehold();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <div className="onboard">
      <div className="onboard-card stack-lg">
        <header className="stack">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">Your home, on this phone.</h1>
          <p className="lede">
            Start an empty household and add the people, notes, and visits yourself. Nothing is filled in for you.
          </p>
        </header>
        <form
          className="card stack"
          onSubmit={(event) => {
            event.preventDefault();
            try {
              startHome({ name, address });
              navigate('/');
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : 'Add a name or an address.');
            }
          }}
        >
          <label className="field">
            <span className="field-label">Home name</span>
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Riverside" autoComplete="organization" />
          </label>
          <label className="field">
            <span className="field-label">Address</span>
            <input value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Street and apartment" autoComplete="street-address" />
          </label>
          {error ? <p className="notice">{error}</p> : null}
          <button className="btn" type="submit">
            Start my home
          </button>
        </form>
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Try the demo</h2>
          <p className="muted" style={{ margin: 0 }}>
            Alex’s sample apartment, with made-up providers and a map of fake clients. It is labeled as a demo and kept separate from your home.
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
            void openKey(code)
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

  if (demo) {
    return (
      <div className="stack-lg">
        <header className="stack">
          <p className="kicker">Demo</p>
          <h1 className="page-title">This is the sample apartment</h1>
          <p className="lede">Alex’s providers, notes, and the map of fake clients stay on this phone. They are not your home and they are not backed up.</p>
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
          Save this link or code somewhere you can find it. On the other phone, open the link, or paste the code on the first screen.
        </p>
        <p data-testid="sync-status">{syncLabel}</p>
        {syncWarning ? <p className="notice">{syncWarning}</p> : null}
      </header>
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
        {link ? <p className="faint">The link stays in the address bar only while you are opening it. Treat it like a password.</p> : null}
      </section>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>What is saved</h2>
        <PrivacyNote />
        <p className="muted">Voice clips stay in this browser. If you want the words on your other phone, type the note.</p>
      </section>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Delete my home</h2>
        <p className="muted">Removes the backup from the server and the copy on this phone. The demo, if you tried it, is left alone.</p>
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
