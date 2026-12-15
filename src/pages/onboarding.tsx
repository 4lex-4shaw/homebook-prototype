import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { formatKey, keyOk, normalizeKey, recoveryLink } from '../lib/household';
import { useHousehold } from '../lib/householdContext';
import { US_STATES, emptyPostalAddress, formatPostalAddress, postalAddressError, type PostalAddress } from '../lib/address';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { InstallApp } from '../components/InstallApp';
import { feedbackMuted, setFeedbackMuted } from '../lib/tap';

export function PrivacyNote() {
  return (
    <p className="muted">
      There is no account. The recovery link is the password. Typed notes sync. Voice and photos stay on this phone.
    </p>
  );
}

export function Onboarding() {
  const { startHome, tryDemo, openKey } = useHousehold();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [postal, setPostal] = useState<PostalAddress>(emptyPostalAddress);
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
            Your people, notes, and visits. Nothing is filled in.
          </p>
        </header>
        <InstallApp />
        <form
          className="card stack"
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            const problem = postalAddressError(postal);
            if (problem) {
              setError(problem);
              return;
            }
            const address = formatPostalAddress(postal);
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
