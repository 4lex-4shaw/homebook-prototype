import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { providerById } from '../data/load';
import { profileForPush, showCustomerPhonePrompt } from '../lib/customerPhone';
import { knownAccountPhone, persistAccountPhone, readSignupPhone, signupPhoneProblem } from '../lib/signupPhone';
import { useHousehold } from '../lib/householdContext';
import { telHref } from '../lib/providers';
import { CustomerPhoneForm } from './onboarding';
import { MY_HOME_PATH, OPEN_MY_HOME_LABEL } from '../lib/myHome';
import { HomeTopBar } from '../components/V3Header';
import { useStore } from '../lib/store';
import { formatRange, greeting } from '../lib/time';
import { PrivacyNote } from './onboarding';
import { QuickSetupCard } from '../components/QuickSetup';
import { claimHome, listAccountHomes, nextHomeAfterLoss, sessionEmail } from '../lib/account';
import { clearLostAccessIfRestored, droppedCachedHome, readSeenAccountHomes, rememberAccountHomes } from '../lib/homeNotice';
import { ADDRESS_OWNED_COPY, HOME_CLAIMED_COPY, listJoinRequests, shouldListJoinRequests } from '../lib/joinHome';
import { LOST_ACCESS_COPY, showPhoneCard, SIGN_IN_TO_JOIN_COPY } from '../lib/syncFailure';
import { readMeta } from '../lib/householdCache';
import { generateHouseholdKey } from '../lib/household';
import { homeCreate, homePush } from '../lib/householdRemote';
import { homeNameFromAddress } from '../lib/onboarding';
import { emptyPostalAddress, formatPostalAddress, requiredPostalAddressError } from '../lib/address';
import { PostalAddressFields, revealAddressNotice } from '../components/PostalAddressFields';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { useEffect, useState } from 'react';
import { BookVisitModal } from '../components/BookVisitModal';
import { FixQueue } from '../components/FixQueue';
import { HouseHome } from './houseHome';
import { visitsInProgress, liveVisitLabel } from '../lib/visitLive';

export function HomeSwitch() {
  const { state } = useStore();
  const location = useLocation();
  const invite = new URLSearchParams(location.search).get('next') === 'invite'
    || new URLSearchParams((location.hash.split('?')[1] ?? '')).get('next') === 'invite';
  if (state.persona === 'provider' && !invite) return <Navigate to="/sp" replace />;
  if (state.persona === 'provider') {
    return (
      <div className="stack-lg" data-testid="invite-home-wait">
        <HomeTopBar />
        <p className="muted">Opening the invite…</p>
      </div>
    );
  }
  return <CustomerHome />;
}

export function CustomerHome() {
  const { demo } = useHousehold();
  if (!demo && readMeta()?.unattached) return <UnattachedOwnerHome />;
  if (!demo) return <OwnHome />;
  return <DemoHome />;
}

function UnattachedOwnerHome() {
  const { openKey } = useHousehold();
  const navigate = useNavigate();
  const [address, setAddress] = useState(emptyPostalAddress);
  const [phone, setPhone] = useState(() => knownAccountPhone({ homePhone: readSignupPhone() }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const startHome = () => {
    const problem = requiredPostalAddressError(address);
    if (problem) {
      setError(problem);
      revealAddressNotice();
      return;
    }
    const phoneIssue = signupPhoneProblem(phone);
    if (phoneIssue) {
      setError(phoneIssue);
      return;
    }
    const stored = formatPostalAddress(address);
    setBusy(true);
    setError('');
    void (async () => {
      const savedPhone = await persistAccountPhone(phone);
      const key = generateHouseholdKey();
      const label = homeNameFromAddress(stored);
      await homeCreate(key, label, stored);
      await homePush(key, [], profileForPush({ name: label, address: stored, phone: savedPhone, updated_at: new Date().toISOString() }));
      await claimHome(key);
      await openKey(key, savedPhone);
      navigate('/');
    })()
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : 'Could not start the home.');
      })
      .finally(() => setBusy(false));
  };
  return (
    <div className="stack-lg" data-testid="unattached-owner">
      <HomeTopBar />
      <section className="card stack">
        <h1 className="page-title">Add your home</h1>
        <p className="lede">Start a home on this account to use the Owner view. Your provider homes stay on this account.</p>
        <form
          className="stack"
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            startHome();
          }}
        >
          <PostalAddressFields value={address} onChange={setAddress} suggest />
          <label className="field">
            <span className="field-label">Your phone</span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              maxLength={40}
              placeholder="917-555-0100"
              data-testid="signup-phone"
              onChange={(event) => setPhone(event.target.value)}
            />
          </label>
          {error ? <p className="notice" data-testid="address-error">{error}</p> : null}
          <FormActions label={busy ? 'Opening…' : 'Open Today'} />
        </form>
      </section>
    </div>
  );
}

function OwnHome() {
  const { state } = useStore();
  const navigate = useNavigate();
  const { name, address, phone, phoneKnown, syncLabel, syncPhase, syncWarning, closeHome, leaveHome, openAccountHome } = useHousehold();
  const askForPhone = showPhoneCard({
    ask: showCustomerPhonePrompt({ phone, known: phoneKnown }),
    syncPhase,
    syncWarning,
  });
  const [joinCount, setJoinCount] = useState(0);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [todayOpen, setTodayOpen] = useState(true);
  useEffect(() => {
    let stop = false;
    const meta = readMeta();
    void (async () => {
      const email = await sessionEmail();
      if (stop || !email) return;
      let homes: Awaited<ReturnType<typeof listAccountHomes>> = [];
      try {
        homes = await listAccountHomes({ fresh: true });
        if (stop) return;
      } catch {
        return;
      }
      const ownedIds = homes.map((home) => home.id);
      const cachedHomeId = meta?.homeId ?? null;
      const dropped = droppedCachedHome({
        cachedHomeId,
        seenIds: readSeenAccountHomes(),
        currentIds: ownedIds,
      });
      if (cachedHomeId && ownedIds.includes(cachedHomeId)) clearLostAccessIfRestored(ownedIds);
      rememberAccountHomes(ownedIds);
      if (cachedHomeId && !ownedIds.includes(cachedHomeId)) {
        if (!stop && dropped) {
          const remaining = nextHomeAfterLoss(homes, cachedHomeId);
          if (remaining) {
            try {
              await openAccountHome(remaining);
              navigate(remaining.role === 'provider' ? '/sp' : '/');
            } catch {
              /* Keep the current screen if the remaining home cannot be opened yet. */
            }
          } else {
            leaveHome(LOST_ACCESS_COPY);
          }
        }
        return;
      }
      if (stop || !shouldListJoinRequests({
        signedIn: true,
        role: meta?.role,
        homeId: cachedHomeId,
        isOwner: meta?.isOwner,
        ownedHomeIds: ownedIds,
      })) return;
      try {
        const rows = await listJoinRequests(cachedHomeId ?? '');
        if (!stop) setJoinCount(rows.length);
      } catch {
        if (!stop) setJoinCount(0);
      }
    })();
    return () => {
      stop = true;
    };
  }, [leaveHome, navigate, openAccountHome]);
  const leaveToSignIn = () => {
    closeHome();
    navigate('/');
  };
  if (syncPhase === 'blocked' && syncWarning === LOST_ACCESS_COPY) {
    return (
      <div className="stack-lg" data-testid="own-home">
        <section className="card stack">
          <h1 className="page-title">{LOST_ACCESS_COPY}</h1>
          <p className="lede">Notes, providers, and the address were removed from this phone.</p>
          <button className="btn" type="button" onClick={leaveToSignIn}>All homes</button>
        </section>
      </div>
    );
  }
  const activeProviders = state.providers.filter((provider) => !provider.removedAt);
  const empty = activeProviders.length + state.items.length + state.appointments.length + state.visits.length === 0;
  const upcomingVisits = state.visits
    .filter((visit) => (visit.status === 'scheduled' || visit.status === 'awaiting') && +new Date(visit.end) >= Date.now() - 60 * 60_000)
    .sort((a, b) => +new Date(a.start) - +new Date(b.start))
    .slice(0, 3);
  const bookedAppointments = state.appointments.slice(0, 3);
  return (
    <div className="stack-lg" data-testid="own-home">
      <HomeTopBar />
      <section className="card hero stack" style={{ gap: 10 }}>
        <div className="split">
          <div>
            <p className="kicker" style={{ color: '#d7ecdf', marginBottom: 2 }}>
              {greeting()}
            </p>
            <h1 className="page-title" style={{ margin: 0 }}>{name || 'Your home'}</h1>
            <p className="lede" style={{ margin: '2px 0 0', fontSize: 14 }}>
              {address || 'Notes, visits, and access in one place.'}
            </p>
          </div>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setTodayOpen((value) => !value)}>
            {todayOpen ? 'Hide today' : 'Show today'}
          </button>
        </div>
        {phone ? (
          <p className="lede" style={{ margin: 0, fontSize: 13 }}>
            <a className="tap-inline" href={telHref(phone)} data-testid="customer-phone-display">{phone}</a>
            {' · '}
            <Link className="tap-inline" to="/settings" data-testid="customer-phone-edit">Edit phone</Link>
            {' · '}
            <span data-testid="sync-status">{syncLabel}</span>
          </p>
        ) : (
          <p data-testid="sync-status" style={{ margin: 0, fontSize: 13, opacity: 0.85 }}>{syncLabel}</p>
        )}
        {syncPhase !== 'blocked' && syncWarning ? <p className="notice">{syncWarning}</p> : null}
        {syncPhase === 'blocked' && syncWarning === ADDRESS_OWNED_COPY ? (
          <button className="btn" type="button" onClick={leaveToSignIn}>{SIGN_IN_TO_JOIN_COPY}</button>
        ) : null}
        {syncPhase === 'blocked' && syncWarning === HOME_CLAIMED_COPY ? (
          <button className="btn" type="button" onClick={leaveToSignIn}>Sign in</button>
        ) : null}
        <div className="quick-actions">
          <button type="button" className="btn" style={{ background: '#F7F6F1', color: '#165B33' }} onClick={() => setBookingOpen(true)}>Book a visit</button>
          <Link to="/knowledge/new" className="btn btn-ghost">+ Note</Link>
          <Link to="/messages" className="btn btn-ghost">Message</Link>
          <Link to="/people" className="btn btn-ghost">People{activeProviders.length ? ` (${activeProviders.length})` : ''}</Link>
        </div>
        {joinCount > 0 ? <Link to="/join-requests" className="btn btn-ghost">Requests ({joinCount})</Link> : null}
      </section>
      <QuickSetupCard demo={false} />
      {visitsInProgress(state.visits).map((visit) => (
        <Link key={visit.id} to={`/visits/${visit.id}`} className="card card-link split" data-testid="live-visit-banner">
          <div>
            <strong>{providerById(visit.spId)?.name.split(' ')[0]} is here</strong>
            <div className="muted">{liveVisitLabel(visit)}</div>
          </div>
          <span className="hb-pill hb-pill-onsite">On Site</span>
        </Link>
      ))}
      {askForPhone ? (
        <section className="card stack" id="your-phone" data-testid="customer-phone-prompt">
          <h2 style={{ margin: 0 }}>Your phone</h2>
          <CustomerPhoneForm />
        </section>
      ) : null}
      {todayOpen ? (
        empty ? (
          <section className="card stack" data-testid="empty-home">
            <h2 style={{ margin: 0 }}>Nothing here yet</h2>
            <p className="muted">Nothing saved yet. Sample data stays in the demo.</p>
            <div className="cluster">
              <Link className="btn" to="/providers/new">Add a provider</Link>
              <Link className="btn btn-soft" to={MY_HOME_PATH} data-testid="open-my-home">{OPEN_MY_HOME_LABEL}</Link>
              <Link className="btn btn-ghost" to="/schedule">Schedule</Link>
            </div>
          </section>
        ) : (
          <section className="grid-2">
            <div className="card stack">
              <div className="split">
                <h2 style={{ margin: 0 }}>Coming up</h2>
                <Link to="/schedule" className="hb-pill">Schedule ›</Link>
              </div>
              {upcomingVisits.length === 0 && bookedAppointments.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>Nothing scheduled. Tap Book a visit to add one.</p>
              ) : null}
              {upcomingVisits.map((visit) => (
                <Link key={visit.id} to={`/visits/${visit.id}`} className="v3-tree-row">
                  <span>
                    <strong>{providerById(visit.spId)?.name ?? visit.title ?? 'Visit'}</strong>
                    <span className="muted" style={{ display: 'block', fontSize: 13 }}>{formatRange(visit.start, visit.end)}</span>
                  </span>
                  <span className={`hb-pill${visit.status === 'awaiting' ? ' hb-pill-warn' : ''}`}>
                    {visit.status === 'awaiting' ? 'Awaiting' : 'Scheduled'}
                  </span>
                </Link>
              ))}
              {bookedAppointments.map((appointment) => (
                <Link key={appointment.id} to="/schedule" className="v3-tree-row">
                  <span>
                    <strong>{appointment.title}</strong>
                    <span className="muted" style={{ display: 'block', fontSize: 13 }}>{appointment.date} · {appointment.startTime}</span>
                  </span>
                  <span className={`hb-pill${appointment.confirmStatus === 'awaiting' ? ' hb-pill-warn' : ''}`}>
                    {appointment.confirmStatus === 'awaiting' ? 'Awaiting' : 'Scheduled'}
                  </span>
                </Link>
              ))}
            </div>
            <FixQueue />
          </section>
        )
      ) : null}
      <HouseHome embedded />
      <PrivacyNote />
      {bookingOpen ? <BookVisitModal onClose={() => setBookingOpen(false)} /> : null}
    </div>
  );
}

function DemoHome() {
  return <HouseHome />;
}
