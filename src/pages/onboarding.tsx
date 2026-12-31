import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { keyOk, normalizeKey } from '../lib/household';
import { profileForPush } from '../lib/customerPhone';
import { isHomeAdminMeta } from '../lib/coOwner';
import { homePush, memberPush } from '../lib/householdRemote';
import { MIN_PASSWORD_LENGTH, SAME_PASSWORD_COPY, acceptInvites, listAccountHomes, passwordProblem, pickInvitedProviderHome, sessionEmail, sessionSignedIn, updatePassword, type AccountHome } from '../lib/account';
import { LogOutButton } from '../components/LogOutButton';
import { APP_PASSWORD_HANDOFF_COPY, shouldOfferAppHandoff } from '../lib/restoreAccount';
import { takeAuthNotice } from '../lib/supabaseClient';
import { useHousehold } from '../lib/householdContext';
import { readMeta, writeMeta } from '../lib/householdCache';
import { inviteThreadPath } from '../lib/inbox';
import { cancelHomeTransfer, myOutgoingTransfers, transferHome, transferProblem, type TransferOffer } from '../lib/joinHome';
import { backupSyncLines, LOST_ACCESS_COPY, showPhoneCard } from '../lib/syncFailure';
import { InviteJoinedSuccess } from '../components/InviteJoinedSuccess';
import { HOME_SCREEN_JOINED_LEDE } from '../lib/restoreHoldCopy';
import { SafariHomeScreenHandoff } from '../components/SafariHomeScreenHandoff';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { OwnPhoneVerify } from '../components/OwnPhoneVerify';
import { PasswordField, passwordEntry } from '../components/PasswordField';
import { PostalAddressFields, revealAddressNotice } from '../components/PostalAddressFields';
import { formatPostalAddress, parsePostalAddress, requiredPostalAddressError } from '../lib/address';
import { feedbackMuted, setFeedbackMuted } from '../lib/tap';

function HomeSwitcher() {
  const { openAccountHome } = useHousehold();
  const navigate = useNavigate();
  const [homes, setHomes] = useState<AccountHome[]>([]);
  useEffect(() => {
    let stop = false;
    void sessionSignedIn().then(async (signedIn) => {
      if (!signedIn || stop) return;
      try {
        const rows = await listAccountHomes({ fresh: true });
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
        <button key={`${home.id}:${home.role}`} type="button" className="btn btn-ghost" onClick={() => void openAccountHome(home).then(() => navigate(home.role === 'provider' ? '/sp' : '/'))}>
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
    void sessionSignedIn().then((value) => setSignedIn(value));
  }, []);
  return (
    <p className="muted">
      {signedIn
        ? 'This home is on your account.'
        : 'Sign in to keep a home on your account.'}
    </p>
  );
}

export function CustomerPhoneForm() {
  const { phone, savePhone } = useHousehold();
  const [value, setValue] = useState(phone);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [alsoHomeContact, setAlsoHomeContact] = useState(false);
  const homeHasPhone = Boolean(phone);

  useEffect(() => {
    setValue(phone);
  }, [phone]);

  const maybeCopyToHome = (next: string) => {
    if (!alsoHomeContact || homeHasPhone) return;
    const problem = savePhone(next);
    if (problem) setError(problem);
  };

  return (
    <div className="stack">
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
          <span className="field-label">Home contact phone</span>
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
        {saved ? <p className="muted">Home contact phone saved.</p> : null}
        <FormActions label="Save phone" />
      </form>
      <OwnPhoneVerify
        defaultPhone=""
        testId="customer-own-phone"
        onContactSaved={maybeCopyToHome}
        onVerified={maybeCopyToHome}
      />
      {!homeHasPhone ? (
        <label className="field" data-testid="also-home-contact">
          <span>
            <input
              type="checkbox"
              checked={alsoHomeContact}
              onChange={(event) => setAlsoHomeContact(event.target.checked)}
            />
            {' '}Also use as this home&apos;s contact number
          </span>
        </label>
      ) : null}
    </div>
  );
}

export { Onboarding } from './welcome';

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
  const [homeAddress, setHomeAddress] = useState(() => parsePostalAddress(address));
  const [homeMessage, setHomeMessage] = useState('');
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(() => feedbackMuted());
  const meta = readMeta();
  const homeId = meta?.homeId ?? '';
  const isCoOwner = Boolean(homeId && (meta?.role === 'co_owner' || meta?.coOwner));
  const canAdmin = Boolean(recoveryKey || isCoOwner);

  useEffect(() => {
    setHomeName(name);
    setHomeAddress(parsePostalAddress(address));
  }, [name, address]);

  useEffect(() => {
    if (!canAdmin || !homeId) return;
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
  }, [canAdmin, homeId, transferMessage]);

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

  const lines = backupSyncLines({ syncLabel, syncPhase, syncWarning });

  return (
    <div className="stack-lg">
      <header className="stack">
        <p className="kicker">Back up</p>
        <h1 className="page-title">Open this home on another phone</h1>
        <p className="lede">
          {recoveryKey
            ? 'This home is saved to your account. Sign in on another phone to open it.'
            : 'This home is shared with you.'}
        </p>
        {lines.status ? <p data-testid="sync-status">{lines.status}</p> : null}
        {lines.notice ? <p className="notice" data-testid={lines.status ? undefined : 'sync-status'}>{lines.notice}</p> : null}
      </header>
      {canAdmin ? (
        <form
          className="card stack"
          onSubmit={(event) => {
            event.preventDefault();
            const currentMeta = readMeta();
            if (!currentMeta || !isHomeAdminMeta(currentMeta)) {
              setHomeMessage('Open the home on this phone first.');
              return;
            }
            const nextName = homeName.trim();
            const problem = requiredPostalAddressError(homeAddress);
            if (problem) {
              setHomeMessage(problem);
              revealAddressNotice();
              return;
            }
            const nextAddress = formatPostalAddress(homeAddress);
            const label = nextName || nextAddress;
            const now = new Date().toISOString();
            const nextProfile = profileForPush({ name: label, address: nextAddress, phone, updated_at: now });
            setBusy(true);
            const save = currentMeta.key
              ? homePush(currentMeta.key, [], nextProfile)
              : currentMeta.homeId
                ? memberPush(currentMeta.homeId, [], nextProfile)
                : Promise.reject(new Error('Open the home on this phone first.'));
            void save
              .then(() => {
                writeMeta({ ...currentMeta, name: label, address: nextAddress, profileUpdatedAt: now });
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
          <PostalAddressFields value={homeAddress} onChange={setHomeAddress} />
          {homeMessage ? <p className="notice" data-testid="address-error">{homeMessage}</p> : null}
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save home'}</button>
        </form>
      ) : null}
      {canAdmin && showPhoneCard({ ask: true, syncPhase, syncWarning }) ? (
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
          <LogOutButton />
        </div>
      </section>
      {!recoveryKey ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Shared with you</h2>
          <p className="muted">
            {meta?.role === 'provider'
              ? 'The recovery code stays with the customer. You see the notes for your trade, your visits, and your messages.'
              : isCoOwner
                ? 'You are an owner on this home and have full access to manage it.'
                : 'The recovery code stays with the owner. You can use this home. You cannot delete it or transfer it.'}
          </p>
        </section>
      ) : null}
      <HomeSwitcher />
      <section className="card stack">
        <h2 style={{ margin: 0 }}>What is saved</h2>
        <PrivacyNote />
        <p className="muted">Notes, photos, and visits stay with this home.</p>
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
      {canAdmin ? <section className="card stack">
        <h2 style={{ margin: 0 }}>Transfer this home</h2>
        <p className="muted">Any owner can start this transfer. They accept from Your homes before anything moves. You can cancel until then. Messages and provider threads stay. A person who is already a provider on this home cannot become an owner here.</p>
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
      {canAdmin ? <section className="card stack">
        <h2 style={{ margin: 0 }}>Delete my home</h2>
        <p className="muted">Any owner can delete this home. This removes the server copy and this phone’s copy. The demo is left alone.</p>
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
  const [joinedNext, setJoinedNext] = useState('');
  const openHome = async () => {
    const accepted = await acceptInvites();
    const homes = await listAccountHomes();
    const home = pickInvitedProviderHome(homes, accepted);
    if (!home?.sp_id) {
      setMessage('This invite did not open a thread.');
      return;
    }
    await openAccountHome(home);
    setJoinedNext(inviteThreadPath(home.sp_id));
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
  if (joinedNext) {
    return (
      <InviteJoinedSuccess
        title="You joined this home"
        lede={HOME_SCREEN_JOINED_LEDE}
        onContinue={() => navigate(joinedNext, { replace: true })}
      />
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
        <SafariHomeScreenHandoff phase="pre-accept" />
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
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [handoff] = useState(() => takeAuthNotice());
  const phoneBrowser = shouldOfferAppHandoff();
  useEffect(() => {
    void sessionEmail().then((email) => setSignedIn(Boolean(email)));
  }, []);
  if (signedIn === false) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">Reset link did not finish</h1>
          <p className="muted">Open the Homebook app and paste the restore ticket from the browser page. Check Spam or Junk if the message is not in your inbox.</p>
          <Link className="btn" to="/restore-handoff">Paste restore ticket</Link>
          <Link className="btn btn-ghost" to="/">Back to sign in</Link>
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
            .then(() => {
              setDone(true);
              setMessage(phoneBrowser ? APP_PASSWORD_HANDOFF_COPY : 'Password updated. Sign in with the new one.');
            })
            .catch((caught: unknown) => setMessage(caught instanceof Error ? caught.message : 'Could not update the password.'));
        }}
      >
        <p className="kicker">Homebook</p>
        <h1 className="page-title">Choose a new password</h1>
        <p className="muted">This page sets the password for the restored account. If you opened the email on a phone, finish here, then open the Homebook app and sign in with the new password.</p>
        {handoff ? <p className="notice" data-testid="app-session-handoff">{handoff}</p> : null}
        {phoneBrowser && !handoff && !done ? <p className="notice" data-testid="app-session-handoff">This browser is signed in. After you save the new password, open the Homebook app and sign in there with it.</p> : null}
        <PasswordField label="New password" value={password} onChange={setPassword} required {...passwordEntry('setup')} />
        {message ? <p className="notice">{message}</p> : null}
        {done ? <Link className="btn" to="/">Continue</Link> : <button className="btn" type="submit">Update password</button>}
      </form>
    </div>
  );
}
