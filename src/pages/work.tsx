import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { KbCard, PaymentBox, VisitSummary } from '../components/blocks';
import { SuggestKbNote } from '../components/KbSuggestions';
import { VoiceNoteList } from '../components/VoiceNotes';
import { DayMap } from '../components/MapView';
import { PageHeader } from '../components/ui';
import { HOME_CLIENT_ID, clientById, clients, providerById } from '../data/load';
import { householdClient } from '../lib/household';
import { CalendarPage } from './calendar';
import { googleMapsDirUrl } from '../lib/links';
import { splitPacket } from '../lib/packet';
import { dayLegs } from '../lib/schedule';
import { useStore } from '../lib/store';
import { useHousehold } from '../lib/householdContext';
import { addDays, formatRange, formatTime, money, sameDay, startOfDay } from '../lib/time';
import { URBAN_KMH } from '../lib/travel';
import { kindLabel, type IssueKind } from '../lib/types';
import { RestockSheet } from '../components/RestockSheet';
import { ReimbursePanel } from '../components/ReimbursePanel';
import { PayHandoff } from '../components/PayHandoff';
import { currentVisitLock } from '../components/VaultPanel';
import { helperSeesVault } from '../lib/permissions';
import { liveVisitLabel } from '../lib/visitLive';
import { ScreenHeader } from '../components/V3Header';

export function SpGate({ children }: { children: ReactNode }) {
  const { state } = useStore();
  const { demo } = useHousehold();
  if (state.persona !== 'provider') return <Navigate to="/" replace />;
  if (!demo && !state.activeSpId) return <Navigate to="/" replace />;
  return children;
}

function usePhoneLayout(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia('(max-width: 800px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 800px)');
    const apply = () => setPhone(media.matches);
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);
  return phone;
}

export function SpToday() {
  const { state } = useStore();
  const { name, address } = useHousehold();
  const provider = providerById(state.activeSpId);
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [flagKind, setFlagKind] = useState<IssueKind | null>(null);
  if (!provider) return <PageHeader title="Pick a provider" />;
  const visits = state.visits
    .filter((visit) => visit.spId === provider.id && visit.status !== 'cancelled' && visit.status !== 'completed' && !visit.checkedOutAt && sameDay(visit.start, day))
    .sort((a, b) => +new Date(a.start) - +new Date(b.start));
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
            <Link className="btn btn-ghost" to="/house" data-testid="open-my-home">My home</Link>
            <Link className="btn btn-ghost" to="/emergency">Emergency</Link>
          </div>
        </section>
      ) : null}
      <div className="cluster" data-testid="helper-flags">
        <button type="button" className="btn btn-soft" onClick={() => setFlagKind('restock')}>Running low</button>
        <button type="button" className="btn btn-ghost" onClick={() => setFlagKind('issue')}>Report issue</button>
      </div>
      {flagKind ? <RestockSheet visitId={visits[0]?.id} initialKind={flagKind} onClose={() => setFlagKind(null)} /> : null}
      <div className="day-layout">
        <div className="stack">
          {visits.length === 0 ? <p className="empty">No stops this day. Try another day, or open the week.</p> : null}
          {visits.map((visit, index) => {
            const client = clientById(visit.clientId) ?? { name: name || 'This home', address: address || 'Address on the home', neighborhood: '', lat: 0, lng: 0 };
            const leg = legs.find((row) => row.toId === visit.id);
            return (
              <div key={visit.id} className="stack">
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
  const phone = usePhoneLayout();
  const provider = providerById(state.activeSpId);
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(startOfDay(new Date()), index)), []);
  if (!provider) return null;
  return (
    <div className="stack-lg">
      <PageHeader kicker="Week" title={`${provider.name.split(' ')[0]}’s next seven days`} lede="A red edge means the gap between stops doesn’t fit." />
      {phone ? null : <CalendarPage providerId={provider.id} />}
      <div className="week" tabIndex={0} aria-label="Next seven days">
        {days.map((day) => {
          const visits = state.visits
            .filter((visit) => visit.spId === provider.id && visit.status !== 'cancelled' && sameDay(visit.start, day))
            .sort((a, b) => +new Date(a.start) - +new Date(b.start));
          const conflict = dayLegs(visits, clients).some((leg) => leg.conflict);
          return (
            <section key={day.toISOString()} className="day-col" style={conflict ? { borderColor: '#e4b7b0' } : undefined}>
              <strong>{day.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' })}</strong>
              {conflict ? <span className="chip">Travel conflict</span> : null}
              {visits.length === 0 ? <span className="faint">Open</span> : null}
              {visits.map((visit) => {
                const client = clientById(visit.clientId);
                return (
                  <Link key={visit.id} to={`/visits/${visit.id}`} className="slot">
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
  const ids = demo
    ? [...new Set(state.visits.filter((visit) => visit.spId === state.activeSpId).map((visit) => visit.clientId))]
    : [HOME_CLIENT_ID];
  return (
    <div className="stack-lg">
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
  const packet = client.fullKnowledgeBase ? splitPacket(state.items, provider.kind) : null;
  const windowOpen = helperSeesVault({
    helperId: state.activeSpId,
    visits: state.visits,
    clientId: client.id,
    visitWindowLock: currentVisitLock(),
  });
  const visits = state.visits
    .filter((visit) => visit.spId === provider.id && visit.clientId === client.id)
    .sort((a, b) => +new Date(a.start) - +new Date(b.start));
  return (
    <div className="stack-lg">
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
            !windowOpen && (item.category === 'apartment_access' || item.category === 'wifi') ? (
              <article key={item.id} className="card">
                <strong>{item.title}</strong>
                <p className="muted" style={{ margin: '6px 0 0' }}>Codes open 30 minutes before a visit.</p>
              </article>
            ) : (
              <KbCard key={item.id} item={item} />
            )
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
  const { state } = useStore();
  const provider = providerById(state.activeSpId);
  const visits = state.visits
    .filter((visit) => visit.spId === state.activeSpId && visit.status !== 'cancelled')
    .sort((a, b) => +new Date(a.start) - +new Date(b.start));
  const unpaid = visits.filter((visit) => visit.paymentStatus !== 'paid');
  const paid = visits.filter((visit) => visit.paymentStatus === 'paid');
  return (
    <div className="stack-lg">
      <ScreenHeader title="Provider Wallet" sub={provider ? `${provider.name} · Cleaner` : 'Provider'} right={<span className="hb-pill hb-pill-dark">Provider</span>} />
      <div className="hb-card-forest stack">
        <div style={{ fontSize: 11, color: '#C6E2D1' }}>PAYOUT HANDLES ON INVOICES</div>
        <div className="hb-mono" style={{ fontWeight: 800 }}>Venmo: @maria-clean</div>
        <div className="hb-mono" style={{ color: '#D6ECDF' }}>Zelle: maria@cleanpro.co</div>
      </div>
      <p className="kicker">AWAITING YOUR CONFIRMATION</p>
      <div className="card stack">
        <div className="split"><strong>Chelsea Apt 4B ·</strong><span className="hb-pill">Venmo</span></div>
        <div style={{ fontSize: 28, fontWeight: 800 }}>$387.01</div>
        <div className="muted">Alex marked paid via Venmo 2m ago</div>
        <button className="btn" type="button">✓ Confirm Payment Received</button>
      </div>
      <p className="kicker">HELD MULTI-SESSION DRAFTS (1)</p>
      <Link to="/invoice-draft" className="card card-link split">
        <div>
          <strong>Brooklyn Heights (Maya)</strong>
          <div className="muted">2 visits held in draft · $270.00</div>
        </div>
        <span className="hb-pill hb-pill-warn">Open ›</span>
      </Link>
      <ReimbursePanel />
      {(state.payRecords ?? []).filter((row) => row.spId === state.activeSpId).length ? (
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
      {provider ? (
        <PayHandoff
          handles={{ venmo: provider.venmo, zelle: provider.zelle, appleCash: provider.appleCash || provider.phone }}
          amount={unpaid[0]?.amount ?? 0}
          memo={`Homebook · ${provider.service}`}
          spId={provider.id}
          visitId={unpaid[0]?.id}
        />
      ) : null}
      <section className="stack">
        <h2 style={{ margin: 0 }}>Open</h2>
        {unpaid.map((visit) => (
          <div key={visit.id} className="stack">
            <div className="muted">{formatRange(visit.start, visit.end)} · {clientById(visit.clientId)?.name}</div>
            <PaymentBox visit={visit} />
          </div>
        ))}
        {unpaid.length === 0 ? <p className="empty">Nothing waiting on payment.</p> : null}
      </section>
      <section className="stack">
        <h2 style={{ margin: 0 }}>Paid</h2>
        {paid.map((visit) => (
          <div key={visit.id} className="card split">
            <span>
              {formatRange(visit.start, visit.end)} · {clientById(visit.clientId)?.shortName}
            </span>
            <span>{money(visit.amount)} · Paid</span>
          </div>
        ))}
      </section>
    </div>
  );
}
