import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { InviteHomeScreenFirst, InviteHomeScreenPrompt, OwnHomeScreenLink } from '../components/InviteHomeScreenPrompt';
import { packetCopy } from '../lib/languages';
import { findMagicInvite, inviteIsOpen, inviteUrl, saveMagicInvite, type MagicInvite } from '../lib/magicInvite';
import { acceptLiveHelperInvite, lookupMagicInvite } from '../lib/inviteRemote';
import { listAccountHomes, requestEmailOtp, sessionEmail, verifyEmailOtp } from '../lib/account';
import { inviteThreadPath } from '../lib/inbox';
import {
  contactIsPhone,
  inviteAuthError,
  MAGIC_LINK_COPY,
  OTP_ALTERNATE_LABEL,
  SMS_INVITE_LEDE,
  smsInviteAction,
} from '../lib/inviteSignIn';
import { useHousehold } from '../lib/householdContext';
import { MY_HOME_PATH, OPEN_MY_HOME_LABEL } from '../lib/myHome';
import { completeOneTapCoOwnerJoin, INVITE_SPENT_COPY, inviteIsSpent } from '../lib/oneTapInvite';
import { claimedInviteHome, forgetClaimedInvite, inviteJustJoined, joinInviteOnce, markInviteJoined, rememberClaimedInvite } from '../lib/inviteJoin';
import { readMeta } from '../lib/householdCache';
import { inviteStartsOnHomeScreen, keepInviteAddressOnIcon, shouldOfferInviteHomeScreenPrompt } from '../lib/inviteHomeScreen';
import { isStandaloneApp } from '../lib/install';
import { inviteContactLabel } from '../lib/inviteSms';
import { clearPendingInvite, inviteAuthRedirect, pendingInvitePath, readPendingInvite, rememberPendingInvite } from '../lib/pendingInvite';

const ICON_SIGN_IN_COPY = 'Sign-in email sent. The link opens your browser and shows a ticket. Copy it, come back to this icon, and tap Paste sign-in ticket.';

function openHomePath(): string {
  return readMeta()?.role === 'provider' ? '/sp' : '/';
}

function isCoOwnerInvite(invite: MagicInvite | null): boolean {
  return invite?.role === 'co_owner';
}

export function HelperInvitePage() {
  const { token: routeToken = '' } = useParams();
  const token = routeToken || readPendingInvite();
  return <InvitePage key={token} token={token} routeToken={routeToken} />;
}

function InvitePage({ token, routeToken }: { token: string; routeToken: string }) {
  const local = token ? findMagicInvite(token) : null;
  const [invite, setInvite] = useState<MagicInvite | null>(token.startsWith('demo-') || inviteJustJoined(token) ? local : null);
  const [loading, setLoading] = useState(Boolean(token) && !token.startsWith('demo-') && !inviteJustJoined(token));
  const [lookupFailed, setLookupFailed] = useState(false);
  const [lookupTry, setLookupTry] = useState(0);
  const copy = packetCopy(invite?.language ?? 'en');
  const { tryDemo, openAccountHome, demo: inDemo, mode } = useHousehold();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [linkSent, setLinkSent] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [opened, setOpened] = useState(false);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [acceptError, setAcceptError] = useState('');
  const [busy, setBusy] = useState(false);
  const [usedInvite, setUsedInvite] = useState(false);
  const [otherHomes, setOtherHomes] = useState<number | null>(null);
  const [joinedHome] = useState(() => inviteJustJoined(token));
  const [useBrowser, setUseBrowser] = useState(false);
  const autoAcceptStarted = useRef('');
  const checkingSession = inviteStartsOnHomeScreen() && signedIn === null && Boolean(invite) && !isCoOwnerInvite(invite) && !token.startsWith('demo-');
  const homeScreenFirst = inviteStartsOnHomeScreen() && !joinedHome && !useBrowser && Boolean(invite) && !token.startsWith('demo-')
    && (isCoOwnerInvite(invite) ? !invite?.acceptedAt : signedIn === false);

  useEffect(() => {
    if (!routeToken) {
      const pending = readPendingInvite();
      if (pending) navigate(pendingInvitePath(pending), { replace: true });
    }
  }, [navigate, routeToken]);

  useEffect(() => {
    if (token && !joinedHome) rememberPendingInvite(token);
  }, [joinedHome, token]);

  useEffect(() => {
    if (token) keepInviteAddressOnIcon();
  }, [token]);

  useEffect(() => {
    if (homeScreenFirst) clearPendingInvite();
  }, [homeScreenFirst]);

  useEffect(() => {
    if (joinedHome && !shouldOfferInviteHomeScreenPrompt()) navigate(openHomePath(), { replace: true });
  }, [joinedHome, navigate]);

  useEffect(() => {
    if (joinedHome) return;
    if (!token) {
      setLoading(false);
      return;
    }
    if (token.startsWith('demo-')) {
      setInvite(findMagicInvite(token));
      setLoading(false);
      return;
    }
    let stop = false;
    setLoading(true);
    setLookupFailed(false);
    void openClaimedHome()
      .then(async (opened) => {
        if (stop || opened) return;
        const remote = await lookupMagicInvite(token);
        if (stop) return;
        if (!remote || !inviteIsOpen(remote)) clearPendingInvite();
        setInvite(remote);
      })
      .catch(() => {
        if (stop) return;
        const saved = findMagicInvite(token);
        setInvite(saved);
        setLookupFailed(!saved);
      })
      .finally(() => {
        if (!stop) setLoading(false);
      });
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, lookupTry]);

  /** A Home Screen icon keeps this invite as its address, so every later launch lands here. */
  const openClaimedHome = async (): Promise<boolean> => {
    const homeId = claimedInviteHome(token);
    if (!homeId) return false;
    if (!(await sessionEmail())) return false;
    if (mode !== 'home') {
      const home = (await listAccountHomes()).find((row) => row.id === homeId);
      if (!home) {
        // The owner removed this person. Opening the icon again must not accept the invite a second time.
        setUsedInvite(true);
        return false;
      }
      await openAccountHome(home);
    }
    clearPendingInvite();
    navigate(openHomePath(), { replace: true });
    return true;
  };

  const enterAcceptedHome = async (homeId: string) => {
    const home = (await listAccountHomes()).find((row) => row.id === homeId);
    if (!home) throw new Error(INVITE_SPENT_COPY);
    clearPendingInvite();
    rememberClaimedInvite(token, homeId);
    markInviteJoined(token);
    await openAccountHome(home).catch((caught: unknown) => {
      forgetClaimedInvite(token);
      markInviteJoined('');
      throw caught;
    });
  };

  const acceptCoOwner = async (current: MagicInvite) => {
    setBusy(true);
    setAcceptError('');
    setUsedInvite(false);
    try {
      await joinInviteOnce(current.token, async () => {
        const homeId = await completeOneTapCoOwnerJoin(current.token);
        saveMagicInvite({ ...current, acceptedAt: new Date().toISOString() });
        await enterAcceptedHome(homeId);
      });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'The co-owner invite could not be accepted.';
      const spent = inviteIsSpent(message);
      if (spent) clearPendingInvite();
      setAcceptError(message);
      setUsedInvite(spent);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (joinedHome || !invite || !isCoOwnerInvite(invite) || invite.token.startsWith('demo-') || loading || homeScreenFirst) return;
    if (usedInvite) {
      clearPendingInvite();
      setAcceptError(INVITE_SPENT_COPY);
      return;
    }
    if (autoAcceptStarted.current === invite.token) return;
    autoAcceptStarted.current = invite.token;
    void acceptCoOwner(invite);
    // Join as soon as the live co-owner invite is known. The token is the capability.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invite?.token, loading, homeScreenFirst]);

  useEffect(() => {
    if (joinedHome || !invite || invite.token.startsWith('demo-') || isCoOwnerInvite(invite) || loading) return;
    let stop = false;
    void sessionEmail().then((email) => {
      if (stop) return;
      setSignedIn(Boolean(email));
      if (email) {
        void listAccountHomes().then((homes) => {
          if (!stop) setOtherHomes(homes.filter((home) => home.id !== invite.homeId).length);
        }).catch(() => {
          if (!stop) setOtherHomes(null);
        });
        openPacket();
      }
    });
    return () => {
      stop = true;
    };
    // After the email link signs the helper in, open the packet instead of asking them to check email again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invite?.token, loading]);

  if (loading || checkingSession) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="invite-loading">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">Opening invite</h1>
          <p className="lede">Checking this link with the home.</p>
        </div>
      </div>
    );
  }

  if (lookupFailed) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="invite-lookup-failed">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">This invite could not be checked</h1>
          <p className="lede">The invite may still be good. Check the connection, then try again.</p>
          <button type="button" className="btn" onClick={() => setLookupTry((value) => value + 1)}>Try again</button>
        </div>
      </div>
    );
  }

  if (!invite || !inviteIsOpen(invite)) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="invite-expired">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">This invite has ended</h1>
          <p className="lede">Ask the home for a new link. Nothing from the house is shown here.</p>
          <Link className="btn" to="/">Back</Link>
        </div>
      </div>
    );
  }

  if (homeScreenFirst) {
    return (
      <InviteHomeScreenFirst
        homeName={invite.homeName}
        helperName={invite.helperName}
        coOwner={isCoOwnerInvite(invite)}
        url={inviteUrl(invite.token)}
        onUseBrowser={() => {
          if (mode === 'home' && readMeta()?.homeId === invite.homeId) {
            navigate(openHomePath(), { replace: true });
            return;
          }
          rememberPendingInvite(invite.token);
          setUseBrowser(true);
        }}
      />
    );
  }

  const qr = invite.contact.startsWith('qr-');
  const phone = contactIsPhone(invite.contact);
  const demo = invite.token.startsWith('demo-') || inDemo;
  const coOwner = isCoOwnerInvite(invite);
  const signInEmail = phone || qr ? email : invite.contact;
  const redirectTo = inviteAuthRedirect(invite.token);

  const enterHelperHome = async (destination: 'home' | 'chat') => {
    if (!invite) return;
    if (invite.token.startsWith('demo-')) {
      tryDemo();
      navigate(destination === 'chat' ? '/messages' : MY_HOME_PATH);
      return;
    }
    setBusy(true);
    setAcceptError('');
    try {
      const signedIn = await sessionEmail();
      if (!signedIn) {
        setOpened(false);
        setError('Verify your email above so Homebook can open this home for you.');
        return;
      }
      const accepted = await acceptLiveHelperInvite(invite.token);
      const homes = await listAccountHomes();
      const home = homes.find((row) => row.id === (accepted.homeId || invite.homeId))
        ?? homes.find((row) => row.role === 'provider');
      if (!home) {
        setAcceptError('This home is not on your account yet. Verify with the email on your invite and try again.');
        return;
      }
      await openAccountHome(home);
      clearPendingInvite();
      rememberClaimedInvite(invite.token, home.id);
      if (destination === 'chat' && home.sp_id) {
        navigate(inviteThreadPath(home.sp_id), { replace: true });
      } else {
        navigate(destination === 'chat' ? '/messages' : MY_HOME_PATH, { replace: true });
      }
    } catch (caught) {
      setAcceptError(caught instanceof Error ? caught.message : 'Could not open this home yet.');
    } finally {
      setBusy(false);
    }
  };

  const openPacket = () => {
    void (async () => {
      if (!demo) {
        const signedIn = await sessionEmail();
        if (!signedIn) {
          setError('Check your email and tap the sign-in link, then open the packet.');
          return;
        }
        try {
          await acceptLiveHelperInvite(invite.token);
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : 'This invite could not be opened.');
          return;
        }
      }
      saveMagicInvite({ ...invite, acceptedAt: new Date().toISOString() });
      clearPendingInvite();
      setOpened(true);
    })();
  };

  const sendEmailLink = () => {
    const action = smsInviteAction({ intent: 'email', email: signInEmail, code });
    if (action.kind === 'invalid') {
      setError(action.message);
      return;
    }
    if (action.kind !== 'email-link') return;
    if (demo) {
      setLinkSent(true);
      setError('');
      return;
    }
    rememberPendingInvite(invite.token);
    setBusy(true);
    setError('');
    void requestEmailOtp(action.email, redirectTo)
      .then(() => {
        setLinkSent(true);
        setError('');
      })
      .catch((caught: unknown) => {
        const info = caught && typeof caught === 'object' ? caught as { message?: string; code?: string; status?: number } : {};
        setError(inviteAuthError({ message: info.message, code: info.code, status: info.status }));
      })
      .finally(() => setBusy(false));
  };

  const submitCode = () => {
    const action = smsInviteAction({ intent: 'code', email: signInEmail, code });
    if (action.kind === 'invalid') {
      setError(action.message);
      return;
    }
    if (action.kind !== 'email-code') return;
    if (demo && action.code === '000000') {
      if (coOwner) {
        setOpened(true);
        return;
      }
      openPacket();
      return;
    }
    setBusy(true);
    setError('');
    void verifyEmailOtp(action.email, action.code)
      .then(async () => {
        if (coOwner && !demo) await acceptCoOwner(invite);
        else openPacket();
      })
      .catch((caught: unknown) => {
        const info = caught && typeof caught === 'object' ? caught as { message?: string; code?: string; status?: number } : {};
        setError(inviteAuthError({ message: info.message, code: info.code, status: info.status }));
      })
      .finally(() => setBusy(false));
  };

  if (joinedHome) {
    return (
      <div className="onboard">
        <div className="onboard-card stack-lg" data-testid="invite-joined-homescreen">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">You joined {invite.homeName}</h1>
          <p className="lede">Homebook is open in this browser.</p>
          {inviteStartsOnHomeScreen()
            ? <OwnHomeScreenLink homeId={claimedInviteHome(token)} name={invite.helperName} />
            : <InviteHomeScreenPrompt />}
          <button type="button" className="btn btn-ghost" onClick={() => navigate('/', { replace: true })}>Continue in this browser</button>
        </div>
      </div>
    );
  }

  if (opened && !coOwner) {
    return (
      <div className="onboard">
        <div className="onboard-card stack-lg" data-testid="helper-packet">
          <header className="stack">
            <p className="kicker">{copy.packet}</p>
            <h1 className="page-title">{invite.helperName}</h1>
            <p className="lede">{copy.welcome}</p>
            {acceptError ? <p className="notice" data-testid="invite-auth-error">{acceptError}</p> : null}
          </header>
          <section className="card stack">
            <h2 style={{ margin: 0 }}>{invite.homeName}</h2>
            <p className="muted" style={{ margin: 0 }}>{invite.role}</p>
            <p style={{ margin: 0 }}>{copy.entry}: use the front door and follow the notes the home shared with you.</p>
            <p style={{ margin: 0 }}>{copy.wifi}: the home shares the network when your visit is close.</p>
          </section>
          <section className="card stack">
            <h2 style={{ margin: 0 }}>{copy.chat}</h2>
            <p className="muted" style={{ margin: 0 }}>Your thread with this home is ready. No password to create.</p>
            <button
              type="button"
              className="btn"
              data-testid="open-my-home"
              disabled={busy}
              onClick={() => void enterHelperHome('home')}
            >
              {OPEN_MY_HOME_LABEL}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => void enterHelperHome('chat')}
            >
              {copy.openChat}
            </button>
          </section>
          <InviteHomeScreenPrompt />
        </div>
      </div>
    );
  }

  if (opened && coOwner && demo) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="co-owner-accepted">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">You are a co-owner</h1>
          <p className="lede">Demo invite stays on this phone. Sign in to join a live home.</p>
          <InviteHomeScreenPrompt />
          <Link className="btn" to="/">Back</Link>
        </div>
      </div>
    );
  }

  if (coOwner && !demo && !acceptError) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="co-owner-joining">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">Joining {invite.homeName}…</h1>
          <p className="lede">Opening this home for {invite.helperName}.</p>
        </div>
      </div>
    );
  }

  if (coOwner && !demo) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="helper-invite">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">{usedInvite ? 'This invite no longer works' : `${invite.homeName} did not open`}</h1>
          <p className="lede">{usedInvite ? `Ask ${invite.homeName} for a new invite, ${invite.helperName}.` : `${invite.helperName}, your invite is still good. Try again.`}</p>
          {acceptError ? <p className="notice" data-testid="invite-accept-error">{acceptError}</p> : null}
          {usedInvite ? (
            <>
              <p className="muted" style={{ margin: 0 }}>Each co-owner invite opens once, on one phone or browser. If you already joined, Homebook is open where you joined.</p>
              <Link className="btn btn-ghost" to="/" data-testid="invite-used-sign-in">
                Sign in if you already joined
              </Link>
            </>
          ) : (
            <button type="button" className="btn" data-testid="invite-retry-co-owner" disabled={busy} onClick={() => void acceptCoOwner(invite)}>
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="onboard onboard-flow">
      <div className="onboard-card v3-flow-page" data-testid="helper-invite">
        <div className="hb-card-forest invite-accept-hero">
          <div className="invite-home-mark" aria-hidden>🏠</div>
          <div className="invite-home-name">{demo ? 'Chelsea Apt 4B' : invite.homeName}</div>
          <div className="invite-home-sub">{demo ? '412 W 22nd St' : invite.address || 'Address shared after you join'} · Invited by {demo ? 'Alex Chen' : 'the homeowner'}</div>
        </div>
        <div className="card stack invite-facts">
          <div className="split"><span className="muted">Your Role</span><strong>{demo ? 'Cleaner (Provider)' : invite.role ? `${invite.role} (Provider)` : invite.helperName}</strong></div>
          <div className="split"><span className="muted">Account</span><strong>{inviteContactLabel(invite.contact)}</strong></div>
          <div className="split"><span className="muted">Homebook Packet</span><strong className="packet-count">{demo ? '9 notes · 4 photos' : 'Shared notes for this visit'}</strong></div>
          <div className="split"><span className="muted">Billing Rate</span><strong className="hb-mono">{demo && invite.role === 'Cleaner' ? '$45.00/hr' : 'Set by the home'}</strong></div>
        </div>
        {demo ? (
          <p className="hb-card-sage invite-homes-note">✓ This demo invite stays on this phone.</p>
        ) : otherHomes === null ? null : (
          <p className="hb-card-sage invite-homes-note" data-testid="invite-homes-note">
            {otherHomes === 0
              ? '✓ This home will be added to your Homebook account.'
              : otherHomes === 1
                ? '✓ Added alongside your 1 other active client home.'
                : `✓ Added alongside your ${otherHomes} other active client homes.`}
          </p>
        )}
        <h1 className="page-title" hidden>{invite.helperName}</h1>
        {demo ? null : (
        <p className="lede" data-testid={phone ? 'sms-invite-lede' : 'magic-link-copy'}>
          {signedIn ? 'You are signed in. Open the home packet.' : phone ? SMS_INVITE_LEDE : qr ? 'Scan opened this invite. Add your email for a sign-in link, then open the packet.' : MAGIC_LINK_COPY}
        </p>
        )}
        {linkSent ? <p className="notice" data-testid="magic-link-sent">{isStandaloneApp() ? ICON_SIGN_IN_COPY : 'Sign-in email sent. Open it in this browser, then open the packet.'}</p> : null}
        {error ? <p className="notice" data-testid="invite-auth-error">{error}</p> : null}
        <div className="v3-bottom-cta">
          <button type="button" className="btn btn-block" data-testid="invite-open-packet" onClick={openPacket}>
            Accept & Open Homebook
          </button>
          <Link className="btn btn-ghost btn-block" to="/">Decline Invite</Link>
        </div>
        {demo || signedIn ? null : (
        <form
          className="stack"
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            if (showCode) submitCode();
            else sendEmailLink();
          }}
        >
          {phone || qr ? (
            <label className="field">
              <span className="field-label">Email for a sign-in link</span>
              <input
                type="email"
                value={email}
                autoComplete="email"
                inputMode="email"
                data-testid="invite-email-input"
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
          ) : null}
          {isStandaloneApp() ? <Link className="btn btn-ghost" to="/restore-handoff" data-testid="invite-paste-ticket">Paste sign-in ticket</Link> : null}
          {linkSent && (phone || qr) && !isStandaloneApp() ? <p className="notice" data-testid="magic-link-sent">{MAGIC_LINK_COPY}</p> : null}
          {demo ? <p className="muted">Demo invites open with 000000.</p> : null}
          {showCode ? (
            <label className="field">
              <span className="field-label">6-digit code</span>
              <input value={code} inputMode="numeric" autoComplete="one-time-code" data-testid="email-otp-code" onChange={(event) => setCode(event.target.value)} />
            </label>
          ) : (
            <button className="btn btn-ghost" type="button" data-testid="show-email-code" onClick={() => setShowCode(true)}>
              {OTP_ALTERNATE_LABEL}
            </button>
          )}
          {error ? <p className="notice" data-testid="invite-auth-error">{error}</p> : null}
          <FormActions
            label={showCode ? (busy ? 'Opening…' : 'Open packet') : (busy ? 'Sending…' : 'Email me a sign-in link')}
            disabled={busy}
          />
        </form>
        )}
        <span hidden>Check your email and tap the sign-in link, then open the packet.</span>
      </div>
    </div>
  );
}
