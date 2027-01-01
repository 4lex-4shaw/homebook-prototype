import { useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { KbCard, VisitSummary } from '../components/blocks';
import { SuggestKbNote } from '../components/KbSuggestions';
import { ProviderTasks } from '../components/ProviderTasks';
import { VoiceNoteList } from '../components/VoiceNotes';
import { DayMap } from '../components/MapView';
import { PageHeader } from '../components/ui';
import { HOME_CLIENT_ID, clientById, clients, providerById } from '../data/load';
import { householdClient } from '../lib/household';
import { CalendarPage } from './calendar';
import { googleMapsDirUrl } from '../lib/links';
import { splitPacketForProvider } from '../lib/packet';
import { dayLegs } from '../lib/schedule';
import { useStore } from '../lib/store';
import { useHousehold } from '../lib/householdContext';
import { addDays, formatTime, money, sameDay, startOfDay } from '../lib/time';
import { URBAN_KMH } from '../lib/travel';
import { kindLabel } from '../lib/types';
import { IssueSheet } from '../components/IssueSheet';
import { liveVisitLabel } from '../lib/visitLive';
import { visitsOnDay } from '../lib/recurrence';
import { HomeTopBar, ScreenHeader } from '../components/V3Header';
import { RoleHomes } from '../components/RoleHomes';
import { readMeta } from '../lib/householdCache';
import { useProviderSchedule } from '../lib/useProviderSchedule';
import { listAccountHomes } from '../lib/account';
import { formatRange } from '../lib/time';
import { PasskeyPromptCard } from '../components/PasskeyPromptCard';

export function SpGate({ children }: { children: ReactNode }) {
  const { state } = useStore();
  const { demo } = useHousehold();
  if (state.persona !== 'provider') return <Navigate to="/" replace />;
  if (!demo && !state.activeSpId && !readMeta()?.unattached) return <Navigate to="/" replace />;
  return children;
}

function UnattachedProviderToday() {
  return (
    <div className="stack-lg" data-testid="unattached-provider">
      <HomeTopBar />
      <PasskeyPromptCard />
      <section className="card stack">
        <h1 className="page-title">Today</h1>
        <p className="lede">Ask a homeowner to invite this account. Their home opens after you accept.</p>
        <Link className="btn" to="/sp/profile">Your provider profile and QR</Link>
        <Link className="btn btn-ghost" to="/invite-person">Invite someone</Link>
      </section>
      <RoleHomes side="provider" />
    </div>
  );
}

export function SpToday() {
  const { state } = useStore();
  const { name, address, openAccountHome } = useHousehold();
  const { jobs } = useProviderSchedule();
  const provider = providerById(state.activeSpId);
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [flagOpen, setFlagOpen] = useState(false);
  if (!provider) return <UnattachedProviderToday />;
  const visits = visitsOnDay(
    state.visits.filter((visit) => visit.spId === provider.id && visit.status !== 'cancelled' && visit.status !== 'completed' && !visit.checkedOutAt),
    day,
  );
  const legs = dayLegs(visits, clients);
  const points = visits.flatMap((visit) => {
    const client = clientById(visit.clientId) ?? { name: name || 'This home', address: address || 'Address on the home', neighborhood: '', lat: 0, lng: 0 };
    if (!client.lat || !client.lng) return [];
    const arrivesTight = legs.some((leg) => leg.toId === visit.id && leg.conflict);
    return {
      id: visit.id,
      lat: client.lat,
      lng: client.lng,
      title: `${client.name} · ${formatTime(visit.start)}`,
      address: `${client.address}, ${client.neighborhood}`,
      conflict: arrivesTight,
    };
  });
  const route = googleMapsDirUrl(points);
  return (
    <div className="stack-lg">
      <HomeTopBar />
      <PasskeyPromptCard />
      <PageHeader
        kicker={kindLabel(provider.kind)}
        title={dayLabel(day)}
        lede={`${provider.name} · ${visits.length} stop${visits.length === 1 ? '' : 's'}.`}
      >
        <button type="button" className="btn btn-small btn-ghost" onClick={() => setDay((current) => addDays(current, -1))}>
          Previous day
        </button>
        <button type="button" className="btn btn-small" onClick={() => setDay(startOfDay(new Date()))}>
          Today
        </button>
        <button type="button" className="btn btn-small btn-ghost" onClick={() => setDay((current) => addDays(current, 1))}>
          Next day
        </button>
      </PageHeader>
      {!provider.active ? <div className="notice">Sam is a past provider. This is a historical day, not a live route.</div> : null}
      {visits[0] ? (
        <section className="card hero" data-testid="helper-hero">
          <p className="kicker" style={{ color: '#d7ecdf' }}>Next stop</p>
          <h2 style={{ margin: 0 }}>{clientById(visits[0].clientId)?.name ?? name ?? 'This home'}</h2>
          <p className="lede">{formatTime(visits[0].start)} · {clientById(visits[0].clientId)?.address ?? address}</p>
          <div className="cluster" style={{ marginTop: 12 }}>
            <a className="btn" href={googleMapsDirUrl([{ lat: clientById(visits[0].clientId)?.lat ?? 0, lng: clientById(visits[0].clientId)?.lng ?? 0, address: clientById(visits[0].clientId)?.address ?? address }])} target="_blank" rel="noreferrer">Open Maps</a>
            <Link className="btn btn-ghost" to={`/visits/${visits[0].id}`}>I’ve arrived</Link>
            <Link className="btn btn-ghost" to={`/sp/clients/${visits[0].clientId}`}>
              {clientById(visits[0].clientId)?.shortName ? `${clientById(visits[0].clientId)!.shortName}’s home` : 'Home file'}
            </Link>
            <Link className="btn btn-ghost" to="/emergency">Emergency</Link>
          </div>
        </section>
      ) : null}
      <div className="cluster" data-testid="helper-flags">
        <button type="button" className="btn btn-ghost" onClick={() => setFlagOpen(true)}>Report issue</button>
        <Link className="btn btn-ghost" to="/invite-person">Invite someone</Link>
      </div>
      {flagOpen ? <IssueSheet visitId={visits[0]?.id} onClose={() => setFlagOpen(false)} /> : null}
      <ProviderTasks provider={provider} />
      {jobs.filter((job) => !job.currentHome && sameDay(job.start, day)).length ? (
        <section className="card stack" data-testid="cross-home-today">
          <strong>Other homes today</strong>
          {jobs.filter((job) => !job.currentHome && sameDay(job.start, day)).map((job) => (
            <button
              key={job.id}
              type="button"
              className="card card-link job"
              onClick={() => {
                void listAccountHomes().then((homes) => {
                  const home = homes.find((row) => row.id === job.homeId && row.role === 'provider');
                  if (home) return openAccountHome(home);
                  return undefined;
                });
              }}
            >
              <span>
                <strong>{formatTime(job.start)}–{formatTime(job.end)} · {job.homeName}</strong>
                <span className="muted" style={{ display: 'block' }}>{job.title} · {job.homeAddress || 'Open this home'}</span>
              </span>
            </button>
          ))}
        </section>
      ) : null}
      <div className="day-layout">
        <div className="stack">
          {visits.length === 0 ? <p className="empty">No stops this day. Try another day, or open the week.</p> : null}
          {visits.map((visit, index) => {
            const client = clientById(visit.clientId) ?? { name: name || 'This home', address: address || 'Address on the home', neighborhood: '', lat: 0, lng: 0 };
            const leg = legs.find((row) => row.toId === visit.id);
            return (
              <div key={visit.occurrenceKey} className="stack">
                {leg ? <div className={leg.conflict ? 'leg leg-bad' : 'leg'}>{leg.summary}</div> : null}
                <Link to={`/visits/${visit.id}`} className="card card-link job">
                  <span className={leg?.conflict ? 'job-num bad' : 'job-num'}>{index + 1}</span>
                  <span>
                    <strong>
                      {formatTime(visit.start)}–{formatTime(visit.end)} · {client.name}
                    </strong>
                    <span className="muted" style={{ display: 'block' }}>
                      {client.address} · {client.neighborhood} · {money(visit.amount)} · {liveVisitLabel(visit)}
                    </span>
                  </span>
                </Link>
              </div>
            );
          })}
          {points.length ? (
            <a className="btn" href={route} target="_blank" rel="noreferrer">
              Open route in Google Maps
            </a>
          ) : null}
        </div>
        <div className="card map-card stack">
          <DayMap points={points} />
          <p className="faint" style={{ margin: 0 }}>
            Map tiles © OpenStreetMap. Travel is a straight-line estimate at {URBAN_KMH} km/h, plus 5 minutes to get in the building. It is not live traffic.
          </p>
        </div>
      </div>
    </div>
  );
}

function dayLabel(day: Date) {
  const today = startOfDay(new Date());
  const diff = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  const pretty = day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  if (diff === 0) return `Today · ${pretty}`;
  if (diff === 1) return `Tomorrow · ${pretty}`;
  if (diff === -1) return `Yesterday · ${pretty}`;
  return pretty;
}

export function SpSchedule() {
  const { state } = useStore();
  const { openAccountHome } = useHousehold();
  const { jobs } = useProviderSchedule();
  const provider = providerById(state.activeSpId);
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(startOfDay(new Date()), index)), []);
  if (!provider) {
    return (
      <div className="stack-lg">
        <HomeTopBar />
        <PageHeader kicker="Week" title="Schedule" lede="Ask a homeowner to invite this account. Their home opens after you accept." />
      </div>
    );
  }
  return (
    <div className="stack-lg">
      <HomeTopBar />
      <CalendarPage providerId={provider.id} />
      {jobs.length ? (
        <section className="stack" data-testid="cross-home-schedule">
          <strong>All homes</strong>
          {jobs.map((job) => (
            <button
              key={job.id}
              type="button"
              className="card card-link split"
              onClick={() => {
                if (job.currentHome) return;
                void listAccountHomes().then((homes) => {
                  const home = homes.find((row) => row.id === job.homeId && row.role === 'provider');
                  if (home) return openAccountHome(home);
                  return undefined;
                });
              }}
            >
              <span>
                <strong>{job.homeName}</strong>
                <div className="muted">{formatRange(job.start, job.end)} · {job.title}</div>
              </span>
              <span className="hb-pill">{job.currentHome ? 'This home' : 'Open home'}</span>
            </button>
          ))}
        </section>
      ) : null}
      <div className="week" tabIndex={0} aria-label="Next seven days">
        {days.map((day) => {
          const visits = visitsOnDay(
            state.visits.filter((visit) => visit.spId === provider.id && visit.status !== 'cancelled'),
            day,
          );
          const conflict = dayLegs(visits, clients).some((leg) => leg.conflict);
          return (
            <section key={day.toISOString()} className="day-col" style={conflict ? { borderColor: '#e4b7b0' } : undefined}>
              <strong>{day.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' })}</strong>
              {conflict ? <span className="chip">Travel conflict</span> : null}
              {visits.length === 0 ? <span className="faint">Open</span> : null}
              {visits.map((visit) => {
                const client = clientById(visit.clientId);
                return (
                  <Link key={visit.occurrenceKey} to={`/visits/${visit.id}`} className="slot">
                    <div>{formatTime(visit.start)}</div>
                    <div className="faint">{client?.shortName} · {liveVisitLabel(visit)}</div>
                  </Link>
                );
              })}
            </section>
          );
        })}
      </div>
      <Link to="/sp" className="btn btn-ghost">
        Today
      </Link>
    </div>
  );
}

export function SpClients() {
  const { state } = useStore();
  const { demo, name, address, phone } = useHousehold();
  if (!demo && !state.activeSpId) {
    return (
      <div className="stack-lg">
        <HomeTopBar />
        <PageHeader kicker="Homes" title="Homes" lede="Ask a homeowner to invite this account. Their home opens after you accept." />
        <p className="empty">No client home is open.</p>
        <RoleHomes side="provider" />
      </div>
    );
  }
  const ids = demo
    ? [...new Set(state.visits.filter((visit) => visit.spId === state.activeSpId).map((visit) => visit.clientId))]
    : [HOME_CLIENT_ID];
  return (
    <div className="stack-lg">
      <HomeTopBar />
      <PageHeader kicker="Homes" title="Homes" lede={demo ? 'Alex has the full file. Other stops have an access note.' : 'Notes and visits for this home.'} />
      {ids.map((id) => {
        const client = clientById(id) ?? (!demo && id === HOME_CLIENT_ID ? householdClient({ id, name, address, phone }) : undefined);
        if (!client) return null;
        const count = state.visits.filter((visit) => visit.spId === state.activeSpId && visit.clientId === id).length;
        return (
          <Link key={id} to={`/sp/clients/${id}`} className="card card-link">
            <strong>{client.name}</strong>
            <div className="muted">
              {demo ? `${client.neighborhood} · ${count} visits in the demo` : client.address}
            </div>
          </Link>
        );
      })}
    </div>
  );
}

export function SpClient() {
  const { clientId = '' } = useParams();
  const { state } = useStore();
  const { demo, name, address, phone } = useHousehold();
  const provider = providerById(state.activeSpId);
  const client = clientById(clientId) ?? (!demo && clientId === HOME_CLIENT_ID ? householdClient({ id: clientId, name, address, phone }) : undefined);
  if (!provider || !client) return <PageHeader title="That client isn’t on this route" />;
  const packet = client.fullKnowledgeBase ? splitPacketForProvider(state.items, provider) : null;
  const visits = state.visits
    .filter((visit) => visit.spId === provider.id && visit.clientId === client.id)
    .sort((a, b) => +new Date(a.start) - +new Date(b.start));
  return (
    <div className="stack-lg">
      <HomeTopBar />
      <PageHeader
        kicker={client.neighborhood}
        title={client.name}
        lede={`${client.address}, ${client.cityLine}`}
        back={{ to: '/sp/homes', label: 'Homes' }}
      />
      <a className="btn" href={googleMapsDirUrl([client])} target="_blank" rel="noreferrer">
        Open in Google Maps
      </a>
      {packet ? (
        <section className="stack">
          <h2 style={{ margin: 0 }}>Packet for this visit</h2>
          <p className="muted">
            {packet.specific.length} {kindLabel(provider.kind).toLowerCase()} notes and {packet.universal.length} for every provider.
          </p>
          {[...packet.specific, ...packet.universal].map((item) => (
            <KbCard key={item.id} item={item} />
          ))}
          <SuggestKbNote clientId={client.id} />
        </section>
      ) : (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Access note</h2>
          <p>{client.accessNote}</p>
          <p className="muted">A full household file is in the demo for Alex Chen.</p>
        </div>
      )}
      {client.fullKnowledgeBase ? (
        <section className="stack">
          <h2 style={{ margin: 0 }}>Voice notes from {client.shortName}</h2>
          <VoiceNoteList notes={state.voiceNotes.filter((note) => note.spId === provider.id)} />
        </section>
      ) : null}
      <section className="stack">
        <h2 style={{ margin: 0 }}>Visits</h2>
        {visits.map((visit) => (
          <VisitSummary key={visit.id} visit={visit} />
        ))}
      </section>
    </div>
  );
}

export function SpPayments() {
  const { state, replaceState } = useStore();
  const { demo, name } = useHousehold();
  const provider = providerById(state.activeSpId);
  const invoices = (state.invoices ?? []).filter((row) => !state.activeSpId || row.spId === state.activeSpId);
  const paid = invoices.filter((row) => row.status === 'paid');
  const drafts = invoices.filter((row) => row.status === 'draft');
  const venmo = demo ? 'maria-clean' : (provider?.venmo || '');
  const zelle = demo ? '' : (provider?.zelle || '');
  return (
    <div className="v3-flow provider-wallet">
      <HomeTopBar />
      <ScreenHeader title="Provider Wallet" sub={provider ? `${provider.name} · ${provider.service || provider.kind}` : 'Provider'} right={<span className="hb-pill hb-pill-dark">Provider</span>} />
      <div className="hb-card-forest provider-handles">
        <div className="wallet-kicker">PAYOUT HANDLES ON INVOICES</div>
        <div className="hb-mono provider-venmo">Venmo: {venmo ? `@${venmo.replace(/^@/, '')}` : '—'}</div>
        <div className="hb-mono provider-zelle">Zelle: {zelle || '—'}</div>
      </div>
      <p className="wallet-section">AWAITING YOUR CONFIRMATION</p>
      {paid.length === 0 ? <p className="empty">No payments waiting for confirmation.</p> : paid.map((invoice) => (
        <div key={invoice.id} className="hb-card-sage provider-await">
          <div className="split">
            <strong>{name || 'Home'} · {invoice.lines.reduce((sum, line) => sum + line.amount, 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</strong>
            <span className="hb-pill">Marked paid</span>
          </div>
          <button
            className="btn btn-block"
            type="button"
            onClick={() => {
              const next = { ...invoice, status: 'confirmed' as const, updatedAt: new Date().toISOString() };
              replaceState({
                ...state,
                invoices: (state.invoices ?? []).map((row) => row.id === invoice.id ? next : row),
              });
            }}
          >
            ✓ Confirm Payment Received
          </button>
        </div>
      ))}
      <p className="wallet-section">HELD DRAFTS ({drafts.length})</p>
      {drafts.length === 0 ? <p className="empty">No draft invoices.</p> : drafts.map((invoice) => (
        <Link key={invoice.id} to="/invoice-draft" className="card card-link split provider-draft">
          <div>
            <strong>{name || 'Home'}</strong>
            <div className="muted">{invoice.lines.length} lines held in draft · {invoice.lines.reduce((sum, line) => sum + line.amount, 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</div>
          </div>
          <span className="hb-pill hb-pill-warn">Open ›</span>
        </Link>
      ))}
      {!demo && (state.payRecords ?? []).filter((row) => row.spId === state.activeSpId).length ? (
        <section className="stack" data-testid="pay-history">
          <h2 style={{ margin: 0 }}>History</h2>
          {(state.payRecords ?? []).filter((row) => row.spId === state.activeSpId).map((row) => (
            <div key={row.id} className="card split">
              <span>{row.memo}</span>
              <span>{money(row.amount)} · {row.status === 'paid' ? 'Paid' : 'Open'}</span>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
