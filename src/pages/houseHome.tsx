import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BookVisitModal } from '../components/BookVisitModal';
import { EmergencySheet } from '../components/EmergencySheet';
import { DEMO_PROPERTIES, HeroHomeSwitcher } from '../components/HeroHomeSwitcher';
import { PhotoHotspotEditor } from '../components/PhotoHotspotEditor';
import { PhotoHotspotViewer } from '../components/PhotoHotspotViewer';
import { TranslatedText } from '../components/TranslatedText';
import { DEMO_PROVIDER_PHOTOS, HomeTopBar, PhotoAvatar, ScreenHeader } from '../components/V3Header';
import { WifiQrCard } from '../components/WifiQrCard';
import { ALEX_ID, alex, providerById } from '../data/load';
import { helperLanguageFor } from '../lib/translate';
import { useHousehold } from '../lib/householdContext';
import { cacheMedia, mediaSrc, resolveDisplaySrc } from '../lib/media';
import { PhotoImg } from '../components/PhotoImg';
import { HomePhotoAdd } from '../components/HomePhotoAdd';
import { HOMEBOOK_ROOM_GROUPS, bookGroupForRoom, roomById, roomsInBookGroup, type RoomGuide } from '../lib/rooms';
import { noteAppliesTo, noteBelongsToMember, noteBelongsToRoom, notesForMember, notesForRoom, userHomeNotes } from '../lib/homeNotes';
import { noteGroupForItem } from '../lib/noteCategories';
import { groupTasks, isTask, settleTasks, taskAssigneeLabel, taskCountLabel } from '../lib/tasks';
import { splitPacket } from '../lib/packet';
import { isListedProvider, tradeFromKind, tradeLabel } from '../lib/providers';
import { useStore } from '../lib/store';
import { formatRange, greeting } from '../lib/time';
import { clipFileProblem } from '../lib/videoClip';
import { addNamedRoom, collectHomePhotos, homeRepoFingerprint, MY_HOME_LABEL } from '../lib/myHome';
import { canRemoveHomeEntries, oneTimeRemovalSummary, roomPhotos, roomRemovalSummary, roomWithoutClip, roomWithoutPhoto } from '../lib/homeRemoval';
import { useProviderAccess } from '../lib/useProviderAccess';
import { providerAccessLabel, providerWaitingForEmail } from '../lib/providerAccess';
import { AccessLookupNotice } from '../components/AccessLookupNotice';
import { Modal, useToast } from '../components/ui';
import { proposalsWaitingOnHomeowner } from '../lib/kbProposals';
import { kindLabel, type KbItem, type SpKind } from '../lib/types';
import { visitsInProgress, liveVisitLabel } from '../lib/visitLive';
import { upcomingOccurrences } from '../lib/recurrence';
import { parseWifiSecret } from '../lib/wifiQr';
import {
  DEMO_VAULT_PIN,
  registerVaultPasskey,
  unlockWithPasskey,
  webAuthnAvailable,
} from '../lib/vaultCrypto';
import { demoVault, ensureDemoVault, openEncryptedVault, persistEncryptedVault, readStoredVault } from '../lib/vault';

function RoomClipPlayer({ mediaId }: { mediaId: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let stop = false;
    void resolveDisplaySrc(mediaId).then((url) => {
      if (!stop) setSrc(url);
    });
    return () => {
      stop = true;
    };
  }, [mediaId]);
  if (!src) return <p className="faint">This clip is not on this phone yet.</p>;
  return (
    <video className="room-clip" controls playsInline src={src} data-testid="room-clip">
      <track kind="captions" />
    </video>
  );
}

type BookTab = 'book' | 'access' | 'onetime' | 'packets' | 'pending';

const CATEGORY_ADD_LABEL = {
  rooms_large_items: 'Add Room/Item',
} as const;

export function HouseHome({ embedded = false }: { embedded?: boolean }) {
  const { state, saveRooms, removeRoom, removeOneTimeNote } = useStore();
  const { demo, name, address } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const roomId = params.get('room') ?? '';
  const memberId = params.get('member') ?? '';
  const categoryParam = params.get('category') ?? '';
  const rawTab = params.get('tab') as BookTab | null;
  const tab: BookTab = rawTab && ['book', 'access', 'onetime', 'packets', 'pending'].includes(rawTab) ? rawTab : 'book';
  const helper = state.persona === 'provider';
  const access = useProviderAccess(demo);
  const canRemove = canRemoveHomeEntries(state.persona);
  const [emergency, setEmergency] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [demoPropertyId, setDemoPropertyId] = useState('demo-chelsea');
  const [packetKind, setPacketKind] = useState<SpKind>('cleaner');
  const [editing, setEditing] = useState(false);
  const [confirmRoom, setConfirmRoom] = useState(false);
  const [confirmOneTimeId, setConfirmOneTimeId] = useState('');
  const [confirmPhotoId, setConfirmPhotoId] = useState('');
  const [confirmClip, setConfirmClip] = useState(false);
  const [query, setQuery] = useState('');
  const [trade, setTrade] = useState('all');
  const [unlocked, setUnlocked] = useState(!demo);
  const [secrets, setSecrets] = useState<Array<{ id: string; label: string; value: string }>>([]);
  const rooms = state.rooms ?? [];
  const sheet = state.emergency ?? [];
  const language = helper ? helperLanguageFor(state.activeSpId, state.providers.find((row) => row.id === state.activeSpId)?.language) : 'en';
  const selected = roomId ? roomById(rooms, roomId) : undefined;
  const selectedMember = memberId ? (state.householdMembers ?? []).find((row) => row.id === memberId) : undefined;
  const photos = useMemo(() => collectHomePhotos(state), [state]);
  const fingerprint = homeRepoFingerprint(state);
  const pending = proposalsWaitingOnHomeowner(state.kbProposals);
  const oneTime = (state.oneTimeNotes ?? []).filter((note) => {
    if (note.readAt && +new Date(note.expiresAt) <= Date.now()) return false;
    if (!helper) return true;
    const visit = state.visits.find((row) => row.id === note.visitId);
    return Boolean(visit && visit.spId === state.activeSpId);
  });
  const accessNotes = state.items.filter((item) => item.category === 'apartment_access' || item.category === 'wifi');
  const wifi = accessNotes.find((item) => item.category === 'wifi' && parseWifiSecret(item.body));

  const ownerVisits = useMemo(() => (
    state.visits.filter((visit) => (!demo || visit.clientId === ALEX_ID) && visit.status !== 'cancelled')
  ), [state.visits, demo]);
  const liveVisits = useMemo(() => visitsInProgress(ownerVisits), [ownerVisits]);
  const upcomingVisits = useMemo(() => upcomingOccurrences(ownerVisits, new Date(), 30, 5), [ownerVisits]);
  const activeProviders = useMemo(() => (
    state.providers
      .filter((provider) => isListedProvider(provider) && provider.active && (demo || access.canBook(provider.id) || providerWaitingForEmail(access.statusFor(provider.id), provider.pendingEmailVerification)))
      .sort((a, b) => {
        const aLive = liveVisits.some((visit) => visit.spId === a.id) ? 0 : 1;
        const bLive = liveVisits.some((visit) => visit.spId === b.id) ? 0 : 1;
        if (aLive !== bLive) return aLive - bLive;
        const aNext = upcomingVisits.find((visit) => visit.spId === a.id);
        const bNext = upcomingVisits.find((visit) => visit.spId === b.id);
        if (aNext && bNext) return +new Date(aNext.start) - +new Date(bNext.start);
        if (aNext) return -1;
        if (bNext) return 1;
        return (a.name ?? '').localeCompare(b.name ?? '');
      })
  ), [state.providers, liveVisits, upcomingVisits, demo, access]);

  useEffect(() => {
    if (!demo) return;
    void ensureDemoVault(DEMO_VAULT_PIN);
  }, [demo]);

  const persistRooms = (next: RoomGuide[]) => {
    if (!saveRooms(next)) {
      toast('Could not save on this device.');
      return false;
    }
    return true;
  };
  const keepHomePhoto = (saved: { rooms: RoomGuide[]; src: string; roomId: string }) => {
    persistRooms(saved.rooms);
  };
  const confirmRemoveRoom = () => {
    if (!selected || !canRemove) return;
    if (!removeRoom(selected.id)) {
      toast('Could not save on this device.');
      return;
    }
    setConfirmRoom(false);
    toast(`${selected.label} removed`);
    navigate('/house');
  };

  const setTab = (nextTab: BookTab) => {
    const next = new URLSearchParams(params);
    next.set('tab', nextTab);
    next.delete('room');
    setParams(next);
  };

  const helperProvider = helper ? state.providers.find((row) => row.id === state.activeSpId) : undefined;
  // Shows a move the moment the provider is removed, while the server's copy is still on its way.
  const settledItems = useMemo(() => settleTasks(state.items, state.providers), [state.items, state.providers]);
  const notes = userHomeNotes(settledItems).filter((item) => {
    if (helper && (!helperProvider || !noteAppliesTo(item, helperProvider))) return false;
    if (categoryParam && item.category !== categoryParam) return false;
    if (query && !`${item.title} ${item.body}`.toLowerCase().includes(query.toLowerCase())) return false;
    if (trade !== 'all' && isTask(item)) return item.taskSpKind === trade;
    if (trade !== 'all') {
      const sample = { id: '', name: '', kind: trade as SpKind };
      if (!noteAppliesTo(item, sample as never)) return false;
    }
    return true;
  });

  const unlockAccess = async () => {
    if (webAuthnAvailable()) {
      try {
        const stored = readStoredVault();
        if (stored?.credentialId) await unlockWithPasskey(stored.credentialId);
        else {
          const id = await registerVaultPasskey('Homebook vault');
          if (id && demo) await persistEncryptedVault(demoVault(), DEMO_VAULT_PIN, localStorage, id);
        }
      } catch {
        /* Fall back cleanly to demo/local vault unlock when WebAuthn is unavailable or dismissed. */
      }
    }
    if (demo) {
      try {
        if (!readStoredVault()) await persistEncryptedVault(demoVault(), DEMO_VAULT_PIN);
        setSecrets(await openEncryptedVault(DEMO_VAULT_PIN));
      } catch {
        setSecrets(demoVault());
      }
    }
    setUnlocked(true);
  };

  if (selectedMember) {
    const memberNotes = notes.filter((item) => noteBelongsToMember(item, selectedMember));
    const memberGroup = selectedMember.kind === 'pet' ? 'pets' : 'family';
    return (
      <div className="stack-lg" data-testid="house-home" data-home-repo={fingerprint} data-photo-count={String(photos.length)} data-note-count={String(state.items.length)}>
        <span data-testid="my-home" hidden>{MY_HOME_LABEL}</span>
        <ScreenHeader
          title={selectedMember.name}
          sub={`Homebook › ${memberGroup === 'pets' ? 'Pets' : 'Family'} › ${selectedMember.name}`}
          backTo="/house"
          right={!helper ? <Link to={`/knowledge/new?member=${selectedMember.id}`} className="hb-pill">+ Sub-note</Link> : null}
        />
        <article className="card stack" data-testid="member-card">
          <strong>{selectedMember.name}</strong>
          <p className="muted" style={{ margin: 0 }}>{selectedMember.detail || (selectedMember.kind === 'pet' ? 'Pet' : 'Family')}</p>
        </article>
        {memberNotes.map((item, index) => (
          <Link key={item.id} to={`/knowledge/${item.id}`} className="card card-link stack" data-testid="scoped-note">
            <div className="split">
              <strong>{`${index + 1}. ${item.title}`}</strong>
              <span className="hb-pill">{item.detail?.trim() || selectedMember.name}</span>
            </div>
            <TranslatedText text={item.body} to={language} />
          </Link>
        ))}
        {memberNotes.length === 0 ? <p className="empty">No notes tagged to {selectedMember.name} yet.</p> : null}
        <div data-testid="my-home-notes" hidden>{state.items.length}</div>
      </div>
    );
  }

  if (selected) {
    return (
      <div className="stack-lg" data-testid="house-home" data-home-repo={fingerprint} data-photo-count={String(photos.length)} data-note-count={String(state.items.length)}>
        <span data-testid="my-home" hidden>{MY_HOME_LABEL}</span>
        <ScreenHeader
          title={selected.label}
          sub={`Homebook › ${bookGroupForRoom(selected).label} › ${selected.label}`}
          backTo="/house"
          right={!helper ? <Link to={`/knowledge/new?room=${selected.id}`} className="hb-pill">+ Sub-note</Link> : null}
        />
        <article className="card stack" data-testid="room-card" style={demo && selected.id === 'kitchen' ? { padding: 8 } : undefined}>
          {demo && selected.id === 'kitchen' ? null : <TranslatedText text={selected.label} to={language} as="h3" />}
          {demo && selected.id === 'kitchen' ? null : <TranslatedText text={selected.blurb} to={language} />}
          {!selected.photo && !(demo && selected.id === 'kitchen') ? (
            <p className="muted" data-testid="room-empty-photo">No photo yet. Add one for this room.</p>
          ) : editing && !helper ? (
            <PhotoHotspotEditor
              src={selected.photo}
              alt={selected.label}
              pins={selected.hotspots}
              onChange={(hotspots) => persistRooms(rooms.map((room) => room.id === selected.id ? { ...room, hotspots } : room))}
            />
          ) : (
            <div className={demo && selected.id === 'kitchen' ? 'kitchen-hero' : undefined}>
              <PhotoHotspotViewer
                src={demo && selected.id === 'kitchen' ? 'images/kitchen-hero.svg' : selected.photo}
                alt={selected.label}
                pins={demo && selected.id === 'kitchen'
                  ? [
                      { id: 'pin-espresso', n: 1, x: 28, y: 42, label: 'Espresso', note: 'Wipe with a dry cloth only. The steam wand spots if it is wet.' },
                      { id: 'pin-wand', n: 2, x: 42, y: 48, label: 'Steam wand', note: 'Purge, then wipe dry. Do not soak the cloth.' },
                    ]
                  : selected.hotspots}
              />
              {demo && selected.id === 'kitchen' ? (
                <div className="kitchen-hero-badges">
                  <span className="hb-pill hb-pill-dark">📍 2 Hotspot Pins</span>
                  <span className="hb-pill">▶ 0:28 Video</span>
                </div>
              ) : null}
            </div>
          )}
          {demo && selected.id === 'kitchen' ? null : demo ? (
            <div className="cluster">
              <span className="hb-pill hb-pill-dark">📍 {selected.hotspots.length} Hotspot Pins</span>
              <span className="hb-pill">▶ 0:28 Video</span>
            </div>
          ) : selected.clip ? <RoomClipPlayer mediaId={selected.clip.mediaId} /> : <span className="hb-pill">▶ Video walkthrough</span>}
          {!demo && !helper && selected.photo ? (
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setEditing((value) => !value)}>{editing ? 'Done' : 'Pins'}</button>
          ) : null}
          {!demo && !helper ? (
            <label className="field">
              <span className="field-label">Rename room</span>
              <input
                defaultValue={selected.label}
                aria-label="Rename room"
                onBlur={(event) => {
                  const next = event.target.value.trim();
                  if (!next || next === selected.label) return;
                  persistRooms(rooms.map((room) => room.id === selected.id ? { ...room, label: next, updatedAt: new Date().toISOString() } : room));
                }}
              />
            </label>
          ) : null}
          {!demo && !helper ? (
            <HomePhotoAdd rooms={rooms} selectedRoomId={selected.id} inputTestId="room-add-photo" addLabel="Add photo" homeState={state} onSaved={keepHomePhoto} />
          ) : null}
          {!demo && !helper ? (
            <label className="btn btn-ghost btn-small">
              Add clip
              <input type="file" accept="video/*" hidden onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                void (async () => {
                  const problem = await clipFileProblem(file);
                  if (problem) return;
                  const id = `clip-${selected.id}`;
                  await cacheMedia(id, file, file.type);
                  persistRooms(rooms.map((room) => room.id === selected.id ? { ...room, clip: { id, mediaId: mediaSrc(id), durationSec: 15, caption: file.name } } : room));
                })();
              }} />
            </label>
          ) : null}
          {roomPhotos(selected).length ? (
            <div className="stack" data-testid="room-photo-list">
              <div className="photo-grid">
                {roomPhotos(selected).map((photo) => (
                  <figure key={photo.id} className="photo card stack" style={{ margin: 0, gap: 6 }}>
                    <PhotoImg src={photo.src} alt={photo.caption || selected.label} />
                    <div className="split">
                      <figcaption className="muted">{photo.caption || selected.label}</figcaption>
                      {canRemove ? (
                        <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirmPhotoId(photo.id)}>
                          Remove photo
                        </button>
                      ) : null}
                    </div>
                  </figure>
                ))}
              </div>
            </div>
          ) : null}
          {canRemove && selected.clip ? (
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirmClip(true)}>
              Remove clip
            </button>
          ) : null}
          {canRemove ? (
            <button type="button" className="btn btn-danger" data-testid="remove-room" onClick={() => setConfirmRoom(true)}>
              Remove room
            </button>
          ) : null}
        </article>
        {notes.filter((item) => noteBelongsToRoom(item, selected)).map((item, index) => (
          <Link key={item.id} to={`/knowledge/${item.id}`} className="card card-link stack" data-testid="scoped-note">
            <div className="split">
              <strong>{`${index + 1}. ${item.title}`}</strong>
              <span className={`hb-pill${item.audience.includes('all') ? ' hb-pill-dark' : ''}`}>{item.audience.includes('all') ? 'All Providers' : item.audience.map((id) => kindLabel(id)).join(' · ')}</span>
            </div>
            <TranslatedText text={item.body} to={language} />
          </Link>
        ))}
        <div data-testid="my-home-notes" hidden>{state.items.length}</div>
        <div data-testid="access-vault" hidden />
        {confirmRoom ? (
          <Modal title="Remove room" onClose={() => setConfirmRoom(false)}>
            <h2>Remove this room?</h2>
            <p className="muted">{roomRemovalSummary(selected)}</p>
            <div className="cluster">
              <button type="button" className="btn btn-danger" onClick={confirmRemoveRoom}>Remove room</button>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmRoom(false)}>Keep it</button>
            </div>
          </Modal>
        ) : null}
        {confirmPhotoId ? (
          <Modal title="Remove photo" onClose={() => setConfirmPhotoId('')}>
            <h2>Remove this photo?</h2>
            <p className="muted">The photo leaves this room. Other rooms and notes stay as they are.</p>
            <div className="cluster">
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  persistRooms(rooms.map((room) => room.id === selected.id ? roomWithoutPhoto(room, confirmPhotoId) : room));
                  setConfirmPhotoId('');
                  toast('Photo removed');
                }}
              >
                Remove photo
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmPhotoId('')}>Keep it</button>
            </div>
          </Modal>
        ) : null}
        {confirmClip ? (
          <Modal title="Remove clip" onClose={() => setConfirmClip(false)}>
            <h2>Remove this video clip?</h2>
            <p className="muted">The walkthrough clip leaves this room. The room itself stays.</p>
            <div className="cluster">
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  persistRooms(rooms.map((room) => room.id === selected.id ? roomWithoutClip(room) : room));
                  setConfirmClip(false);
                  toast('Clip removed');
                }}
              >
                Remove clip
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmClip(false)}>Keep it</button>
            </div>
          </Modal>
        ) : null}
      </div>
    );
  }

  const rawCode = secrets.find((row) => /door|code|lock/i.test(row.label))?.value || (demo ? '4829*' : '');
  const code = demo && unlocked ? '# 4 8 2 9 *' : spacedDoorCode(rawCode) || 'No door code saved';
  const activePacket = splitPacket(state.items, packetKind);
  const cleanerCount = splitPacket(state.items, 'cleaner').specific.length + splitPacket(state.items, 'cleaner').universal.length;
  const walkerCount = splitPacket(state.items, 'dog_walker').specific.length + splitPacket(state.items, 'dog_walker').universal.length;
  const tutorCount = splitPacket(state.items, 'piano_teacher').specific.length + splitPacket(state.items, 'piano_teacher').universal.length;
  const altDemoProperty = demo && demoPropertyId !== 'demo-chelsea'
    ? DEMO_PROPERTIES.find((prop) => prop.id === demoPropertyId) ?? null
    : null;
  const roomsGroup = HOMEBOOK_ROOM_GROUPS.find((group) => group.id === 'rooms_large_items') ?? HOMEBOOK_ROOM_GROUPS[0];
  const petsGroup = HOMEBOOK_ROOM_GROUPS.find((group) => group.id === 'pets') ?? HOMEBOOK_ROOM_GROUPS[2];
  const noteCountLabel = (count: number) => `${count} ${count === 1 ? 'note' : 'notes'}`;

  return (
    <div className="stack-lg" data-testid="house-home" data-home-repo={fingerprint} data-photo-count={String(photos.length)} data-note-count={String(state.items.length)}>
      <span data-testid="my-home" hidden>{MY_HOME_LABEL}</span>
      {!embedded ? <HomeTopBar /> : null}

      {/* Condensed home hero */}
      {!helper && !embedded ? (
        <section className="stack" data-testid="right-now-strip">
          <div className="card hero stack" style={{ gap: 10 }}>
            <div>
              <p className="kicker" style={{ color: '#d7ecdf', marginBottom: 2 }}>
                {greeting()}
              </p>
              <HeroHomeSwitcher
                demo={demo}
                currentTitle={demo ? `${alex.neighborhood} · Apt 4B` : (name || 'Your Homebook')}
                currentAddress={demo ? alex.address : (address || 'Manage your providers, visits, and home notes.')}
                demoPropertyId={demoPropertyId}
                onSelectDemoProperty={setDemoPropertyId}
              />
            </div>
            <div className="quick-actions">
              <button
                type="button"
                className="btn"
                style={{ background: '#F7F6F1', color: '#165B33' }}
                onClick={() => setBookingOpen(true)}
              >
                Request visit
              </button>
              <Link to="/knowledge/new" className="btn btn-ghost">+ Note</Link>
              <Link to="/messages" className="btn btn-ghost">Message</Link>
            </div>
          </div>

          {!altDemoProperty ? liveVisits.map((visit) => (
            <Link key={visit.id} to={`/visits/${visit.id}`} className="card card-link split" data-testid="live-visit-banner">
              <div>
                <strong>{providerById(visit.spId)?.name} is here</strong>
                <div className="muted">{liveVisitLabel(visit)}</div>
              </div>
              <span className="hb-pill hb-pill-onsite">On Site</span>
            </Link>
          )) : null}
        </section>
      ) : null}

      {/* Persistent Homebook sub-tabs above Providers */}
      <div className="hb-seg" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }} data-testid="homebook-tabs">
        {([
          ['book', 'Book'],
          ['access', 'Access'],
          ['onetime', `1-Time (${oneTime.length})`],
          ['packets', 'Packets'],
          ['pending', `Pending${pending.length ? ` •${pending.length}` : ''}`],
        ] as const).map(([id, label]) => (
          <button key={id} type="button" className={`hb-seg-item${tab === id ? ' on' : ''}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {tab === 'access' ? (
        <section className="stack-lg">
          <section className="hb-card-forest stack" data-testid="access-vault">
            <div className="split">
              <span>Front door and building access</span>
              <span className="hb-pill" style={{ background: unlocked ? '#22C55E' : '#E6F3EC', color: '#0E3B23' }}>{unlocked ? 'Unlocked' : 'Locked'}</span>
            </div>
            {unlocked ? (
              <div className="stack" data-testid="vault-unlocked" style={{ gap: 6 }}>
                <div className="split">
                  <div className="hb-mono" style={{ fontSize: 22, fontWeight: 800, letterSpacing: '0.12em' }}>{code}</div>
                  {demo ? (
                    <button type="button" className="btn btn-small btn-ghost" onClick={() => setUnlocked(false)}>Lock</button>
                  ) : null}
                </div>
                <div className="muted">{state.ownerProfile?.entryNote || 'Entry notes saved for this home.'}</div>
              </div>
            ) : (
              <div data-testid="vault-unlock">
                <p>Door codes stay locked until Face ID.</p>
                <button type="button" className="btn" onClick={() => void unlockAccess()}>Unlock with Face ID</button>
              </div>
            )}
          </section>
          {unlocked ? (
            <div className="card split">
              <div>
                <strong>Home Wi-Fi</strong>
                <div className="hb-mono" style={{ color: '#165B33' }}>{demo ? 'Chelsea4B_5G' : wifi ? `${parseWifiSecret(wifi.body)?.ssid} · ${parseWifiSecret(wifi.body)?.password}` : 'No Wi-Fi saved'}</div>
                <div className="muted">Tap to copy or scan QR</div>
              </div>
              {demo ? <WifiQrCard value="Chelsea4B_5G · homebook" compact /> : wifi ? <WifiQrCard value={wifi.body} compact /> : null}
            </div>
          ) : (
            <div className="card"><strong>Home Wi-Fi</strong><div className="muted">Unlock with Face ID to see Wi-Fi.</div></div>
          )}
          {!helper ? <Link className="btn" to="/vendor-pass">Create a 1-time vendor pass</Link> : null}
          <button type="button" className="card split" data-testid="emergency-open" onClick={() => setEmergency(true)} style={{ background: '#FEF2F2', borderColor: '#FECACA', textAlign: 'left' }}>
            <span>
              <strong style={{ color: '#991B1B' }}>🚨 Emergency Shutoffs & Contacts</strong>
              <div className="muted">Water valve, super, vet, pediatric</div>
            </span>
            <span style={{ color: '#991B1B', fontWeight: 800 }}>Open ›</span>
          </button>
        </section>
      ) : null}

      {tab === 'book' ? (
        <>
          {!helper ? (
            <section className="card stack" data-testid="home-providers">
              <div className="split">
                <div className="cluster" style={{ gap: 8, alignItems: 'center' }}>
                  <h2 style={{ margin: 0 }}>Providers</h2>
                  <Link to="/providers/new" className="hb-pill" data-testid="add-category-providers">Add Provider</Link>
                </div>
                <Link to="/schedule" className="hb-pill" data-testid="providers-schedule-link">Schedule ›</Link>
              </div>
              {altDemoProperty ? (
                <div className="tree-children">
                  {altDemoProperty.providers.map((provider) => (
                    <Link key={provider.id} to="/people" className="v3-tree-row">
                      <span className="person" style={{ gap: 10, minWidth: 0 }}>
                        <PhotoAvatar name={provider.name} emoji={provider.emoji} tone={provider.tone} size={34} />
                        <span style={{ minWidth: 0 }}>
                          <strong>{provider.name}</strong> · {provider.trade}
                          <span className="muted" style={{ display: 'block', fontSize: 13 }}>{provider.next}</span>
                        </span>
                      </span>
                      <span className="hb-pill">{provider.status}</span>
                    </Link>
                  ))}
                </div>
              ) : !demo && access.error ? (
                <AccessLookupNotice message={access.error} onRetry={access.retry} />
              ) : !demo && !access.ready ? (
                <p className="muted" style={{ margin: 0 }}>Loading providers.</p>
              ) : activeProviders.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>No providers yet. Tap Add Provider to add your first domestic helper.</p>
              ) : (
                <div className="tree-children">
                  {activeProviders.map((provider) => {
                    const live = liveVisits.find((visit) => visit.spId === provider.id);
                    const next = upcomingVisits.find((visit) => visit.spId === provider.id);
                    const photo = DEMO_PROVIDER_PHOTOS[provider.id];
                    const tradeText = tradeLabel(provider.trade ?? tradeFromKind(provider.kind));
                    const arrivalText = live
                      ? liveVisitLabel(live)
                      : next
                        ? `Next ${formatRange(next.start, next.end)}`
                        : 'No upcoming visit';
                    return (
                      <Link key={provider.id} to={`/providers/${provider.id}`} className="v3-tree-row">
                        <span className="person" style={{ gap: 10, minWidth: 0 }}>
                          <PhotoAvatar
                            name={provider.name}
                            src={provider.photo}
                            emoji={demo ? photo?.emoji : undefined}
                            tone={photo?.tone ?? (live ? 'sage' : 'warn')}
                            size={34}
                          />
                          <span style={{ minWidth: 0 }}>
                            <strong>{provider.name}</strong> · {tradeText}
                            <span className="muted" style={{ display: 'block', fontSize: 13 }}>{arrivalText}</span>
                          </span>
                        </span>
                        <span className={`hb-pill${live ? ' hb-pill-onsite' : next?.status === 'awaiting' ? ' hb-pill-warn' : ''}`}>
                          {live ? 'On Site' : next ? (next.status === 'awaiting' ? 'Awaiting' : 'Scheduled') : (demo ? 'Active' : providerWaitingForEmail(access.statusFor(provider.id), provider.pendingEmailVerification) ? providerAccessLabel('pending_email') : providerAccessLabel(access.statusFor(provider.id)))}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>
          ) : null}

          <div className="homebook-search">
            <input className="inline-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter notes, rooms, items…" aria-label="Filter notes, rooms, items" />
          </div>
          {categoryParam ? (
            <div className="cluster">
              <span className="hb-pill">Category: {categoryParam.replace(/_/g, ' ')}</span>
              <button
                type="button"
                className="btn btn-small btn-ghost"
                onClick={() => {
                  const next = new URLSearchParams(params);
                  next.delete('category');
                  setParams(next);
                }}
              >
                Clear filter
              </button>
            </div>
          ) : null}
          <div className="trade-chips">
            <button type="button" className={`hb-pill${trade === 'all' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('all')}>All Trades</button>
            {demo ? (
              <>
                <button type="button" className={`hb-pill${trade === 'cleaner' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('cleaner')}>Cleaner</button>
                <button type="button" className={`hb-pill${trade === 'dog_walker' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('dog_walker')}>Walker</button>
                <button type="button" className={`hb-pill${trade === 'piano_teacher' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('piano_teacher')}>Tutor</button>
              </>
            ) : [...new Map(state.providers.filter(isListedProvider).map((provider) => [provider.kind, provider])).values()].slice(0, 3).map((provider) => (
              <button key={provider.kind} type="button" className={`hb-pill${trade === provider.kind ? ' hb-pill-dark' : ''}`} onClick={() => setTrade(provider.kind)}>
                {kindLabel(provider.kind)}
              </button>
            ))}
          </div>
          <section className="card stack" data-testid="room-guide">
            {(() => {
              const roomRows = roomsInBookGroup(rooms, roomsGroup);
              const shownRooms = demo
                ? ['kitchen', 'laundry', 'piano'].flatMap((id) => roomRows.filter((room) => room.id === id))
                : roomRows;
              const familyMembers = (state.householdMembers ?? []).filter((member) => member.kind !== 'pet');
              const petMembers = (state.householdMembers ?? []).filter((member) => member.kind === 'pet');
              const petRooms = roomsInBookGroup(rooms, petsGroup);
              const untaggedRooms = notes.filter((item) => noteGroupForItem(item) === 'rooms_large_items' && !shownRooms.some((room) => noteBelongsToRoom(item, room)));
              const untaggedFamilyPets = notes.filter((item) => {
                const group = noteGroupForItem(item);
                if (group !== 'family' && group !== 'pets') return false;
                if (familyMembers.some((member) => noteBelongsToMember(item, member))) return false;
                if (petMembers.some((member) => noteBelongsToMember(item, member))) return false;
                if (petRooms.some((room) => noteBelongsToRoom(item, room))) return false;
                return true;
              });
              return (
                <>
                  <article className="stack" data-testid="homebook-group-rooms_large_items">
                    <div className="split">
                      <strong>▾ Rooms/Large Items</strong>
                      {!helper ? (
                        <Link to="/knowledge/new?group=rooms_large_items" className="hb-pill" data-testid="add-category-rooms_large_items">
                          {CATEGORY_ADD_LABEL.rooms_large_items}
                        </Link>
                      ) : null}
                    </div>
                    <div className="tree-children">
                      {altDemoProperty ? (
                        altDemoProperty.rooms.map((room) => (
                          <div key={room.id} className="v3-tree-row">
                            <span><strong>{room.label}</strong> · {room.blurb}</span>
                            <span className="hb-pill" data-testid={`note-count-room-${room.id}`}>0 notes</span>
                          </div>
                        ))
                      ) : (
                        <>
                          {shownRooms.map((room) => {
                            const count = notesForRoom(notes, room).length;
                            return (
                              <Link key={room.id} to={`/house?room=${room.id}`} className="v3-tree-row">
                                <span><strong>{demo && room.id === 'piano' ? 'Living' : room.label}</strong> · {demo && room.id === 'piano' ? 'Piano & Plants' : room.blurb}</span>
                                <span className="hb-pill" data-testid={`note-count-room-${room.id}`}>{noteCountLabel(count)}</span>
                              </Link>
                            );
                          })}
                          {untaggedRooms.map((item) => (
                            <Link key={item.id} to={`/knowledge/${item.id}`} className="v3-tree-row">
                              <span><strong>{item.title}</strong></span>
                            </Link>
                          ))}
                        </>
                      )}
                    </div>
                  </article>
                  <article className="stack" data-testid="homebook-group-family_pets">
                    <div className="split">
                      <strong>▾ Family/Pets</strong>
                      {!helper ? (
                        <Link to="/knowledge/new?group=family_pets" className="hb-pill" data-testid="add-category-family-pets">
                          Add Family/Pet
                        </Link>
                      ) : null}
                    </div>
                    <div className="tree-children" data-testid="homebook-group-family">
                      {familyMembers.map((member) => {
                        const count = notesForMember(notes, member).length;
                        return (
                          <Link key={member.id} to={`/house?member=${member.id}`} className="v3-tree-row">
                            <span><strong>{member.name}</strong>{member.detail ? ` · ${member.detail}` : ''}</span>
                            <span className="hb-pill" data-testid={`note-count-member-${member.id}`}>{noteCountLabel(count)}</span>
                          </Link>
                        );
                      })}
                    </div>
                    <div className="tree-children" data-testid="homebook-group-pets">
                      {petRooms.map((room) => {
                        const count = notesForRoom(notes, room).length;
                        return (
                          <Link key={room.id} to={`/house?room=${room.id}`} className="v3-tree-row">
                            <span><strong>{room.label}</strong> · {room.blurb}</span>
                            <span className="hb-pill" data-testid={`note-count-room-${room.id}`}>{noteCountLabel(count)}</span>
                          </Link>
                        );
                      })}
                      {petMembers.map((member) => {
                        const count = notesForMember(notes, member).length;
                        return (
                          <Link key={member.id} to={`/house?member=${member.id}`} className="v3-tree-row">
                            <span><strong>{member.name}</strong>{member.detail ? ` · ${member.detail}` : ''}</span>
                            <span className="hb-pill" data-testid={`note-count-member-${member.id}`}>{noteCountLabel(count)}</span>
                          </Link>
                        );
                      })}
                      {untaggedFamilyPets.map((item) => (
                        <Link key={item.id} to={`/knowledge/${item.id}`} className="v3-tree-row">
                          <span><strong>{item.title}</strong></span>
                        </Link>
                      ))}
                    </div>
                  </article>
                  <TaskGroup
                    items={altDemoProperty ? [] : notes.filter(isTask)}
                    helperSpId={helper ? state.activeSpId : ''}
                    filtered={Boolean(query || categoryParam || trade !== 'all')}
                  />
                </>
              );
            })()}
          </section>
          <div data-testid="my-home-notes" hidden={demo}>
            {state.items.filter((item) => /laundry/i.test(item.title ?? '')).map((item) => (
              <Link key={item.id} to={`/knowledge/${item.id}`}>{item.title}</Link>
            ))}
          </div>
          {!helper ? (
            <form className="add-room-row" data-testid="add-room" hidden={demo} onSubmit={(event) => {
              event.preventDefault();
              const input = (event.currentTarget.elements.namedItem('room') as HTMLInputElement | null);
              const next = rooms;
              const label = input?.value.trim() ?? '';
              if (!label) return;
              const named = addNamedRoom(next, label);
              const addedId = named.length > next.length ? named[named.length - 1]?.id : '';
              persistRooms(named.map((room) => room.id === addedId && !room.blurb ? { ...room, blurb: 'New room' } : room));
              if (input) input.value = '';
            }}>
              <input name="room" placeholder="Kitchen" aria-label="Room name" />
              <button type="submit" className="btn btn-small">Add room</button>
            </form>
          ) : null}
          {rooms.length === 0 ? <p className="empty">No rooms yet.</p> : null}
          <div data-testid="access-vault" hidden />
        </>
      ) : null}

      {tab === 'onetime' ? (
        <section className="stack">
          {oneTime.map((note) => (
            <article key={note.id} className="card" style={{ borderColor: '#F59E0B', background: '#FFFBEB' }}>
              <div className="split"><strong style={{ color: '#92400E' }}>Today only</strong><span className="hb-pill hb-pill-warn">Expires after visit</span></div>
              <p>{note.body}</p>
              {canRemove ? (
                <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirmOneTimeId(note.id)}>
                  Remove
                </button>
              ) : null}
            </article>
          ))}
          {!helper ? <Link className="btn" to="/knowledge/new?once=1">New 1-time note</Link> : null}
        </section>
      ) : null}

      {tab === 'packets' ? (
        <section className="stack" data-testid="homebook-packets">
          <div className="card stack">
            <div className="split">
              <div>
                <strong>What each provider trade sees</strong>
                <div className="muted">Role-gated packets carry over automatically to new providers.</div>
              </div>
              <Link to="/visibility" className="hb-pill">Visibility matrix ›</Link>
            </div>
            <div className="cluster">
              {([
                ['cleaner', `Cleaner (${cleanerCount})`],
                ['dog_walker', `Dog walker (${walkerCount})`],
                ['piano_teacher', `Piano tutor (${tutorCount})`],
              ] as const).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  className={`chip-button${packetKind === kind ? ' chip-on' : ''}`}
                  aria-pressed={packetKind === kind}
                  onClick={() => setPacketKind(kind)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="card stack">
            <div className="split">
              <strong>{kindLabel(packetKind)} packet · {activePacket.specific.length + activePacket.universal.length} notes</strong>
              <Link to={`/packet/${packetKind}`} className="hb-pill">Full packet ›</Link>
            </div>
            {[...activePacket.specific, ...activePacket.universal].length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>No notes tagged for this trade yet.</p>
            ) : (
              [...activePacket.specific, ...activePacket.universal].map((item) => (
                <Link key={item.id} to={`/knowledge/${item.id}`} className="v3-tree-row">
                  <span><strong>{item.title}</strong>{item.detail ? ` · ${item.detail}` : ''}</span>
                  <span className="hb-pill">{activePacket.specific.some((row) => row.id === item.id) ? kindLabel(packetKind) : 'All'}</span>
                </Link>
              ))
            )}
          </div>
        </section>
      ) : null}

      {tab === 'pending' ? (
        <section className="stack">
          {pending.length === 0 ? <p className="empty">No pending provider suggestions.</p> : null}
          {pending.map((proposal) => (
            <Link key={proposal.id} to="/knowledge/proposals" className="card card-link hb-card-sage">
              <strong>{proposal.title}</strong>
              <div className="muted">{proposal.body}</div>
            </Link>
          ))}
        </section>
      ) : null}

      {emergency ? <EmergencySheet rows={sheet} onClose={() => setEmergency(false)} /> : null}
      {bookingOpen ? <BookVisitModal onClose={() => setBookingOpen(false)} /> : null}
      {confirmOneTimeId ? (
        <Modal title="Remove 1-time note" onClose={() => setConfirmOneTimeId('')}>
          <h2>Remove this 1-time note?</h2>
          <p className="muted">{oneTimeRemovalSummary()}</p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                if (!removeOneTimeNote(confirmOneTimeId)) {
                  toast('Could not save on this device.');
                  return;
                }
                setConfirmOneTimeId('');
                toast('1-time note removed');
              }}
            >
              Remove note
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmOneTimeId('')}>Keep it</button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function TaskGroup({ items, helperSpId, filtered }: { items: KbItem[]; helperSpId: string; filtered: boolean }) {
  const { state } = useStore();
  const { assigned, byKind } = groupTasks(items);
  const row = (item: KbItem) => (
    <Link key={item.id} to={`/knowledge/${item.id}`} className="v3-tree-row" data-testid={`task-row-${item.id}`}>
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
        <strong style={item.taskDoneAt ? { textDecoration: 'line-through' } : undefined}>{item.title}</strong>
        {item.taskSpId ? <span className="muted" style={{ display: 'block', fontSize: 13 }}>{taskAssigneeLabel(item, state.providers, helperSpId)}</span> : null}
      </span>
      <span className={`hb-pill${item.taskDoneAt ? ' hb-pill-muted' : ''}`}>{item.taskDoneAt ? 'Done' : 'To do'}</span>
    </Link>
  );
  return (
    <article className="stack" data-testid="homebook-group-tasks">
      <div className="split">
        <strong>▾ Tasks</strong>
        <span className="cluster" style={{ gap: 6, flexWrap: 'nowrap' }}>
          <span className="hb-pill" data-testid="task-count">{taskCountLabel(items)}</span>
          {!helperSpId ? <Link to="/knowledge/new?group=tasks" className="hb-pill" data-testid="add-category-tasks">Add Task</Link> : null}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          {filtered ? 'No tasks match.' : helperSpId ? 'No tasks for you in this home.' : 'No tasks yet. Add one and assign it to a provider.'}
        </p>
      ) : null}
      {assigned.length ? <div className="tree-children" data-testid="tasks-assigned">{assigned.map(row)}</div> : null}
      {byKind.map((group) => (
        <div key={group.label} className="stack" style={{ gap: 6 }} data-testid={`tasks-kind-${group.kind ?? 'none'}`}>
          <span className="muted" style={{ fontSize: 13 }}>{group.kind ? `Any ${group.label}` : group.label}</span>
          <div className="tree-children">{group.items.map(row)}</div>
        </div>
      ))}
    </article>
  );
}

function spacedDoorCode(value: string): string {
  const compact = value.replace(/\s+/g, '');
  if (!compact) return '';
  return `# ${compact.replace(/#/g, '').split('').join(' ')}`;
}
