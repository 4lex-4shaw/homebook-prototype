import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BookVisitModal } from '../components/BookVisitModal';
import { EmergencySheet } from '../components/EmergencySheet';
import { PhotoHotspotEditor } from '../components/PhotoHotspotEditor';
import { PhotoHotspotViewer } from '../components/PhotoHotspotViewer';
import { RestockQueue } from '../components/RestockQueue';
import { TranslatedText } from '../components/TranslatedText';
import { currentVisitLock } from '../components/VaultPanel';
import { HomeTopBar, ScreenHeader } from '../components/V3Header';
import { WifiQrCard } from '../components/WifiQrCard';
import { ALEX_ID, HOME_CLIENT_ID, alex, providerById } from '../data/load';
import { helperLanguageFor } from '../lib/translate';
import { useHousehold } from '../lib/householdContext';
import { helperSeesVault } from '../lib/permissions';
import { cacheMedia, mediaSrc, resolveDisplaySrc } from '../lib/media';
import { PhotoImg } from '../components/PhotoImg';
import { HomePhotoAdd } from '../components/HomePhotoAdd';
import { HOMEBOOK_ROOM_GROUPS, bookGroupForRoom, roomById, roomsInBookGroup, type RoomGuide } from '../lib/rooms';
import { noteAppliesTo, instructionsFor } from '../lib/homeNotes';
import { noteGroupForItem } from '../lib/noteCategories';
import { splitPacket } from '../lib/packet';
import { openIssues } from '../lib/restock';
import { useStore } from '../lib/store';
import { formatRange, greeting } from '../lib/time';
import { clipFileProblem } from '../lib/videoClip';
import { addNamedRoom, collectHomePhotos, homeRepoFingerprint, MY_HOME_LABEL } from '../lib/myHome';
import { canRemoveHomeEntries, oneTimeRemovalSummary, roomPhotos, roomRemovalSummary, roomWithoutClip, roomWithoutPhoto } from '../lib/homeRemoval';
import { Modal, useToast } from '../components/ui';
import { proposalsWaitingOnHomeowner } from '../lib/kbProposals';
import { kindLabel, type SpKind } from '../lib/types';
import { visitsInProgress, liveVisitLabel } from '../lib/visitLive';
import { parseWifiSecret } from '../lib/wifiQr';
import {
  DEMO_VAULT_PIN,
  registerVaultPasskey,
  unlockWithPasskey,
  webAuthnAvailable,
} from '../lib/vaultCrypto';
import { demoVault, ensureDemoVault, openEncryptedVault, persistEncryptedVault, readStoredVault, writeVaultSettings } from '../lib/vault';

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

export function HouseHome({ embedded = false }: { embedded?: boolean }) {
  const { state, saveRooms, removeRoom, removeOneTimeNote } = useStore();
  const { demo, name, address } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const roomId = params.get('room') ?? '';
  const categoryParam = params.get('category') ?? '';
  const rawTab = params.get('tab') as BookTab | null;
  const tab: BookTab = rawTab && ['book', 'access', 'onetime', 'packets', 'pending'].includes(rawTab) ? rawTab : 'book';
  const helper = state.persona === 'provider';
  const canRemove = canRemoveHomeEntries(state.persona);
  const clientId = demo ? ALEX_ID : HOME_CLIENT_ID;
  const [visitWindowLock, setVisitWindowLock] = useState(() => currentVisitLock());
  const windowOpen = !helper || helperSeesVault({
    helperId: state.activeSpId,
    visits: state.visits,
    clientId,
    visitWindowLock,
  });
  const [emergency, setEmergency] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [todayOpen, setTodayOpen] = useState(true);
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
  const photos = useMemo(() => collectHomePhotos(state), [state]);
  const fingerprint = homeRepoFingerprint(state);
  const pending = proposalsWaitingOnHomeowner(state.kbProposals);
  const queueOpen = openIssues(state.issues);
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
  const upcomingVisits = useMemo(() => (
    ownerVisits
      .filter((visit) => (visit.status === 'scheduled' || visit.status === 'awaiting') && +new Date(visit.end) >= Date.now() - 60 * 60_000)
      .sort((a, b) => +new Date(a.start) - +new Date(b.start))
      .slice(0, 3)
  ), [ownerVisits]);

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
  const notes = state.items.filter((item) => {
    if (helper && (!helperProvider || !noteAppliesTo(item, helperProvider))) return false;
    if (categoryParam && item.category !== categoryParam) return false;
    if (query && !`${item.title} ${item.body}`.toLowerCase().includes(query.toLowerCase())) return false;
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
          {canRemove && roomPhotos(selected).length ? (
            <div className="stack" data-testid="room-photo-list">
              {roomPhotos(selected).map((photo) => (
                <div key={photo.id} className="split">
                  <span className="muted">{photo.caption || selected.label}</span>
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirmPhotoId(photo.id)}>
                    Remove photo
                  </button>
                </div>
              ))}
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
        {(demo && selected.id === 'kitchen' ? [
          { id: notes.find((item) => item.id === 'kb-kitchen')?.id ?? 'kb-kitchen', title: 'Espresso Machine Descale', body: 'Only wipe steam wand with damp microfiber cloth — never put portafilter in dishwasher.', audience: 'Cleaner', by: 'Updated by Sarah (Co-owner) · Permanent' },
          { id: notes.find((item) => item.id === 'kb-trash')?.id ?? 'kb-trash', title: 'Trash & Compost Bins', body: 'Under-sink right bin is compost. Chute is down the hall by elevator B.', audience: 'Cleaner', by: '' },
        ] : notes.filter((item) => item.category === selected.category).map((item, index) => ({ id: item.id, title: `${index + 1}. ${item.title}`, body: item.body, audience: item.audience.includes('all') ? 'All Providers' : item.audience.map((id) => kindLabel(id)).join(' · '), by: '' }))).map((item, index) => (
          <Link key={`${item.id}-${index}`} to={`/knowledge/${item.id}`} className="card card-link stack">
            <div className="split">
              <strong>{demo && selected.id === 'kitchen' ? `${index + 1}. ${item.title}` : item.title}</strong>
              <span className={`hb-pill${item.audience === 'All Providers' ? ' hb-pill-dark' : ''}`}>{item.audience}</span>
            </div>
            {demo && selected.id === 'kitchen' ? <p style={{ margin: 0 }}>{item.body}</p> : <TranslatedText text={item.body} to={language} />}
            {item.by ? <div className="muted">{item.by}</div> : null}
          </Link>
        ))}
        <section className="stack" data-testid="home-photos" hidden>
          <div className="photo-grid" data-testid="home-photo-grid">
            {photos.map((photo) => (
              <figure className="photo card" key={`${photo.source}-${photo.id}`} style={{ margin: 0 }}>
                <PhotoImg src={photo.src} alt={photo.caption} />
              </figure>
            ))}
          </div>
        </section>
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
  const attentionCount = pending.length + queueOpen.length;
  const activePacket = splitPacket(state.items, packetKind);
  const cleanerCount = splitPacket(state.items, 'cleaner').specific.length + splitPacket(state.items, 'cleaner').universal.length;
  const walkerCount = splitPacket(state.items, 'dog_walker').specific.length + splitPacket(state.items, 'dog_walker').universal.length;
  const tutorCount = splitPacket(state.items, 'piano_teacher').specific.length + splitPacket(state.items, 'piano_teacher').universal.length;

  return (
    <div className="stack-lg" data-testid="house-home" data-home-repo={fingerprint} data-photo-count={String(photos.length)} data-note-count={String(state.items.length)}>
      <span data-testid="my-home" hidden>{MY_HOME_LABEL}</span>
      {!embedded ? <HomeTopBar /> : null}

      {/* Unified Right Now command strip (merged from Today tab) */}
      {!helper && !embedded ? (
        <section className="stack" data-testid="right-now-strip">
          <div className="card hero stack" style={{ gap: 10 }}>
            <div className="split">
              <div>
                <p className="kicker" style={{ color: '#d7ecdf', marginBottom: 2 }}>
                  {greeting()}
                </p>
                <h1 className="page-title" style={{ margin: 0 }}>
                  {demo ? `${alex.neighborhood} · Apt 4B` : (name || 'Your Homebook')}
                </h1>
                <p className="lede" style={{ margin: '2px 0 0', fontSize: 14 }}>
                  {demo ? `${alex.address}. Notes, visits, and access in one place.` : (address || 'Notes, visits, and access in one place.')}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-small btn-ghost"
                onClick={() => setTodayOpen((value) => !value)}
              >
                {todayOpen ? 'Hide today' : `Today${attentionCount ? ` (${attentionCount})` : ''}`}
              </button>
            </div>
            <div className="quick-actions">
              <button
                type="button"
                className="btn"
                style={{ background: '#F7F6F1', color: '#165B33' }}
                onClick={() => setBookingOpen(true)}
              >
                Book a visit
              </button>
              <Link to="/knowledge/new" className="btn btn-ghost">+ Note</Link>
              <Link to="/messages" className="btn btn-ghost">Message</Link>
              <button type="button" className="btn btn-ghost" onClick={() => setEmergency(true)}>Emergency</button>
            </div>
          </div>

          {liveVisits.map((visit) => (
            <Link key={visit.id} to={`/visits/${visit.id}`} className="card card-link split" data-testid="live-visit-banner">
              <div>
                <strong>{providerById(visit.spId)?.name} is here</strong>
                <div className="muted">{liveVisitLabel(visit)}</div>
              </div>
              <span className="hb-pill hb-pill-onsite">On Site</span>
            </Link>
          ))}

          {todayOpen ? (
            <div className="grid-2">
              <section className="card stack">
                <div className="split">
                  <h2 style={{ margin: 0 }}>Coming up</h2>
                  <Link to="/schedule" className="hb-pill">Schedule ›</Link>
                </div>
                {upcomingVisits.length === 0 ? (
                  <p className="muted" style={{ margin: 0 }}>Nothing on the calendar. Tap Book a visit to schedule.</p>
                ) : (
                  upcomingVisits.map((visit) => {
                    const provider = providerById(visit.spId);
                    return (
                      <Link key={visit.id} to={`/visits/${visit.id}`} className="v3-tree-row">
                        <span>
                          <strong>{provider?.name ?? visit.title ?? 'Visit'}</strong>
                          <span className="muted" style={{ display: 'block', fontSize: 13 }}>
                            {formatRange(visit.start, visit.end)}
                          </span>
                        </span>
                        <span className={`hb-pill${visit.status === 'awaiting' ? ' hb-pill-warn' : ''}`}>
                          {visit.status === 'awaiting' ? 'Awaiting' : 'Scheduled'}
                        </span>
                      </Link>
                    );
                  })
                )}
              </section>

              <div className="stack">
                {pending.length > 0 ? (
                  <Link to="/knowledge/proposals" className="hb-card-sage card-link split">
                    <div>
                      <strong>{pending.length} pending Homebook {pending.length === 1 ? 'proposal' : 'proposals'}</strong>
                      <div className="muted">{pending[0]?.title}</div>
                    </div>
                    <span className="hb-pill hb-pill-warn">Review ›</span>
                  </Link>
                ) : null}
                <RestockQueue />
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Persistent Homebook sub-tabs (never hidden when switching to Access) */}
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
              <span className="hb-pill" style={{ background: unlocked && windowOpen ? '#22C55E' : '#E6F3EC', color: '#0E3B23' }}>{unlocked && windowOpen ? 'Unlocked' : 'Locked'}</span>
            </div>
            {!windowOpen ? (
              <p data-testid="vault-helper-locked">Codes open 30 minutes before a visit and close 30 minutes after.</p>
            ) : unlocked ? (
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
          {!helper ? (
            <div className="card split vault-lock-toggle">
              <span>
                <strong>Visit-Window Auto-Lock</strong>
                <div className="muted">SPs see codes 30m before → 30m after</div>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={visitWindowLock}
                aria-label="Visit-Window Auto-Lock"
                className={`hb-toggle${visitWindowLock ? '' : ' off'}`}
                onClick={() => {
                  writeVaultSettings({ visitWindowLock: !visitWindowLock });
                  setVisitWindowLock(!visitWindowLock);
                }}
              />
            </div>
          ) : null}
          {windowOpen && unlocked ? (
            <div className="card split">
              <div>
                <strong>Home Wi-Fi</strong>
                <div className="hb-mono" style={{ color: '#165B33' }}>{demo ? 'Chelsea4B_5G' : wifi ? `${parseWifiSecret(wifi.body)?.ssid} · ${parseWifiSecret(wifi.body)?.password}` : 'No Wi-Fi saved'}</div>
                <div className="muted">Tap to copy or scan QR</div>
              </div>
              {demo ? <WifiQrCard value="Chelsea4B_5G · homebook" compact /> : wifi ? <WifiQrCard value={wifi.body} compact /> : null}
            </div>
          ) : (
            <div className="card"><strong>Home Wi-Fi</strong><div className="muted">Wi-Fi opens with the visit window.</div></div>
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
          <div className="homebook-search">
            <input className="inline-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter notes, rooms, pets…" aria-label="Filter notes, rooms, pets" />
            {!helper ? <Link to="/knowledge/new" className="hb-pill homebook-note">+ Note</Link> : null}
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
            <button type="button" className={`hb-pill${trade === 'all' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('all')}>All Trades ({state.items.length})</button>
            {demo ? (
              <>
                <button type="button" className={`hb-pill${trade === 'cleaner' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('cleaner')}>Cleaner ({cleanerCount})</button>
                <button type="button" className={`hb-pill${trade === 'dog_walker' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('dog_walker')}>Walker ({walkerCount})</button>
                <button type="button" className={`hb-pill${trade === 'piano_teacher' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('piano_teacher')}>Tutor ({tutorCount})</button>
              </>
            ) : [...new Map(state.providers.filter((provider) => !provider.removedAt).map((provider) => [provider.kind, provider])).values()].slice(0, 3).map((provider) => (
              <button key={provider.kind} type="button" className={`hb-pill${trade === provider.kind ? ' hb-pill-dark' : ''}`} onClick={() => setTrade(provider.kind)}>
                {kindLabel(provider.kind)} ({instructionsFor(state.items, provider).length})
              </button>
            ))}
          </div>
          <section className="stack" data-testid="room-guide">
            {HOMEBOOK_ROOM_GROUPS.map((group) => {
              const groupRooms = roomsInBookGroup(rooms, group);
              const shownRooms = demo && group.id === 'rooms_large_items'
                ? ['kitchen', 'laundry', 'piano'].flatMap((id) => groupRooms.filter((room) => room.id === id))
                : groupRooms;
              const groupNotes = notes.filter((item) => noteGroupForItem(item) === group.id);
              const familyMembers = group.id === 'family'
                ? (state.householdMembers ?? []).filter((member) => member.kind !== 'pet')
                : [];
              const petMembers = group.id === 'pets'
                ? (state.householdMembers ?? []).filter((member) => member.kind === 'pet')
                : [];
              const extraNotes = groupNotes;
              const listedCount = shownRooms.length + familyMembers.length + petMembers.length + extraNotes.length;
              const badge = groupNotes.length
                ? `${groupNotes.length} notes`
                : listedCount
                  ? `${listedCount} ${listedCount === 1 ? 'item' : 'items'}`
                  : '0 notes';
              return (
                <article key={group.id} className="card stack" data-testid={`homebook-group-${group.id}`}>
                  <div className="split">
                    <strong>▾ {group.label}</strong>
                    <span className="hb-pill hb-pill-muted">{badge}</span>
                  </div>
                  <div className="tree-children">
                    {shownRooms.map((room) => (
                      <Link key={room.id} to={`/house?room=${room.id}`} className="v3-tree-row">
                        <span><strong>{demo && room.id === 'piano' ? 'Living' : room.label}</strong> · {demo && room.id === 'piano' ? 'Piano & Plants' : room.blurb}</span>
                        <span className="hb-pill">{demo && room.id === 'piano' ? 'Cleaner' : kindLabel((room.category === 'pets' ? 'dog_walker' : room.category === 'family' ? 'babysitter' : 'cleaner') as never)}</span>
                      </Link>
                    ))}
                    {familyMembers.map((member) => (
                      <Link key={member.id} to="/household" className="v3-tree-row">
                        <span><strong>{member.name}</strong>{member.detail ? ` · ${member.detail}` : ''}</span>
                        <span className="hb-pill">Family</span>
                      </Link>
                    ))}
                    {petMembers.map((member) => (
                      <Link key={member.id} to="/household" className="v3-tree-row">
                        <span><strong>{member.name}</strong>{member.detail ? ` · ${member.detail}` : ''}</span>
                        <span className="hb-pill">Pets</span>
                      </Link>
                    ))}
                    {extraNotes.map((item) => (
                      <Link key={item.id} to={`/knowledge/${item.id}`} className="v3-tree-row">
                        <span><strong>{item.title}</strong>{item.detail ? ` · ${item.detail}` : ''}</span>
                        <span className="hb-pill">{item.detail?.trim() || 'Note'}</span>
                      </Link>
                    ))}
                  </div>
                </article>
              );
            })}
          </section>
          <section className="stack" data-testid="home-photos" hidden={demo}>
            <div className="split">
              <h2 style={{ margin: 0 }}>Home photos</h2>
              <Link to="/home-profile" className="hb-pill">Home profile</Link>
            </div>
            {!helper ? <HomePhotoAdd rooms={rooms} selectedRoomId={rooms[0]?.id} homeState={state} onSaved={keepHomePhoto} /> : null}
            {photos.length === 0 ? <p className="empty">No photos yet.</p> : (
              <div className="photo-grid" data-testid="home-photo-grid">
                {photos.map((photo) => (
                  <figure className="photo card" key={`${photo.source}-${photo.id}`} style={{ margin: 0 }}>
                    <PhotoImg src={photo.src} alt={photo.caption} />
                    <figcaption className="muted">{photo.caption}</figcaption>
                  </figure>
                ))}
              </div>
            )}
          </section>
          <div data-testid="my-home-notes" hidden={demo}>
            {state.items.filter((item) => /laundry/i.test(item.title)).map((item) => (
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

function spacedDoorCode(value: string): string {
  const compact = value.replace(/\s+/g, '');
  if (!compact) return '';
  return `# ${compact.replace(/#/g, '').split('').join(' ')}`;
}
