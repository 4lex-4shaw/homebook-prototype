import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { alex, providerById } from '../data/load';
import { profileForPush, showCustomerPhonePrompt } from '../lib/customerPhone';
import { knownAccountPhone, persistAccountPhone, readSignupPhone, signupPhoneProblem } from '../lib/signupPhone';
import { useHousehold } from '../lib/householdContext';
import { telHref } from '../lib/providers';
import { CustomerPhoneForm } from './onboarding';
import { countHomePhotos, splitPacket, themesFor } from '../lib/packet';
import { MY_HOME_PATH, OPEN_MY_HOME_LABEL } from '../lib/myHome';
import { HomeTopBar } from '../components/V3Header';
import { useStore } from '../lib/store';
import { formatRange, greeting } from '../lib/time';
import { CATEGORIES, kindLabel } from '../lib/types';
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
import { RestockQueue } from '../components/RestockQueue';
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
  const empty = state.providers.length + state.items.length + state.appointments.length + state.visits.length === 0;
  const upcomingVisits = state.visits
    .filter((visit) => visit.status === 'scheduled' && +new Date(visit.end) >= Date.now() - 60 * 60_000)
    .sort((a, b) => +new Date(a.start) - +new Date(b.start))
    .slice(0, 3);
  const waitingVisits = state.visits.filter((visit) => visit.status === 'awaiting');
  const bookedAppointments = state.appointments.filter((appointment) => appointment.confirmStatus !== 'awaiting');
  const waitingAppointments = state.appointments.filter((appointment) => appointment.confirmStatus === 'awaiting');
  return (
    <div className="stack-lg" data-testid="own-home">
      <HomeTopBar />
      <section className="card hero">
        <p className="kicker" style={{ color: '#d7ecdf' }}>
          {greeting()}
        </p>
        <h1 className="page-title">{name || 'Your home'}</h1>
        <p className="lede">{address || 'Add a person, a note, or a visit.'}</p>
        {phone ? (
          <p className="lede">
            <a className="tap-inline" href={telHref(phone)} data-testid="customer-phone-display">{phone}</a>
            {' · '}
            <Link className="tap-inline" to="/settings" data-testid="customer-phone-edit">Edit phone</Link>
          </p>
        ) : null}
        <p data-testid="sync-status">{syncLabel}</p>
        {syncPhase !== 'blocked' && syncWarning ? <p className="notice">{syncWarning}</p> : null}
        {syncPhase === 'blocked' && syncWarning === ADDRESS_OWNED_COPY ? (
          <button className="btn" type="button" onClick={leaveToSignIn}>{SIGN_IN_TO_JOIN_COPY}</button>
        ) : null}
        {syncPhase === 'blocked' && syncWarning === HOME_CLAIMED_COPY ? (
          <button className="btn" type="button" onClick={leaveToSignIn}>Sign in</button>
        ) : null}
        <div className="quick-actions" style={{ marginTop: 14 }}>
          <Link to="/messages" className="btn" style={{ background: '#F7F6F1', color: '#165B33' }}>Message</Link>
          <Link to="/knowledge/new" className="btn btn-ghost">Note</Link>
          <Link to="/people" className="btn btn-ghost">Book a visit</Link>
        </div>
        {joinCount > 0 ? <Link to="/join-requests" className="btn btn-ghost">Requests ({joinCount})</Link> : null}
      </section>
      <QuickSetupCard demo={false} />
      {visitsInProgress(state.visits).map((visit) => (
        <Link key={visit.id} to={`/visits/${visit.id}`} className="card card-link" data-testid="live-visit-banner">
          <strong>{providerById(visit.spId)?.name.split(' ')[0]} is here</strong>
          <div className="muted">{liveVisitLabel(visit)}</div>
        </Link>
      ))}
      <RestockQueue />
      {askForPhone ? (
        <section className="card stack" id="your-phone" data-testid="customer-phone-prompt">
          <h2 style={{ margin: 0 }}>Your phone</h2>
          <CustomerPhoneForm />
        </section>
      ) : null}
      <section className="card stack">
        <h2 style={{ margin: 0 }}>My home</h2>
        <p className="muted" style={{ margin: 0 }}>
          Keep door codes, photos, and spoken instructions here, then choose which providers should follow each one.
        </p>
        <Link className="btn" to={MY_HOME_PATH} data-testid="open-my-home">{OPEN_MY_HOME_LABEL}</Link>
        <Link className="btn btn-ghost" to="/emergency">Emergency</Link>
      </section>
      {empty ? (
        <section className="card stack" data-testid="empty-home">
          <h2 style={{ margin: 0 }}>Nothing here yet</h2>
          <p className="muted">Nothing saved yet. Sample data stays in the demo.</p>
          <div className="cluster">
            <Link className="btn" to="/providers/new">Add a provider</Link>
            <Link className="btn btn-soft" to={MY_HOME_PATH} data-testid="open-my-home">My home</Link>
            <Link className="btn btn-ghost" to="/schedule">Add a visit</Link>
          </div>
        </section>
      ) : (
        <section className="grid-2">
          <div className="stack">
            <h2 style={{ margin: 0 }}>People</h2>
            {state.providers.length === 0 ? <p className="muted">No providers yet.</p> : null}
            {state.providers.filter((provider) => !provider.removedAt).slice(0, 4).map((provider) => (
              <Link key={provider.id} to={`/providers/${provider.id}`} className="card card-link">
                <strong>{provider.name}</strong>
                <div className="muted">{provider.service}</div>
              </Link>
            ))}
          </div>
          <div className="stack">
            <h2 style={{ margin: 0 }}>Coming up</h2>
            {upcomingVisits.length === 0 && bookedAppointments.length === 0 && waitingVisits.length === 0 && waitingAppointments.length === 0 ? <p className="muted">Nothing scheduled.</p> : null}
            {waitingVisits.map((visit) => (
              <Link key={visit.id} to={`/visits/${visit.id}`} className="card card-link">
                <strong>{formatRange(visit.start, visit.end)}</strong>
                <div className="muted">Waiting on confirmation · {providerById(visit.spId)?.name}</div>
              </Link>
            ))}
            {waitingAppointments.slice(0, 3).map((appointment) => (
              <Link key={appointment.id} to="/calendar" className="card card-link">
                <strong>{appointment.title}</strong>
                <div className="muted">Waiting on confirmation · {appointment.date} · {appointment.startTime}</div>
              </Link>
            ))}
            {upcomingVisits.map((visit) => (
              <Link key={visit.id} to={`/visits/${visit.id}`} className="card card-link">
                <strong>{formatRange(visit.start, visit.end)}</strong>
                <div className="muted">{providerById(visit.spId)?.name}</div>
              </Link>
            ))}
            {bookedAppointments.slice(0, 3).map((appointment) => (
              <Link key={appointment.id} to="/calendar" className="card card-link">
                <strong>{appointment.title}</strong>
                <div className="muted">{appointment.date} · {appointment.startTime}</div>
              </Link>
            ))}
            <p className="muted">{state.items.length === 1 ? '1 note' : `${state.items.length} notes`}</p>
          </div>
        </section>
      )}
      <PrivacyNote />
    </div>
  );
}

function DemoHome() {
  const { state, setPersona } = useStore();
  const navigate = useNavigate();
  const upcoming = state.visits
    .filter((visit) => visit.clientId === alex.id && visit.status === 'scheduled' && +new Date(visit.end) >= Date.now() - 60 * 60_000)
    .sort((a, b) => +new Date(a.start) - +new Date(b.start))
    .slice(0, 3);
  const dog = splitPacket(state.items, 'dog_walker');
  const themes = themesFor(state.visits, 'sp-maria');
  return (
    <div className="stack-lg">
      <HomeTopBar />
      <section className="card hero">
        <p className="kicker" style={{ color: '#d7ecdf' }}>
          {greeting()}
        </p>
        <h1 className="page-title">Alex, the house remembers.</h1>
        <p className="lede">
          {alex.address}, {alex.neighborhood}. A note for one cleaner or walker stays for the next.
        </p>
        <div className="quick-actions" style={{ marginTop: 14 }}>
          <Link to="/messages" className="btn" style={{ background: '#F7F6F1', color: '#165B33' }}>Message</Link>
          <Link to="/knowledge/new" className="btn btn-ghost">Note</Link>
          <Link to="/people" className="btn btn-ghost">Book a visit</Link>
        </div>
      </section>
      <QuickSetupCard demo />
      {visitsInProgress(state.visits.filter((visit) => visit.clientId === alex.id)).map((visit) => (
        <Link key={visit.id} to={`/visits/${visit.id}`} className="card card-link" data-testid="live-visit-banner">
          <strong>{providerById(visit.spId)?.name.split(' ')[0]} is here</strong>
          <div className="muted">{liveVisitLabel(visit)}</div>
        </Link>
      ))}
      <RestockQueue />
      <section className="grid-2">
        <div className="stack">
          <h2 style={{ margin: 0 }}>Coming up</h2>
          {upcoming.length === 0 ? <p className="muted">Nothing on the calendar. Book Maria, Jordan, or Lena.</p> : null}
          {upcoming.map((visit) => {
            const provider = providerById(visit.spId);
            return (
              <Link key={visit.id} to={`/visits/${visit.id}`} className="card card-link">
                <strong>{formatRange(visit.start, visit.end)}</strong>
                <div className="muted">
                  {provider?.name} · {provider?.service}
                </div>
              </Link>
            );
          })}
          <Link to="/schedule" className="btn btn-ghost">
            Schedule
          </Link>
        </div>
        <div className="card stack">
          <h2 style={{ margin: 0 }}>The house file</h2>
          <p className="muted" style={{ margin: 0 }}>
            {state.items.length} notes · {countHomePhotos(state)} photos
          </p>
          <div className="cluster">
            {CATEGORIES.filter((category) =>
              ['apartment_access', 'pets', 'laundry', 'kitchen', 'plants', 'piano'].includes(category.id),
            ).map((category) => (
              <Link key={category.id} to={`${MY_HOME_PATH}?category=${category.id}`} className={`chip cat-${category.id}`}>
                {category.label}
              </Link>
            ))}
          </div>
          <Link to={MY_HOME_PATH} className="btn btn-soft" data-testid="open-my-home">
            Open my home
          </Link>
          <Link to="/emergency" className="btn btn-ghost">Emergency</Link>
        </div>
      </section>
      <section className="grid-cards">
        <div className="card stack">
          <h2 style={{ margin: 0 }}>What a new dog walker receives</h2>
          <p className="muted">
            {dog.specific.length} dog notes, including ones first written to Sam, plus {dog.universal.length} that every provider gets.
          </p>
          <Link to="/packet/dog_walker" className="btn">
            Open the dog-walker packet
          </Link>
        </div>
        <div className="card stack">
          <h2 style={{ margin: 0 }}>Feedback, in themes</h2>
          <p className="muted" style={{ margin: 0 }}>
            {themes.length
              ? themes
                  .slice(0, 2)
                  .map((theme) => `${theme.theme} · ${theme.count}×`)
                  .join(' · ')
              : 'No themes yet'}{' '}
            from Maria’s visits.
          </p>
          <Link to="/providers/sp-maria" className="btn btn-ghost">
            See Maria’s timeline
          </Link>
        </div>
      </section>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Try the demo</h2>
        <div className="stack">
          <Link to="/voice/sp-maria">Leave Maria a voice note.</Link>
          <Link to="/knowledge/kb-laundry">See why Jordan never gets the laundry note.</Link>
          <Link to="/knowledge/kb-quiet">Quiet hours go to everyone.</Link>
          <Link to="/messages/thread-jordan?message=msg-jordan-4">File the note in Jordan’s thread.</Link>
          <Link to="/book/sp-maria">Book Maria.</Link>
          <button
            type="button"
            className="btn btn-soft"
            onClick={() => {
              setPersona('provider', 'sp-jordan');
              navigate('/sp');
            }}
          >
            See Jordan’s day on the map
          </button>
        </div>
        <p className="faint" style={{ margin: 0 }}>
          {['sp-maria', 'sp-jordan', 'sp-sam', 'sp-lena'].map((id) => providerById(id)?.name).filter(Boolean).join(', ')}. Switch persona is in the header. {kindLabel('cleaner')} is Maria.
        </p>
      </section>
    </div>
  );
}
