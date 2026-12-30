import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useOverlayStep } from '../lib/useFlowStep';
import { PageHeader, useToast } from '../components/ui';
import { ALEX_ID, alex, clients, providerById } from '../data/load';
import { useHousehold } from '../lib/householdContext';
import { isListedProvider, telHref, tradeFromKind, tradeLabel } from '../lib/providers';
import { googleCalendarUrl } from '../lib/links';
import { instructionsFor } from '../lib/homeNotes';
import { messagePath, threadIdFor } from '../lib/inbox';
import { averageRating } from '../lib/packet';
import { describeSlot, slotsOnDay } from '../lib/schedule';
import { visitsWithBusySlots } from '../lib/providerIdentity';
import { useProviderBusySlots } from '../lib/useProviderBusySlots';
import { OwnerBusySlots } from '../components/OwnerBusySlots';
import { useStore } from '../lib/store';
import { addMinutes, formatRange, formatTime, money, upcomingDays, withTime } from '../lib/time';
import { kindLabel } from '../lib/types';
import { nextOccurrenceForProvider } from '../lib/recurrence';
import { MagicInviteSheet } from '../components/MagicInviteSheet';
import { CoOwnerPanel } from '../components/CoOwnerPanel';
import { HelperInvitesPanel } from '../components/HelperInvitesPanel';
import { HouseholdMembersSection } from '../components/HouseholdMembersSection';
import { readMagicInvites } from '../lib/magicInvite';
import { inviteContactKey, listOpenHelperInvites, providerHasAcceptedInvite, acceptedHelperKeys } from '../lib/helperInviteStatus';
import { DEMO_PROVIDER_PHOTOS, HomeTopBar, PhotoAvatar, ScreenHeader } from '../components/V3Header';
import { readMeta } from '../lib/householdCache';
import { canManageHomeProviders } from '../lib/roleView';
import { useHomeOwnerCount } from '../lib/useHomeOwnerCount';
import { useProviderAccess } from '../lib/useProviderAccess';
import { providerAccessLabel, providerNeedsReinvite } from '../lib/providerAccess';
import { inviteProviderNow } from '../lib/homeMessages';
import { AccessLookupNotice } from '../components/AccessLookupNotice';
import { createLiveMagicInvite } from '../lib/inviteRemote';
import { inviteUrl, makeMagicInvite, saveMagicInvite } from '../lib/magicInvite';
import { supabase } from '../lib/supabaseClient';

async function createProviderMagicInvite(input: {
  homeName: string;
  address: string;
  helperName: string;
  role: string;
  language: string;
  contact: string;
  spId: string;
  channel: 'whatsapp' | 'qr';
}): Promise<string> {
  try {
    const result = await createLiveMagicInvite(input);
    return result.url || inviteUrl(result.invite.token);
  } catch (caught) {
    const homeId = readMeta()?.homeId;
    if (!homeId) throw caught;
    const { data, error } = await supabase.rpc('create_magic_invite', {
      p_home_id: homeId,
      p_helper_name: input.helperName,
      p_role_label: input.role,
      p_language: input.language,
      p_contact: input.contact,
      p_sp_id: input.spId,
    });
    if (error) throw new Error(error.message);
    const token = data && typeof data === 'object' && typeof (data as { token?: unknown }).token === 'string'
      ? (data as { token: string }).token
      : '';
    if (!token) throw caught;
    const invite = saveMagicInvite(makeMagicInvite({
      homeName: input.homeName,
      address: input.address,
      helperName: input.helperName,
      role: input.role,
      language: input.language,
      contact: input.contact,
      token,
      spId: input.spId,
      homeId,
    }));
    return inviteUrl(invite.token);
  }
}

function pendingInviteFor(provider: { id: string; email?: string; phone?: string; invitedAt?: string }, acceptedIds: Set<string>): boolean {
  if (acceptedIds.has(provider.id)) return false;
  const email = (provider.email ?? '').trim().toLowerCase();
  const phone = (provider.phone ?? '').replace(/\D/g, '');
  const localPending = readMagicInvites().some((invite) => {
    if (invite.acceptedAt || invite.role === 'co_owner') return false;
    const contact = invite.contact.trim().toLowerCase();
    return (email && contact === email) || (phone && contact.replace(/\D/g, '') === phone);
  });
  return localPending || Boolean(provider.invitedAt);
}

function demoDirectoryCopy(id: string): { role: string; sub: string; status: string; onSite?: boolean; past?: boolean } | null {
  if (id === 'sp-maria') return { role: 'Cleaner · $45/hr · 📅 Cal On', sub: 'Venmo @maria-clean · Next Thu 9am', status: 'Active' };
  if (id === 'sp-jordan') return { role: 'Dog Walker · $30/walk · 💬 Chat', sub: 'Clocked in 12:04 PM · With Miso', status: 'On Site', onSite: true };
  if (id === 'sp-lena') return { role: 'Piano Tutor · $80/hr · 📅 Cal On', sub: 'Zelle linked · Next Thu 4:30pm', status: 'Active' };
  if (id === 'sp-sam') return { role: 'Dog Walker · Archived', sub: 'Removed Oct 12 · History kept', status: 'Past', past: true };
  return null;
}

export function ProvidersPage() {
  const { state } = useStore();
  const { demo, name, address } = useHousehold();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const inviteOpen = params.get('invite') === '1';
  const [helperInviteTick, setHelperInviteTick] = useState(0);
  const [pendingContacts, setPendingContacts] = useState<Set<string> | null>(null);
  const [acceptedHelpers, setAcceptedHelpers] = useState<{ contacts: Set<string>; spIds: Set<string> }>({ contacts: new Set(), spIds: new Set() });
  useEffect(() => {
    if (demo) return;
    void Promise.all([listOpenHelperInvites(), acceptedHelperKeys()]).then(([rows, accepted]) => {
      setPendingContacts(new Set(rows.map((row) => inviteContactKey(row.contact))));
      setAcceptedHelpers(accepted);
    }).catch(() => setPendingContacts(null));
  }, [demo, helperInviteTick]);
  const rawTab = params.get('tab');
  const tab: 'providers' | 'family' | 'owners' = rawTab === 'family'
    ? 'family'
    : rawTab === 'owners' || rawTab === 'coowners'
      ? 'owners'
      : 'providers';
  const access = useProviderAccess(demo);
  const listed = state.providers.filter((provider) => {
    if (demo) return isListedProvider(provider);
    const status = access.statusFor(provider.id);
    return isListedProvider(provider) || status === 'left' || status === 'no_access';
  }).sort((a, b) => {
    if (!demo) return 0;
    const order = ['sp-maria', 'sp-jordan', 'sp-lena', 'sp-sam'];
    return order.indexOf(a.id) - order.indexOf(b.id);
  });
  const familyAndPetsCount = (state.householdMembers ?? []).length;
  const ownerCount = useHomeOwnerCount(demo);
  const canManage = canManageHomeProviders({ demo, persona: state.persona, unattached: readMeta()?.unattached });
  if (!demo && state.persona === 'provider') return <Navigate to="/invite-person" replace />;
  return (
    <div className="stack-lg people-directory">
      <HomeTopBar />
      <h1 className="page-title" hidden>People</h1>
      <div className="people-toolbar">
        <div className="hb-seg people-tabs" data-testid="people-tabs">
          <button type="button" className={`hb-seg-item${tab === 'providers' ? ' on' : ''}`} onClick={() => setParams({})}>
            Providers ({listed.length})
          </button>
          <button type="button" className={`hb-seg-item${tab === 'family' ? ' on' : ''}`} onClick={() => setParams({ tab: 'family' })}>
            Family & Pets ({familyAndPetsCount})
          </button>
          <button type="button" className={`hb-seg-item${tab === 'owners' ? ' on' : ''}`} onClick={() => setParams({ tab: 'owners' })}>
            Owners{ownerCount == null ? '' : ` (${ownerCount})`}
          </button>
        </div>
        {canManage || (!demo && state.persona !== 'provider') ? (
          <button className="hb-pill people-invite" type="button" onClick={() => navigate('/invite-person')}>+ Invite</button>
        ) : null}
      </div>
      {tab === 'owners' && canManage ? <CoOwnerPanel demo={demo} /> : null}
      {tab === 'family' ? <HouseholdMembersSection /> : null}
      {tab === 'providers' && canManage ? <HelperInvitesPanel demo={demo} refreshKey={helperInviteTick} /> : null}
      {inviteOpen && canManage ? (
        <MagicInviteSheet
          homeName={name || (demo ? 'Chelsea apartment' : 'Home')}
          address={address}
          onClose={() => setParams({})}
          onSent={() => setHelperInviteTick((value) => value + 1)}
        />
      ) : null}
      {!demo && access.error ? <AccessLookupNotice message={access.error} onRetry={access.retry} /> : null}
      {tab === 'providers' && !access.error && listed.length === 0 ? (
        <p className="empty">
          {canManage
            ? 'No providers yet. Add the first person who works in your home.'
            : 'Start a home on this account before inviting providers for that home.'}
        </p>
      ) : null}
      {tab === 'providers' && !access.error && (demo || access.ready) ? listed.map((provider) => {
        const next = nextOccurrenceForProvider(
          state.visits.filter((visit) => (demo ? visit.clientId === ALEX_ID : true)),
          provider.id,
        );
        const live = state.visits.find((visit) => visit.spId === provider.id && visit.checkedInAt && !visit.checkedOutAt);
        const demoCopy = demo ? demoDirectoryCopy(provider.id) : null;
        const photo = DEMO_PROVIDER_PHOTOS[provider.id];
        const onSite = Boolean(live || demoCopy?.onSite);
        const serverStatus = demo ? undefined : access.statusFor(provider.id);
        const past = Boolean(demoCopy?.past || provider.removedAt || !provider.active || serverStatus === 'left' || serverStatus === 'no_access');
        const trade = tradeLabel(provider.trade ?? tradeFromKind(provider.kind));
        const rateBit = provider.kind === 'dog_walker' ? `${money(provider.rate)}/walk` : `${money(provider.rate)}/hr`;
        const statusLabel = onSite
          ? 'On Site'
          : demo
            ? (past ? 'Past' : providerHasAcceptedInvite(provider, acceptedHelpers) ? 'Active' : (pendingContacts ? (pendingContacts.has(inviteContactKey(provider.email ?? '')) || pendingContacts.has(inviteContactKey(provider.phone ?? ''))) : pendingInviteFor(provider, new Set())) ? 'Invited' : 'Active')
            : providerAccessLabel(serverStatus, 'No access');
        return (
          <Link key={provider.id} to={`/providers/${provider.id}`} className="card card-link people-row">
            <PhotoAvatar
              name={provider.name}
              tone={photo?.tone ?? (onSite ? 'sage' : provider.active ? 'warn' : 'muted')}
              src={provider.photo}
              emoji={demo ? photo?.emoji : undefined}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="split">
                <strong>{provider.name}</strong>
                <span
                  className={`hb-pill${onSite ? ' hb-pill-onsite' : past ? ' hb-pill-muted' : ''}`}
                  data-testid={`provider-status-${provider.id}`}
                >
                  {statusLabel}
                </span>
              </div>
              <div className="people-role">
                {demoCopy?.role ?? `${trade}${provider.rate ? ` · ${rateBit}` : ''}${provider.bookable ? ' · 📅 Cal On' : ' · 💬 Chat'}`}
              </div>
              <div className="muted">
                {demoCopy?.sub ?? `${provider.venmo ? `Venmo @${provider.venmo.replace(/^@/, '')}` : provider.zelle ? 'Zelle linked' : 'No payout handle yet'}${next ? ` · Next ${formatRange(next.start, next.end)}` : ''}`}
              </div>
            </div>
          </Link>
        );
      }) : null}
    </div>
  );
}

export function ProviderPage() {
  const { spId = '' } = useParams();
  const { state } = useStore();
  const { demo, name, address } = useHousehold();
  const toast = useToast();
  const access = useProviderAccess(demo);
  const [magicUrl, setMagicUrl] = useState('');
  const provider = state.providers.find((person) => person.id === spId);
  const busySlots = useProviderBusySlots(provider?.id ?? '');
  if (!demo && access.error) {
    return <AccessLookupNotice message={access.error} onRetry={access.retry} />;
  }
  if (!provider) return <PageHeader title={demo ? 'That provider isn’t in the demo' : 'That provider isn’t in this home'} />;
  const visits = state.visits
    .filter((visit) => visit.spId === provider.id && (demo ? visit.clientId === ALEX_ID : true))
    .sort((a, b) => +new Date(b.start) - +new Date(a.start));
  const rating = demo && provider.id === 'sp-maria' ? 4.9 : averageRating(state.visits, provider.id);
  const packet = instructionsFor(state.items, provider);
  const next = visits.filter((visit) => visit.status === 'scheduled' || visit.status === 'awaiting').sort((a, b) => +new Date(a.start) - +new Date(b.start))[0];
  const photo = DEMO_PROVIDER_PHOTOS[provider.id];
  const trade = tradeLabel(provider.trade ?? tradeFromKind(provider.kind));
  const serverStatus = demo ? undefined : access.statusFor(provider.id);
  const archived = Boolean(provider.removedAt || !provider.active || serverStatus === 'left' || serverStatus === 'no_access');
  const statusText = demo
    ? (archived ? 'Past · Archived' : 'Active')
    : providerAccessLabel(serverStatus, archived ? 'No access' : 'Active');
  const rateLabel = demo && provider.id === 'sp-maria' ? '$45.00 / hr ($135 / 3h)' : `${money(provider.rate)} / hr`;
  const canManage = canManageHomeProviders({ demo, persona: state.persona, unattached: readMeta()?.unattached });
  return (
    <div className="stack-lg provider-hub">
      <ScreenHeader
        title={provider.name}
        sub={demo && provider.id === 'sp-maria' ? 'Cleaner · Active since Mar 2025' : `${trade} · ${statusText}`}
        backTo="/people"
        right={!archived && canManage ? <Link to={`/providers/${provider.id}/edit`} className="hb-pill">Edit</Link> : null}
      />
      <div className="hb-card-forest split">
        <div className="person">
          <PhotoAvatar name={provider.name} src={provider.photo} emoji={demo ? photo?.emoji : undefined} tone={photo?.tone ?? 'sage'} size={44} />
          <div>
            <div className="hb-mono" style={{ fontSize: 20, fontWeight: 800 }}>{rateLabel}</div>
            <div style={{ fontSize: 12, color: '#D6ECDF' }}>{demo && provider.id === 'sp-maria' ? 'Venmo @maria-clean · Zelle maria@cleanpro.co' : `Venmo ${provider.venmo ? `@${provider.venmo.replace(/^@/, '')}` : '—'} · ${provider.bookable ? 'Cal Synced' : 'Chat'}`}</div>
          </div>
        </div>
        {rating ? <span className="hb-pill" style={{ background: '#fff', color: '#0E3B23' }}>★ {rating.toFixed(1)}</span> : null}
      </div>
      {archived ? (
        <div className="card stack">
          <strong>{serverStatus === 'left' ? 'Left this home' : 'No access'}</strong>
          <p className="muted" style={{ margin: 0 }}>
            {serverStatus === 'left'
              ? 'This provider left. They stay out until an owner re-invites them.'
              : 'This provider does not have access. Re-invite them before booking or assigning work.'}
          </p>
          <div className="cluster">
            {canManage && providerNeedsReinvite(serverStatus ?? (archived ? 'no_access' : undefined)) ? (
              <button
                type="button"
                className="btn btn-small"
                data-testid="provider-reinvite"
                onClick={() => {
                  const revived = { ...provider, removedAt: undefined, active: true, leftAt: undefined };
                  if (provider.email?.trim()) {
                    void inviteProviderNow(revived, true).then((sentence) => {
                      access.retry();
                      toast(sentence || 'Invite sent.');
                    });
                    return;
                  }
                  if (!provider.phone?.trim()) {
                    toast('Add a phone number or email, then re-invite them.');
                    return;
                  }
                  void createProviderMagicInvite({
                    homeName: name || 'Home',
                    address: address || '',
                    helperName: provider.name,
                    role: trade,
                    language: provider.language || 'en',
                    contact: provider.phone,
                    spId: provider.id,
                    channel: 'whatsapp',
                  }).then((url) => {
                    setMagicUrl(url);
                    access.retry();
                    toast('WhatsApp invite ready. Send the link to re-invite them.');
                  }).catch((caught: unknown) => {
                    toast(caught instanceof Error ? caught.message : 'The invite could not be created.');
                  });
                }}
              >
                Re-invite
              </button>
            ) : null}
            {canManage && providerNeedsReinvite(serverStatus ?? (archived ? 'no_access' : undefined)) && !provider.email?.trim() && provider.phone?.trim() ? (
              <button
                type="button"
                className="btn btn-small btn-soft"
                data-testid="provider-reinvite-qr"
                onClick={() => {
                  void createProviderMagicInvite({
                    homeName: name || 'Home',
                    address: address || '',
                    helperName: provider.name,
                    role: trade,
                    language: provider.language || 'en',
                    contact: provider.phone || '',
                    spId: provider.id,
                    channel: 'qr',
                  }).then((url) => {
                    setMagicUrl(url);
                    access.retry();
                    toast('QR invite ready. Show the link to re-invite them.');
                  }).catch((caught: unknown) => {
                    toast(caught instanceof Error ? caught.message : 'The invite could not be created.');
                  });
                }}
              >
                Show QR invite
              </button>
            ) : null}
            {magicUrl ? <p className="muted" data-testid="provider-reinvite-link" style={{ overflowWrap: 'anywhere' }}>{magicUrl}</p> : null}
            <Link className="btn btn-small btn-soft" to={messagePath(provider.id, state.threads)}>Read archived thread</Link>
            <Link className="btn btn-small btn-ghost" to={`/packet/${provider.kind}`}>Preview {trade.toLowerCase()} packet</Link>
          </div>
        </div>
      ) : (
        <div className="provider-action-cards">
          <Link className="provider-action-card" to={messagePath(provider.id, state.threads)}>💬 Chat</Link>
          <Link className="provider-action-card" to={provider.bookable && (demo || access.canBook(provider.id)) ? `/book/${provider.id}` : messagePath(provider.id, state.threads)}>📅 Schedule</Link>
          {provider.phone ? <a className="provider-action-card" href={telHref(provider.phone)}>📞 Call</a> : <span className="provider-action-card">📞 Call</span>}
        </div>
      )}
      <Link to={`/packet/${provider.kind}`} className="card card-link stack">
        <div className="split">
          <strong>Homebook Access ({packet.length} notes)</strong>
          <span style={{ color: '#165B33', fontWeight: 700 }}>Preview ›</span>
        </div>
        <div className="muted">{`Sees: ${packet.slice(0, 6).map((item) => item.title).join(', ') || 'No notes yet'}.`}</div>
        {demo && provider.id === 'sp-maria' ? <div className="provider-hidden">🔒 Hidden: Pets (Miso), Kids/Piano</div> : null}
      </Link>
      {!archived ? <OwnerBusySlots slots={busySlots} /> : null}
      {next && !archived ? (
        <Link to={`/visits/${next.id}`} className="card card-link split upcoming-visit">
          <div>
            <strong>Upcoming Visit</strong>
            <div className="muted">{formatRange(next.start, next.end)}</div>
          </div>
          <span className="hb-pill">{next.status === 'awaiting' ? 'Awaiting ›' : 'View ›'}</span>
        </Link>
      ) : null}
    </div>
  );
}

export function BookPage() {
  const { spId = '' } = useParams();
  const provider = providerById(spId);
  const { state, requestTime } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const { demo, address } = useHousehold();
  const [picked, setPicked] = useState<{ start: string; end: string } | null>(null);
  useOverlayStep(picked ? 'book-confirm' : null);
  const [requestDate, setRequestDate] = useState(() => localDateInput(upcomingDays(2)[1]));
  const [requestTimeValue, setRequestTimeValue] = useState('09:00');
  const [requestNote, setRequestNote] = useState('');
  const [bookedId, setBookedId] = useState<string | null>(null);
  const busySlots = useProviderBusySlots(provider?.id ?? '');
  const access = useProviderAccess(demo);
  if (!provider) return <PageHeader title={demo ? 'That provider isn’t in the demo' : 'That provider isn’t in this home'} />;
  if (!demo && access.error) {
    return <AccessLookupNotice message={access.error} onRetry={access.retry} />;
  }
  if (!demo && access.ready && !access.canBook(provider.id)) {
    return (
      <div className="stack">
        <PageHeader title={`${provider.name} cannot be booked`} lede="This provider does not have access to this home." back={{ to: `/providers/${provider.id}`, label: provider.name }} />
      </div>
    );
  }
  if (!provider.bookable) {
    return (
      <div className="stack">
        <PageHeader title={`${provider.name} isn’t taking visits`} lede={provider.bio} back={{ to: '/providers', label: 'People' }} />
        <div className="cluster">
          <Link className="btn" to={`/packet/${provider.kind}`}>
            Open the {kindLabel(provider.kind).toLowerCase()} packet
          </Link>
          <Link className="btn btn-ghost" to={messagePath(provider.id, state.threads)}>
            Read the old thread
          </Link>
        </div>
      </div>
    );
  }
  const visits = visitsWithBusySlots(state.visits.filter((visit) => visit.spId === provider.id), busySlots, provider.id);
  const days = upcomingDays(7);
  const booked = bookedId ? state.visits.find((visit) => visit.id === bookedId) : undefined;

  return (
    <div className="stack-lg">
      <PageHeader
        kicker="Low touch"
        title={`Book ${provider.name}`}
        lede={demo
          ? `${provider.service} · ${money(provider.rate)} · ${provider.durationMin} minutes at ${alex.address}. Open slots book immediately. A tight slot can be requested in the thread instead.`
          : `${provider.service} at ${address || 'your home'}. Pick an open time.`}
        back={{ to: `/providers/${provider.id}`, label: provider.name }}
      />
      {demo && provider.kind === 'piano_teacher' ? <p className="notice">Lena’s hours in this demo are Thursdays.</p> : null}
      <OwnerBusySlots slots={busySlots} />
      <div className="week">
        {days.map((day) => (
          <section key={day.toISOString()} className="day-col">
            <strong>{day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</strong>
            {slotsOnDay(provider, day).length === 0 ? <span className="faint">No hours</span> : null}
            {slotsOnDay(provider, day).map((slot) => {
              const described = describeSlot(visits, clients, { ...slot, clientId: ALEX_ID });
              return (
                <button
                  type="button"
                  key={slot.start}
                  className={`slot slot-${described.state}`}
                  disabled={described.state === 'past'}
                  onClick={() => {
                    if (described.state === 'past') return;
                    setPicked(slot);
                  }}
                >
                  <div>{formatTime(slot.start)}</div>
                  <div className="faint">
                    {described.state === 'open' ? 'Open' : described.state === 'booked' ? 'Taken' : described.state === 'past' ? 'Past' : 'Tight'}
                  </div>
                </button>
              );
            })}
          </section>
        ))}
      </div>
      {picked ? (
        <SlotSheet
          start={picked.start}
          end={picked.end}
          providerId={provider.id}
          onClose={() => setPicked(null)}
          onBooked={(visitId) => {
            setBookedId(visitId);
            setPicked(null);
          }}
        />
      ) : null}
      {booked ? (
        <div className="card stack">
          <h2 style={{ margin: 0 }}>{booked.status === 'awaiting' ? 'Waiting for them to confirm' : 'You’re booked'}</h2>
          <p>{formatRange(booked.start, booked.end)} with {provider.name}.</p>
          <div className="cluster">
            <Link className="btn" to={`/visits/${booked.id}`}>
              Open the visit
            </Link>
            <a
              className="btn btn-ghost"
              target="_blank"
              rel="noreferrer"
              href={googleCalendarUrl({
                title: `${provider.service} with ${provider.name}`,
                start: booked.start,
                end: booked.end,
                details: 'Booked in Homebook.',
                location: demo ? `${alex.address}, ${alex.cityLine}` : address,
              })}
            >
              Add to Google Calendar
            </a>
          </div>
        </div>
      ) : null}
      <form
        className="card stack"
        onSubmit={(event) => {
          event.preventDefault();
          void (async () => {
          const [year, month, date] = requestDate.split('-').map(Number);
          const start = withTime(new Date(year, (month || 1) - 1, date || 1), requestTimeValue);
          const end = addMinutes(start, provider.durationMin);
          const messageId = await requestTime({
            spId: provider.id,
            start: start.toISOString(),
            end: end.toISOString(),
            note: requestNote,
          });
          if (!messageId) {
            toast('Could not send that request. Try again.');
            return;
          }
          const targetThreadId = state.threads.find((row) => row.spId === provider.id)?.id ?? threadIdFor(provider.id);
          toast('Request sent');
          navigate(`/messages/${targetThreadId}?message=${messageId}`);
          })();
        }}
      >
        <h2 style={{ margin: 0 }}>Request a different time</h2>
        <p className="muted">Sends {provider.name.split(' ')[0]} a message. They can accept or offer other times.</p>
        <label className="field">
          <span className="field-label">Date</span>
          <input type="date" value={requestDate} onChange={(event) => setRequestDate(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Start</span>
          <input type="time" value={requestTimeValue} onChange={(event) => setRequestTimeValue(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Note</span>
          <textarea value={requestNote} onChange={(event) => setRequestNote(event.target.value)} placeholder="Could we find a time outside the usual grid?" />
        </label>
        <button className="btn" type="submit">
          Send request
        </button>
      </form>
    </div>
  );
}

function localDateInput(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function SlotSheet({
  start,
  end,
  providerId,
  onClose,
  onBooked,
}: {
  start: string;
  end: string;
  providerId: string;
  onClose: () => void;
  onBooked: (visitId: string) => void;
}) {
  const provider = providerById(providerId)!;
  const { demo, address } = useHousehold();
  const { state, bookVisit, requestTime } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const busySlots = useProviderBusySlots(providerId);
  const visits = visitsWithBusySlots(state.visits.filter((visit) => visit.spId === providerId), busySlots, providerId);
  const described = describeSlot(visits, clients, { start, end, clientId: ALEX_ID });
  return (
    <div className="card stack">
      <div className="split">
        <h2 style={{ margin: 0 }}>{formatRange(start, end)}</h2>
        <button type="button" className="btn btn-small btn-ghost" onClick={onClose}>
          Close
        </button>
      </div>
      <p style={{ margin: 0 }}>
        {provider.service} with {provider.name}{provider.rate ? ` · ${money(provider.rate)}` : ''} · {demo ? alex.address : address || 'your home'}
      </p>
      {described.state === 'open' ? (
        <button
          type="button"
          className="btn"
          onClick={() => {
            const result = bookVisit({
              spId: providerId,
              start,
              end,
            });
            if (!result.ok) {
              toast(result.reason);
              return;
            }
            toast(`Booked ${provider.name} for ${formatRange(start, end)}`);
            onBooked(result.visitId);
          }}
        >
          Book immediately
        </button>
      ) : (
        <div className="stack">
          <div className={described.state === 'conflict' ? 'notice notice-bad' : 'notice'}>{described.reason}</div>
          {described.state === 'conflict' ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                void (async () => {
                const messageId = await requestTime({
                  spId: providerId,
                  start,
                  end,
                  note: `Could we still do ${formatRange(start, end)}? The grid flagged travel time.`,
                });
                const targetThreadId = state.threads.find((row) => row.spId === providerId)?.id ?? threadIdFor(providerId);
                if (messageId) {
                  toast('Request sent');
                  navigate(`/messages/${targetThreadId}?message=${messageId}`);
                } else {
                  toast('Could not send that request. Try again.');
                }
                })();
              }}
            >
              Request this time anyway
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
