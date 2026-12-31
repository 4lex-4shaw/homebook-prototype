import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { AddToHomeScreenGuide } from '../components/AddToHomeScreenGuide';
import { SafariHomeScreenHandoff } from '../components/SafariHomeScreenHandoff';
import { InviteHomeScreenPrompt } from '../components/InviteHomeScreenPrompt';
import { InviteJoinedSuccess } from '../components/InviteJoinedSuccess';
import { packetCopy } from '../lib/languages';
import { findMagicInvite, inviteCanBeAccepted, inviteKindOf, saveMagicInvite, type MagicInvite } from '../lib/magicInvite';
import { acceptLiveCoOwner, acceptLiveHelperInvite, acceptLiveOwnerInvite, acceptLiveUnattachedProviderInvite, lookupMagicInvite, magicInviteHasEnded } from '../lib/inviteRemote';
import { rememberOwnerSetupPending } from '../lib/ownerSetup';
import { rememberSignupRole } from '../lib/signupRole';
import { listAccountHomes, requestEmailOtp, sessionAuthPhone, sessionSignedIn, verifyEmailOtp } from '../lib/account';
import { supabase } from '../lib/supabaseClient';
import { acceptOneTapCoOwner, INVITE_USED_COPY, verifyInviteSession } from '../lib/oneTapInvite';
import { clearStaleDeletedUserSession } from '../lib/staleSession';
import { readMeta } from '../lib/householdCache';
import { currentMembershipRole, findAccountHome } from '../lib/roleView';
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
import { inviteContactLabel } from '../lib/inviteSms';
import { clearPendingInvite, inviteAlreadyJoined, inviteAuthRedirect, pendingInvitePath, readPendingInvite, rememberJoinedInvite, rememberPendingInvite } from '../lib/pendingInvite';
import { persistAccountContacts, prefillSignupContacts, sessionAccountEmail, signupContactsProblem, signupContactsReady } from '../lib/signupContacts';
import { persistAccountPhone, readSignupPhone, rememberSignupPhone, sessionAccountPhone } from '../lib/signupPhone';
import { HOME_SCREEN_DEMO_JOINED_LEDE, HOME_SCREEN_JOINED_LEDE } from '../lib/restoreHoldCopy';
import { SignupContactFields } from '../components/SignupContactFields';
import { AccountSignIn } from '../components/AccountSignIn';
import { OwnPhoneVerify } from '../components/OwnPhoneVerify';
import { ConfirmedEmailGate } from '../components/ConfirmedEmailGate';
import { sessionVerifiedEmail } from '../lib/account';

async function homeOnAccount(homeId: string, role: 'co_owner' | 'provider') {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const homes = await listAccountHomes({ fresh: true });
    const home = homes.find((row) => row.id === homeId && row.role === role)
      ?? (role === 'co_owner' ? homes.find((row) => row.id === homeId && row.role !== 'provider') : undefined);
    if (home) return home;
    await new Promise((resolve) => window.setTimeout(resolve, 250));
  }
  return undefined;
}

function markInviteJoined(token: string) {
  rememberJoinedInvite(token);
  clearPendingInvite();
}

function isCoOwnerInvite(invite: MagicInvite | null): boolean {
  return inviteKindOf(invite) === 'co_owner';
}

function isOwnerAccountInvite(invite: MagicInvite | null): boolean {
  return inviteKindOf(invite) === 'owner';
}

function isUnattachedProviderInvite(invite: MagicInvite | null): boolean {
  return inviteKindOf(invite) === 'provider' && !invite?.homeId && !invite?.token.startsWith('demo-');
}

export function HelperInvitePage() {
  return (
    <ConfirmedEmailGate>
      <HelperInviteScreen />
    </ConfirmedEmailGate>
  );
}

function HelperInviteScreen() {
  const { token: routeToken = '' } = useParams();
  const token = routeToken || readPendingInvite();
  const local = token ? findMagicInvite(token) : null;
  const alreadyJoined = Boolean(token) && inviteAlreadyJoined(token);
  const [invite, setInvite] = useState<MagicInvite | null>(token.startsWith('demo-') || alreadyJoined || local ? local : null);
  const [loading, setLoading] = useState(Boolean(token) && !token.startsWith('demo-') && !alreadyJoined && !local);
  const copy = packetCopy(invite?.language ?? 'en');
  const { tryDemo, openAccountHome, closeHome, enterUnattachedRole, demo: inDemo } = useHousehold();
  const startInviteSignup = (phone?: string) => {
    if (token) rememberPendingInvite(token);
    if (phone) {
      try {
        rememberSignupPhone(phone);
      } catch {
        /* Keep the typed number even if storage refuses it. */
      }
      setSignupPhone(phone);
    }
    const query = phone ? `/?signup=1&phone=${encodeURIComponent(phone)}` : '/?signup=1';
    navigate(query);
  };
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [signupPhone, setSignupPhone] = useState(() => readSignupPhone());
  const [linkSent, setLinkSent] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [opened, setOpened] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [error, setError] = useState('');
  const [acceptError, setAcceptError] = useState('');
  const [busy, setBusy] = useState(false);
  const [usedInvite, setUsedInvite] = useState(false);
  const [otherHomes, setOtherHomes] = useState<number | null>(null);
  const [joinedHome, setJoinedHome] = useState(alreadyJoined);
  const [joinedNext, setJoinedNext] = useState('/');
  const [endedStay, setEndedStay] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [handoffEpoch, setHandoffEpoch] = useState(0);
  const autoAcceptStarted = useRef('');
  const acceptLocked = useRef(Boolean(token) && inviteAlreadyJoined(token));
  const pageMounted = useRef(true);

  useEffect(() => {
    pageMounted.current = true;
    return () => {
      pageMounted.current = false;
    };
  }, []);

  const inviteLocked = (inviteToken = token) => acceptLocked.current || inviteAlreadyJoined(inviteToken);

  useEffect(() => {
    let stop = false;
    void clearStaleDeletedUserSession()
      .then((cleared) => {
        if (stop) return;
        if (cleared) closeHome();
      })
      .finally(() => {
        if (!stop) setSessionReady(true);
      });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!stop) setSessionReady(true);
      setSignedIn(Boolean(session?.user?.id));
    });
    return () => {
      stop = true;
      data.subscription.unsubscribe();
    };
  }, [closeHome]);

  useEffect(() => {
    if (!routeToken) {
      const pending = readPendingInvite();
      if (pending) navigate(pendingInvitePath(pending), { replace: true });
    }
  }, [navigate, routeToken]);

  useEffect(() => {
    if (token && !inviteLocked(token)) rememberPendingInvite(token);
  }, [token]);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    if (token.startsWith('demo-')) {
      setInvite(findMagicInvite(token));
      setLoading(false);
      return;
    }
    if (inviteLocked(token)) {
      const localInvite = findMagicInvite(token);
      if (localInvite) setInvite(localInvite);
      setJoinedHome(true);
      setLoading(false);
      return;
    }
    let stop = false;
    setLoading(true);
    void lookupMagicInvite(token)
      .then((remote) => {
        if (stop || inviteLocked(token)) return;
        setInvite(remote ?? findMagicInvite(token));
      })
      .catch(() => {
        if (!stop && !inviteLocked(token)) setInvite(findMagicInvite(token));
      })
      .finally(() => {
        if (!stop) setLoading(false);
      });
    return () => {
      stop = true;
    };
  }, [token]);

  const enterAcceptedHome = async (homeId: string, inviteToken: string) => {
    markInviteJoined(inviteToken);
    acceptLocked.current = true;
    if (pageMounted.current) {
      setJoinedNext('/');
      setJoinedHome(true);
    }
    const home = await homeOnAccount(homeId, 'co_owner');
    if (!home || !pageMounted.current) return;
    try {
      await openAccountHome(home);
    } catch {
      /* Keep the Home Screen success state even if the home cannot open yet. */
    }
  };

  const currentContacts = () => ({
    email: (email || invite?.inviteeEmail || (invite?.contact.includes('@') ? invite.contact : '') || '').trim(),
    phone: (signupPhone || invite?.inviteePhone || (invite?.contact && !invite.contact.includes('@') ? invite.contact : '') || '').trim(),
  });

  const requireSignupContacts = (): { email: string; phone: string } | null => {
    const contacts = currentContacts();
    const problem = signupContactsProblem(contacts);
    if (problem && !(contacts.phone && !contacts.email)) {
      setError(problem);
      setAcceptError(problem);
      return null;
    }
    if (!contacts.phone) {
      setError(problem || 'Add your phone number.');
      setAcceptError(problem || 'Add your phone number.');
      return null;
    }
    return contacts;
  };

  const acceptOwnerAccount = async (current: MagicInvite) => {
      const contacts = requireSignupContacts();
      if (!contacts && !current.token.startsWith('demo-') && !inDemo) return;
    setBusy(true);
    setAcceptError('');
    try {
      if (!current.token.startsWith('demo-') && !inDemo) {
        const signed = await sessionSignedIn();
        if (!signed) {
          rememberPendingInvite(current.token);
          if (contacts?.email) await requestEmailOtp(contacts.email, inviteAuthRedirect(current.token), { phone: contacts.phone, email: contacts.email });
          setLinkSent(true);
          setError('Sign-in email sent. Open it in this browser, then continue.');
          return;
        }
      }
      if (contacts?.email && contacts.phone) await persistAccountContacts(contacts).catch(() => persistAccountPhone(contacts.phone));
      else if (contacts?.phone) await persistAccountPhone(contacts.phone).catch(() => undefined);
      const accepted = current.token.startsWith('demo-') || inDemo
        ? { needsOwnerSetup: true }
        : await acceptLiveOwnerInvite(current.token, contacts ?? undefined);
      markInviteJoined(current.token);
      acceptLocked.current = true;
      rememberSignupRole('owner');
      rememberOwnerSetupPending(accepted.needsOwnerSetup);
      saveMagicInvite({ ...current, acceptedAt: new Date().toISOString() });
      const homes = await listAccountHomes({ fresh: true }).catch(() => []);
      const owned = homes.find((home) => home.role === 'customer');
      if (owned && !accepted.needsOwnerSetup) {
        await openAccountHome(owned);
        setJoinedNext('/');
      } else {
        closeHome();
        setJoinedNext('/');
      }
      setJoinedHome(true);
    } catch (caught) {
      setAcceptError(caught instanceof Error ? caught.message : 'The owner invite could not be accepted.');
    } finally {
      setBusy(false);
    }
  };

  const acceptUnattachedProvider = async (current: MagicInvite) => {
      const contacts = requireSignupContacts();
      if (!contacts && !current.token.startsWith('demo-') && !inDemo) return;
    setBusy(true);
    setAcceptError('');
    try {
      if (!current.token.startsWith('demo-') && !inDemo) {
        const signed = await sessionSignedIn();
        if (!signed) {
          rememberPendingInvite(current.token);
          if (contacts?.email) await requestEmailOtp(contacts.email, inviteAuthRedirect(current.token), { phone: contacts.phone, email: contacts.email });
          setLinkSent(true);
          setError('Sign-in email sent. Open it in this browser, then continue.');
          return;
        }
      }
      if (contacts?.email && contacts.phone) await persistAccountContacts(contacts).catch(() => persistAccountPhone(contacts.phone));
      else if (contacts?.phone) await persistAccountPhone(contacts.phone).catch(() => undefined);
      if (!current.token.startsWith('demo-') && !inDemo) await acceptLiveUnattachedProviderInvite(current.token, contacts ?? undefined);
      markInviteJoined(current.token);
      acceptLocked.current = true;
      rememberSignupRole('sp');
      enterUnattachedRole('provider');
      setJoinedNext('/sp');
      setJoinedHome(true);
    } catch (caught) {
      setAcceptError(caught instanceof Error ? caught.message : 'The provider invite could not be accepted.');
    } finally {
      setBusy(false);
    }
  };

  const acceptCoOwner = async (current: MagicInvite) => {
    const openLink = current.delivery === 'qr' || current.delivery === 'link';
    const contacts = requireSignupContacts();
    if (!contacts && !current.token.startsWith('demo-')) return;
    setBusy(true);
    setAcceptError('');
    setUsedInvite(false);
    try {
      if (contacts?.email && contacts.phone) await persistAccountContacts(contacts).catch(() => persistAccountPhone(contacts.phone));
      else if (contacts?.phone) await persistAccountPhone(contacts.phone).catch(() => undefined);
      if (current.token.startsWith('demo-') || inDemo) {
        setOpened(true);
        return;
      }
      if (openLink && !current.token.startsWith('demo-') && !inDemo) {
        const signed = await sessionSignedIn();
        if (!signed) {
          rememberPendingInvite(current.token);
          if (contacts?.email) await requestEmailOtp(contacts.email, inviteAuthRedirect(current.token), { phone: contacts.phone, email: contacts.email });
          setLinkSent(true);
          setError('Sign in or create an account, then return to this invite to join the home.');
          return;
        }
        const joined = await acceptLiveCoOwner(current.token);
        const acceptedAt = new Date().toISOString();
        markInviteJoined(current.token);
        acceptLocked.current = true;
        saveMagicInvite({ ...current, acceptedAt });
        if (pageMounted.current) {
          setInvite({ ...current, acceptedAt });
          setJoinedNext('/');
          setJoinedHome(true);
        }
        if (!joined.homeId) throw new Error('The home is not on this account yet.');
        await enterAcceptedHome(joined.homeId, current.token);
        return;
      }
      const accepted = await acceptOneTapCoOwner(current.token, contacts ?? undefined);
      const acceptedAt = new Date().toISOString();
      markInviteJoined(current.token);
      acceptLocked.current = true;
      saveMagicInvite({ ...current, acceptedAt });
      if (pageMounted.current) {
        setInvite({ ...current, acceptedAt });
        setJoinedNext('/');
        setJoinedHome(true);
      }
      if (accepted.tokenHash) await verifyInviteSession(accepted.tokenHash);
      if (pageMounted.current) setHandoffEpoch((value) => value + 1);
      if (!accepted.homeId) throw new Error('The home is not on this account yet.');
      await enterAcceptedHome(accepted.homeId, current.token);
    } catch (caught) {
      if (inviteLocked(current.token) || !pageMounted.current) return;
      const message = caught instanceof Error ? caught.message : 'The owner invite could not be accepted.';
      setAcceptError(message);
      setUsedInvite(message === INVITE_USED_COPY || message.toLowerCase().includes('already been used'));
    } finally {
      if (pageMounted.current) setBusy(false);
    }
  };

  useEffect(() => {
    if (!token || !inviteLocked(token) || loading || opened) return;
    if (invite && !isCoOwnerInvite(invite)) {
      setJoinedNext(MY_HOME_PATH);
      setJoinedHome(true);
      return;
    }
    let stop = false;
    void (async () => {
      try {
        const homes = await listAccountHomes({ fresh: true });
        if (stop) return;
        const home = homes.find((row) => row.role === 'co_owner' && (!invite?.homeId || row.id === invite.homeId))
          ?? homes.find((row) => row.role === 'co_owner');
        if (home) {
          await openAccountHome(home);
          if (!stop) {
            setJoinedNext('/');
            setJoinedHome(true);
          }
          return;
        }
      } catch {
        /* Keep the joined screen if the home cannot open yet. */
      }
      if (!stop) setJoinedHome(true);
    })();
    return () => {
      stop = true;
    };
  }, [invite, loading, navigate, openAccountHome, token]);

  useEffect(() => {
    if (loading || joinedHome || inviteLocked()) return;
    if (invite && inviteCanBeAccepted(invite)) {
      setEndedStay(false);
      return;
    }
    if (!token) {
      setEndedStay(true);
      return;
    }
    let stop = false;
    setEndedStay(false);
    void (async () => {
      const demo = token.startsWith('demo-');
      const ended = demo || Boolean(invite && !inviteCanBeAccepted(invite)) || await magicInviteHasEnded(token).catch(() => false);
      if (stop || inviteLocked(token)) return;
      if (ended && readPendingInvite() === token) clearPendingInvite();
      if (!ended || demo) {
        setEndedStay(true);
        return;
      }
      const signed = await sessionSignedIn().catch(() => false);
      if (stop) return;
      if (!signed) {
        setEndedStay(true);
        return;
      }
      let homes;
      try {
        homes = await listAccountHomes({ fresh: true });
      } catch {
        if (!stop) setEndedStay(true);
        return;
      }
      if (stop) return;
      const currentHomeId = readMeta()?.homeId ?? '';
      const meta = readMeta();
      const home = findAccountHome(homes, { id: invite?.homeId, role: invite && isCoOwnerInvite(invite) ? 'co_owner' : invite ? 'provider' : currentMembershipRole(meta) })
        ?? findAccountHome(homes, { id: currentHomeId, role: currentMembershipRole(meta) })
        ?? homes.find((row) => row.role === 'co_owner')
        ?? homes[0];
      if (!home) {
        setEndedStay(true);
        return;
      }
      try {
        await openAccountHome(home);
        if (!stop) navigate(home.role === 'provider' ? '/sp' : '/', { replace: true });
      } catch {
        if (!stop) setEndedStay(true);
      }
    })();
    return () => {
      stop = true;
    };
  }, [invite, joinedHome, loading, navigate, openAccountHome, token]);

  useEffect(() => {
    if (!invite) return;
    const prefilled = prefillSignupContacts(invite.inviteeEmail || invite.inviteePhone || '', { email: email || invite.inviteeEmail, phone: signupPhone || invite.inviteePhone });
    if (prefilled.email && !email) setEmail(prefilled.email);
    if (prefilled.phone && !signupPhone) setSignupPhone(prefilled.phone);
    void (async () => {
      if (!sessionReady) return;
      const sessionMail = await sessionAccountEmail().catch(() => '');
      const sessionPhone = await sessionAccountPhone().catch(() => '');
      if (sessionMail && !email && !prefilled.email) setEmail(sessionMail);
      if (sessionPhone && !signupPhone && !prefilled.phone) setSignupPhone(sessionPhone);
    })();
    // Prefill invite contacts once the invite is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invite?.token, invite?.contact, sessionReady]);

  useEffect(() => {
    if (!sessionReady) return;
    if (!invite || invite.token.startsWith('demo-') || isCoOwnerInvite(invite) || isOwnerAccountInvite(invite) || isUnattachedProviderInvite(invite) || loading) return;
    if (inviteLocked(invite.token) || joinedHome || opened) return;
    let stop = false;
    void sessionSignedIn().then((signed) => {
      if (stop) return;
      setSignedIn(signed);
      if (signed) {
        void listAccountHomes().then((homes) => {
          if (!stop) setOtherHomes(homes.filter((home) => home.id !== invite.homeId).length);
        }).catch(() => {
          if (!stop) setOtherHomes(null);
        });
        void Promise.all([sessionVerifiedEmail(), sessionAccountPhone(), sessionAuthPhone()]).then(([sessionMail, sessionPhone, authPhone]) => {
          if (stop) return;
          if (!sessionMail) return;
          if (sessionMail) setEmail((current) => current || sessionMail);
          if (sessionPhone || authPhone) setSignupPhone((current) => current || sessionPhone || authPhone);
          const phoneReady = Boolean(sessionPhone || authPhone || signupPhone || invite.inviteePhone);
          if (!phoneReady) return;
          if (autoAcceptStarted.current === invite.token) return;
          autoAcceptStarted.current = invite.token;
          void enterHelperHome('home');
        });
      }
    });
    return () => {
      stop = true;
    };
    // After the email link signs the helper in, join the home instead of asking them to open the packet again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invite?.token, loading, sessionReady, signedIn]);

  useEffect(() => {
    if (!sessionReady || !invite || invite.token.startsWith('demo-') || loading) return;
    if (!isOwnerAccountInvite(invite) && !isUnattachedProviderInvite(invite) && !(isCoOwnerInvite(invite) && (invite.delivery === 'qr' || invite.delivery === 'link'))) return;
    if (inviteLocked(invite.token) || joinedHome) return;
    let stop = false;
    void sessionSignedIn().then((signed) => {
      if (stop || !signed) return;
      void Promise.all([sessionVerifiedEmail(), sessionAccountPhone(), sessionAuthPhone()]).then(([mail, phone, authPhone]) => {
        if (stop) return;
        if (!mail) return;
        if (mail) setEmail((current) => current || mail);
        if (phone || authPhone) setSignupPhone((current) => current || phone || authPhone);
        const ready = Boolean(phone || authPhone || signupPhone || invite.inviteePhone);
        if (!ready) return;
        if (autoAcceptStarted.current === invite.token) return;
        autoAcceptStarted.current = invite.token;
        if (isOwnerAccountInvite(invite)) void acceptOwnerAccount(invite);
        else if (isCoOwnerInvite(invite)) void acceptCoOwner(invite);
        else void acceptUnattachedProvider(invite);
      });
    });
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invite?.token, loading, sessionReady, signedIn]);

  if (joinedHome || (inviteLocked() && !opened)) {
    const ownerJoin = isCoOwnerInvite(invite);
    return (
      <InviteJoinedSuccess
        title={isOwnerAccountInvite(invite) ? 'Continue owner setup' : ownerJoin ? `You joined ${invite?.homeName || 'this home'} as an Owner` : isUnattachedProviderInvite(invite) ? `You joined Homebook as a ${invite?.role || 'Provider'}` : `You joined ${invite?.homeName || 'this home'}`}
        lede={invite?.token.startsWith('demo-') || inDemo ? HOME_SCREEN_DEMO_JOINED_LEDE : HOME_SCREEN_JOINED_LEDE}
        demo={invite?.token.startsWith('demo-') || inDemo}
        sessionEpoch={handoffEpoch}
        onContinue={() => {
          if (invite?.token.startsWith('demo-') || inDemo) tryDemo();
          navigate(joinedNext, { replace: true });
        }}
      />
    );
  }

  if (loading) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="invite-loading">
          <SafariHomeScreenHandoff phase="pre-accept" />
          <p className="kicker">Homebook</p>
          <h1 className="page-title">Opening invite</h1>
          <p className="lede">Checking this link with the home.</p>
        </div>
      </div>
    );
  }

  if (!invite || !inviteCanBeAccepted(invite)) {
    if (!endedStay) {
      return (
        <div className="onboard">
          <div className="onboard-card card stack" data-testid="invite-ended-recovery">
            <p className="kicker">Homebook</p>
            <h1 className="page-title">Opening your home</h1>
            <p className="lede">This invite has ended. Checking whether this account already belongs to the home.</p>
          </div>
        </div>
      );
    }
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="invite-expired">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">This invite has ended</h1>
          <p className="lede">Ask the home for a new link. Nothing from the house is shown here.</p>
          <button
            type="button"
            className="btn"
            data-testid="invite-ended-back"
            onClick={() => {
              clearPendingInvite();
              navigate('/', { replace: true });
            }}
          >
            Back
          </button>
        </div>
      </div>
    );
  }

  const qr = invite.delivery === 'qr' || invite.delivery === 'link';
  const phone = Boolean(invite.inviteePhone) || contactIsPhone(invite.contact);
  const demo = invite.token.startsWith('demo-') || inDemo;
  const coOwner = isCoOwnerInvite(invite);
  const ownerAccount = isOwnerAccountInvite(invite);
  const unattachedProvider = isUnattachedProviderInvite(invite);
  const redirectTo = inviteAuthRedirect(invite.token);

  const enterHelperHome = async (destination: 'home' | 'chat') => {
    if (!invite) return;
    if (invite.token.startsWith('demo-')) {
      markInviteJoined(invite.token);
      setJoinedNext(destination === 'chat' ? '/messages' : MY_HOME_PATH);
      setJoinedHome(true);
      return;
    }
    setBusy(true);
    setAcceptError('');
    try {
      const signedIn = await sessionSignedIn();
      if (!signedIn) {
        setOpened(false);
        setError('Sign in with your phone or email, then open this home.');
        return;
      }
      const contacts = requireSignupContacts();
      if (!contacts) {
        setBusy(false);
        return;
      }
      if (contacts.email) await persistAccountContacts(contacts).catch(() => persistAccountPhone(contacts.phone));
      else await persistAccountPhone(contacts.phone).catch(() => undefined);
      const accepted = await acceptLiveHelperInvite(invite.token, contacts);
      markInviteJoined(invite.token);
      acceptLocked.current = true;
      const home = await homeOnAccount(accepted.homeId || invite.homeId || '', 'provider');
      if (home) {
        try {
          await openAccountHome(home);
        } catch {
          /* Keep the Home Screen success state even if the home cannot open yet. */
        }
      }
      setJoinedNext(destination === 'chat' && home?.sp_id ? inviteThreadPath(home.sp_id) : destination === 'chat' ? '/messages' : MY_HOME_PATH);
      setHandoffEpoch((value) => value + 1);
      setJoinedHome(true);
    } catch (caught) {
      if (inviteLocked(invite.token)) {
        setJoinedHome(true);
        return;
      }
      setAcceptError(caught instanceof Error ? caught.message : 'Could not open this home yet.');
    } finally {
      setBusy(false);
    }
  };

  const openPacket = () => {
    void (async () => {
      const contacts = requireSignupContacts();
      if (!contacts) return;
      if (!demo) {
        const signedIn = await sessionSignedIn();
        if (!signedIn) {
          setError('Sign in with your phone or email, then open the packet.');
          return;
        }
        try {
          if (contacts.email) await persistAccountContacts(contacts).catch(() => persistAccountPhone(contacts.phone));
          else await persistAccountPhone(contacts.phone).catch(() => undefined);
          await acceptLiveHelperInvite(invite.token, contacts);
          markInviteJoined(invite.token);
          acceptLocked.current = true;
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
    const contacts = requireSignupContacts();
    if (!contacts) return;
    const action = smsInviteAction({ intent: 'email', email: contacts.email, code });
    if (action.kind === 'invalid') {
      setError(action.message);
      return;
    }
    void persistAccountPhone(contacts.phone).catch(() => undefined);
    if (action.kind !== 'email-link') return;
    if (demo) {
      setLinkSent(true);
      setError('');
      return;
    }
    rememberPendingInvite(invite.token);
    setBusy(true);
    setError('');
    void requestEmailOtp(action.email, redirectTo, { phone: contacts.phone, email: contacts.email })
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
    const contacts = requireSignupContacts();
    if (!contacts) return;
    const action = smsInviteAction({ intent: 'code', email: contacts.email, code });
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
        else if (ownerAccount && !demo) await acceptOwnerAccount(invite);
        else if (unattachedProvider && !demo) await acceptUnattachedProvider(invite);
        else openPacket();
      })
      .catch((caught: unknown) => {
        const info = caught && typeof caught === 'object' ? caught as { message?: string; code?: string; status?: number } : {};
        setError(inviteAuthError({ message: info.message, code: info.code, status: info.status }));
      })
      .finally(() => setBusy(false));
  };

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
          <AddToHomeScreenGuide />
          <InviteHomeScreenPrompt demo={demo} sessionEpoch={handoffEpoch} />
        </div>
      </div>
    );
  }

  if (opened && coOwner && demo) {
    return (
      <InviteJoinedSuccess
        testId="co-owner-accepted"
        title="You are an Owner"
        lede="Demo invite stays on this phone. Add Homebook to your Home Screen, then sign in to join a live home."
        demo
        continueLabel="Continue to Homebook"
        onContinue={() => navigate('/', { replace: true })}
      />
    );
  }

  if (coOwner && !demo && busy) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="co-owner-joining">
          <SafariHomeScreenHandoff phase="pre-accept" />
          <p className="kicker">Homebook</p>
          <h1 className="page-title">Joining {invite.homeName}…</h1>
          <p className="lede">Opening this home for {invite.helperName}.</p>
        </div>
      </div>
    );
  }

  if (coOwner || ownerAccount || unattachedProvider) {
    const title = ownerAccount
      ? 'Join Homebook as an Owner'
      : unattachedProvider
        ? `Join Homebook as a ${invite.role || 'Provider'}`
        : invite.helperName;
    const lede = ownerAccount
      ? 'Add both your email address and phone number. Next you will enter your own address and create your home.'
      : unattachedProvider
        ? 'Add both your email address and phone number. You will join as a provider with no home attached yet.'
        : `Add both your email address and phone number to join ${invite.homeName} as an Owner.`;
    const action = ownerAccount ? 'Continue as Owner' : unattachedProvider ? 'Join as Provider' : 'Join as Owner';
    const accept = () => {
      if (ownerAccount) void acceptOwnerAccount(invite);
      else if (unattachedProvider) void acceptUnattachedProvider(invite);
      else void acceptCoOwner(invite);
    };
    const inviteEmail = email || (invite.contact.includes('@') ? invite.contact : '');
    const invitePhone = signupPhone || invite.inviteePhone || (!invite.contact.includes('@') ? invite.contact : '');
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="helper-invite">
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              accept();
            }}
          >
          <SafariHomeScreenHandoff phase="pre-accept" />
          <p className="kicker">Homebook</p>
          <h1 className="page-title">{title}</h1>
          <p className="lede">{lede}</p>
          <SignupContactFields email={inviteEmail} phone={invitePhone} onEmail={setEmail} onPhone={setSignupPhone} emailTestId="invite-email-input" phoneTestId="invite-phone-input" />
          {linkSent ? <p className="notice" data-testid="magic-link-sent">Sign-in email sent. Open it in this browser, then continue.</p> : null}
          {error ? <p className="notice" data-testid="invite-auth-error">{error}</p> : null}
          {acceptError ? <p className="notice" data-testid="invite-accept-error">{acceptError}</p> : null}
          <button
            className="btn"
            type="submit"
            data-testid={acceptError ? 'invite-retry-co-owner' : 'invite-open-packet'}
            disabled={busy || !signupContactsReady({ email: inviteEmail, phone: invitePhone })}
          >
            {acceptError ? 'Retry' : action}
          </button>
          {usedInvite ? (
            <Link className="btn btn-ghost" to="/" data-testid="invite-used-sign-in">
              Sign in if you already joined
            </Link>
          ) : null}
          {signedIn ? (
            <OwnPhoneVerify defaultPhone={invitePhone} testId="invite-own-phone" />
          ) : null}
          </form>
          {!signedIn ? (
            <AccountSignIn
              defaultEmail={inviteEmail}
              defaultPhone={invitePhone}
              heading={false}
              showCreateAccount
              onCreateAccount={startInviteSignup}
            />
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="onboard onboard-flow">
      <div className="onboard-card v3-flow-page" data-testid="helper-invite">
        <SafariHomeScreenHandoff phase="pre-accept" />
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
        {linkSent ? <p className="notice" data-testid="magic-link-sent">Sign-in email sent. Open it in this browser, then open the packet.</p> : null}
        {error ? <p className="notice" data-testid="invite-auth-error">{error}</p> : null}
        {acceptError ? <p className="notice" data-testid="invite-accept-error">{acceptError}</p> : null}
        <div className="v3-bottom-cta">
          <SignupContactFields
            email={email || (!phone && !qr ? invite.contact : email)}
            phone={signupPhone || (phone ? invite.contact : signupPhone)}
            onEmail={setEmail}
            onPhone={setSignupPhone}
            emailTestId="invite-email-input"
            phoneTestId="invite-phone-input"
          />
          <button
            type="button"
            className="btn btn-block"
            data-testid="invite-open-packet"
            disabled={!signupContactsReady({ email: email || (!phone && !qr ? invite.contact : email), phone: signupPhone || (phone ? invite.contact : signupPhone) })}
            onClick={openPacket}
          >
            Accept & Open Homebook
          </button>
          <Link className="btn btn-ghost btn-block" to="/" onClick={() => clearPendingInvite()}>Decline Invite</Link>
        </div>
        {demo || signedIn ? null : (
        <>
        <AccountSignIn
          defaultEmail={email || (!phone && !qr ? invite.contact : email)}
          defaultPhone={signupPhone || (phone ? invite.contact : signupPhone)}
          heading={false}
          onCreateAccount={startInviteSignup}
        />
        <form
          className="stack"
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            if (showCode) submitCode();
            else sendEmailLink();
          }}
        >
          {linkSent && (phone || qr) ? <p className="notice" data-testid="magic-link-sent">{MAGIC_LINK_COPY}</p> : null}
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
            disabled={busy || !signupContactsReady({ email: email || (!phone && !qr ? invite.contact : email), phone: signupPhone || (phone ? invite.contact : signupPhone) })}
          />
        </form>
        </>
        )}
        <span hidden>Check your email and tap the sign-in link, then open the packet.</span>
      </div>
    </div>
  );
}
