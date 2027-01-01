import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AddToHomeScreenGuide } from '../components/AddToHomeScreenGuide';
import { SafariHomeScreenHandoff } from '../components/SafariHomeScreenHandoff';
import { InviteHomeScreenPrompt } from '../components/InviteHomeScreenPrompt';
import { PageHeader } from '../components/ui';
import { ConfirmedEmailGate } from '../components/ConfirmedEmailGate';
import { sessionSignedIn } from '../lib/account';
import { supabase } from '../lib/supabaseClient';
import { STORAGE_KEY } from '../data/load';
import { homeStateStorageKey, readMode } from '../lib/householdCache';
import { myProviderAccount } from '../lib/providerIdentityRemote';
import { shareProfileWithoutRate } from '../lib/providerInviteSession';
import { captureProviderInviteSession, peekProviderInviteSession } from '../lib/providerInviteSessionRemote';
import {
  clearPendingProviderInvite,
  rememberPendingProviderInvite,
} from '../lib/pendingProviderInvite';
import { TRADES, type TradeId } from '../lib/types';
import type { Provider, State } from '../lib/types';
import type { ProviderAccountProfile } from '../lib/providerIdentity';
import { persistAccountContacts, sessionAccountEmail, signupContactsProblem, signupContactsReady } from '../lib/signupContacts';
import { AccountSignIn } from '../components/AccountSignIn';
import { OwnPhoneVerify } from '../components/OwnPhoneVerify';
import { PasskeySetupStep } from '../components/PasskeySetupStep';
import { sessionAccountPhone } from '../lib/signupPhone';
import { clearStaleDeletedUserSession } from '../lib/staleSession';
import { providerInviteAlreadyCaptured, rememberCapturedProviderInvite } from '../lib/pendingProviderInvite';

function localProviderProfile(): ProviderAccountProfile | null {
  try {
    const key = readMode() === 'home' ? homeStateStorageKey() : STORAGE_KEY;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const state = JSON.parse(raw) as State;
    if (state.persona !== 'provider') return null;
    const provider = state.providers.find((row: Provider) => row.id === state.activeSpId);
    if (!provider) return null;
    return shareProfileWithoutRate({
      name: provider.name,
      kind: provider.kind,
      kinds: provider.kinds,
      trade: provider.trade,
      bio: provider.bio,
      phone: provider.phone,
      email: provider.email,
      durationMin: provider.durationMin,
      slotTemplates: provider.slotTemplates,
      language: provider.language,
      venmo: provider.venmo,
      zelle: provider.zelle,
    });
  } catch {
    return null;
  }
}

export function ProviderInviteCapturePage() {
  return (
    <ConfirmedEmailGate>
      <ProviderInviteCaptureScreen />
    </ConfirmedEmailGate>
  );
}

function ProviderInviteCaptureScreen() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState('Checking this invite QR…');
  const [error, setError] = useState('');
  const [homeName, setHomeName] = useState('this home');
  const [signedIn, setSignedIn] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState<ProviderAccountProfile>({});
  const [expired, setExpired] = useState(false);
  const [passkeySetupDone, setPasskeySetupDone] = useState(false);

  useEffect(() => {
    if (token) rememberPendingProviderInvite(token);
  }, [token]);

  useEffect(() => {
    let stop = false;
    void (async () => {
      try {
        await clearStaleDeletedUserSession();
        if (stop) return;
        if (providerInviteAlreadyCaptured(token)) {
          setDone(true);
          setStatus('Profile shared. The homeowner will set the hourly rate for this home.');
          return;
        }
        const session = await peekProviderInviteSession(token);
        if (stop) return;
        setHomeName(session.homeName || 'this home');
        if (session.status === 'expired' || Date.parse(session.expiresAt) <= Date.now()) {
          setExpired(true);
          setStatus('This invite QR has expired.');
          return;
        }
        if (session.status !== 'open') {
          setError('This invite QR was already used.');
          setStatus('');
          return;
        }
        setStatus('Share your Provider profile with the homeowner. Hourly rate stays with each home.');
        const signed = await sessionSignedIn().catch(() => false);
        const local = localProviderProfile();
        if (!stop) setSignedIn(signed || readMode() === 'demo' || Boolean(local));
        if (!stop && readMode() === 'demo') setPasskeySetupDone(true);
        const sessionPhone = await sessionAccountPhone().catch(() => '');
        const sessionMail = await sessionAccountEmail().catch(() => '');
        if (readMode() === 'home' && signed) {
          const account = await myProviderAccount().catch(() => null);
          if (!stop && account) {
            setProfile(shareProfileWithoutRate({
              ...account.profile,
              phone: account.profile.phone || account.phone || sessionPhone,
              email: account.profile.email || account.email || sessionMail,
            }));
          } else if (!stop && local) {
            setProfile({ ...local, phone: local.phone || sessionPhone, email: local.email || sessionMail });
          } else if (!stop) {
            setProfile({ phone: sessionPhone, email: sessionMail });
          }
        } else if (!stop && local) {
          setProfile({ ...local, phone: local.phone || sessionPhone, email: local.email || sessionMail });
        } else if (!stop) {
          setProfile({ phone: sessionPhone, email: sessionMail });
        }
      } catch (caught) {
        if (!stop) setError(caught instanceof Error ? caught.message : 'This invite QR could not be opened.');
      }
    })();
    return () => {
      stop = true;
    };
  }, [token]);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange(() => {
      void sessionSignedIn().then(setSignedIn);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const share = async () => {
    const contactIssue = signupContactsProblem({ email: profile.email ?? '', phone: profile.phone ?? '' });
    if (contactIssue) {
      setError(contactIssue);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await persistAccountContacts({ email: profile.email ?? '', phone: profile.phone ?? '' }).catch(() => undefined);
      await captureProviderInviteSession(token, profile);
      rememberCapturedProviderInvite(token);
      clearPendingProviderInvite();
      setDone(true);
      setStatus('Profile shared. The homeowner will set the hourly rate for this home.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The profile could not be shared.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-lg" data-testid="provider-invite-capture">
      <PageHeader
        kicker="Provider invite"
        title={done ? 'Profile shared' : `Join ${homeName}`}
        lede={status}
        back={{ to: '/', label: 'Home' }}
      />
      {!done ? <SafariHomeScreenHandoff phase="pre-accept" /> : null}
      {expired ? <p className="notice notice-bad">Ask the homeowner to generate a new QR code.</p> : null}
      {error ? <p className="notice notice-bad">{error}</p> : null}
      {!signedIn && !done && !expired ? (
        <div className="stack">
          <p className="muted">Sign in to share your Provider profile. This QR stays valid for 15 minutes.</p>
          <AccountSignIn
            heading
            onCreateAccount={(phone) => {
              const query = phone ? `/?signup=1&phone=${encodeURIComponent(phone)}` : '/?signup=1';
              navigate(query);
            }}
          />
        </div>
      ) : null}
      {signedIn && !done && !expired && !error && !passkeySetupDone ? (
        <PasskeySetupStep onDone={() => setPasskeySetupDone(true)} />
      ) : null}
      {signedIn && !done && !expired && !error && passkeySetupDone ? (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void share();
          }}
        >
          <label className="field">
            <span className="field-label">Name</span>
            <input value={profile.name ?? ''} onChange={(event) => setProfile((current) => ({ ...current, name: event.target.value }))} />
          </label>
          <label className="field">
            <span className="field-label">Phone number (required)</span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              data-testid="signup-phone"
              value={profile.phone ?? ''}
              onChange={(event) => setProfile((current) => ({ ...current, phone: event.target.value }))}
            />
          </label>
          <OwnPhoneVerify
            defaultPhone={profile.phone ?? ''}
            testId="qr-own-phone"
            onContactSaved={(phone) => setProfile((current) => ({ ...current, phone }))}
            onVerified={(phone) => setProfile((current) => ({ ...current, phone }))}
          />
          <label className="field">
            <span className="field-label">Email Address (required)</span>
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              data-testid="signup-email"
              value={profile.email ?? ''}
              onChange={(event) => setProfile((current) => ({ ...current, email: event.target.value }))}
            />
          </label>
          <fieldset className="field">
            <legend className="field-label">Provider types</legend>
            <div className="cluster">
              {TRADES.map((trade) => {
                const selected = (profile.kinds ?? (profile.trade ? [profile.trade] : [])).includes(trade.id);
                return (
                  <button
                    key={trade.id}
                    type="button"
                    className={`hb-pill${selected ? ' hb-pill-dark' : ''}`}
                    aria-pressed={selected}
                    onClick={() => {
                      const current = (profile.kinds ?? (profile.trade ? [profile.trade] : [])) as string[];
                      const next = selected ? current.filter((row) => row !== trade.id) : [...current, trade.id];
                      setProfile((row) => ({ ...row, kinds: next, trade: next[0] as TradeId | undefined, kind: next[0] }));
                    }}
                  >
                    {trade.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <p className="muted">Hourly rate is set by the homeowner for this home and is never shared from another home.</p>
          {error ? null : signupContactsProblem({ email: profile.email ?? '', phone: profile.phone ?? '' }) ? (
            <p className="notice">{signupContactsProblem({ email: profile.email ?? '', phone: profile.phone ?? '' })}</p>
          ) : null}
          <button className="btn" type="submit" disabled={busy || !signupContactsReady({ email: profile.email ?? '', phone: profile.phone ?? '' })}>{busy ? 'Sharing…' : 'Share profile'}</button>
        </form>
      ) : null}
      {done ? (
        <div className="stack" data-testid="provider-invite-joined">
          <AddToHomeScreenGuide />
          <InviteHomeScreenPrompt demo={readMode() === 'demo'} />
          <Link className="btn" to="/" data-testid="invite-joined-continue">Continue to Homebook</Link>
        </div>
      ) : null}
    </div>
  );
}
