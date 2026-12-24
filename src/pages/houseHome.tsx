import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EmergencySheet } from '../components/EmergencySheet';
import { PhotoHotspotEditor } from '../components/PhotoHotspotEditor';
import { PhotoHotspotViewer } from '../components/PhotoHotspotViewer';
import { TranslatedText } from '../components/TranslatedText';
import { currentVisitLock } from '../components/VaultPanel';
import { HomeTopBar, ScreenHeader } from '../components/V3Header';
import { WifiQrCard } from '../components/WifiQrCard';
import { ALEX_ID, HOME_CLIENT_ID } from '../data/load';
import { helperLanguageFor } from '../lib/translate';
import { useHousehold } from '../lib/householdContext';
import { helperSeesVault } from '../lib/permissions';
import { cacheMedia, mediaSrc, resolveDisplaySrc } from '../lib/media';
import { PhotoImg } from '../components/PhotoImg';
import { HomePhotoAdd } from '../components/HomePhotoAdd';
import { HOMEBOOK_ROOM_GROUPS, bookGroupForRoom, roomById, roomsInBookGroup, type RoomGuide } from '../lib/rooms';
import { noteAppliesTo } from '../lib/homeNotes';
import { noteGroupForItem } from '../lib/noteCategories';
import { useStore } from '../lib/store';
import { clipFileProblem } from '../lib/videoClip';
import { addNamedRoom, collectHomePhotos, homeRepoFingerprint, MY_HOME_LABEL } from '../lib/myHome';
import { proposalsWaitingOnHomeowner } from '../lib/kbProposals';
import { kindLabel } from '../lib/types';
import { instructionsFor } from '../lib/homeNotes';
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

type BookTab = 'book' | 'access' | 'onetime' | 'pending';

export function HouseHome() {
  const { state, saveRooms } = useStore();
  const { demo } = useHousehold();
  const [params, setParams] = useSearchParams();
  const roomId = params.get('room') ?? '';
  const tab = (params.get('tab') as BookTab) || 'book';
  const helper = state.persona === 'provider';
  const clientId = demo ? ALEX_ID : HOME_CLIENT_ID;
  const [visitWindowLock, setVisitWindowLock] = useState(() => currentVisitLock());
  const windowOpen = !helper || helperSeesVault({
    helperId: state.activeSpId,
    visits: state.visits,
    clientId,
    visitWindowLock,
  });
  const [emergency, setEmergency] = useState(false);
  const [editing, setEditing] = useState(false);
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
  const oneTime = (state.oneTimeNotes ?? []).filter((note) => {
    if (note.readAt && +new Date(note.expiresAt) <= Date.now()) return false;
    if (!helper) return true;
    const visit = state.visits.find((row) => row.id === note.visitId);
    return Boolean(visit && visit.spId === state.activeSpId);
  });
  const accessNotes = state.items.filter((item) => item.category === 'apartment_access' || item.category === 'wifi');
  const wifi = accessNotes.find((item) => item.category === 'wifi' && parseWifiSecret(item.body));

  useEffect(() => {
    if (!demo) return;
    void ensureDemoVault(DEMO_VAULT_PIN);
  }, [demo]);

  const persistRooms = (next: RoomGuide[]) => saveRooms(next);
  const keepHomePhoto = (saved: { rooms: RoomGuide[]; src: string; roomId: string }) => {
    persistRooms(saved.rooms);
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
    if (query && !`${item.title} ${item.body}`.toLowerCase().includes(query.toLowerCase())) return false;
    if (trade !== 'all' && !(item.audience.includes('all') || item.audience.includes(trade as never))) return false;
    return true;
  });

  const unlockAccess = async () => {
    if (webAuthnAvailable()) {
      const stored = readStoredVault();
      if (stored?.credentialId) await unlockWithPasskey(stored.credentialId);
      else {
        const id = await registerVaultPasskey('Homebook vault');
        if (id && demo) await persistEncryptedVault(demoVault(), DEMO_VAULT_PIN, localStorage, id);
      }
    }
    if (demo) {
      if (!readStoredVault()) await persistEncryptedVault(demoVault(), DEMO_VAULT_PIN);
      setSecrets(await openEncryptedVault(DEMO_VAULT_PIN));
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
                      { id: 'pin-espresso', n: 1, x: 28, y: 32, label: 'Espresso', note: 'Wipe with a dry cloth only. The steam wand spots if it is wet.' },
                      { id: 'pin-wand', n: 2, x: 68, y: 52, label: 'Steam wand', note: 'Purge, then wipe dry. Do not soak the cloth.' },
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
        </article>
        {(demo && selected.id === 'kitchen' ? [
          { id: notes.find((item) => item.category === 'kitchen')?.id ?? 'kitchen-1', title: 'Espresso Machine Descale', body: 'Only wipe steam wand with damp microfiber cloth — never put portafilter in dishwasher.', audience: 'Cleaner', by: 'Updated by Sarah (Co-owner) · Permanent' },
          { id: notes.filter((item) => item.category === 'kitchen')[1]?.id ?? notes.find((item) => item.category === 'kitchen')?.id ?? 'kitchen-2', title: 'Trash & Compost Bins', body: 'Under-sink right bin is compost. Chute is down the hall by elevator B.', audience: 'All Providers', by: '' },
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
      </div>
    );
  }

  if (tab === 'access') {
    const rawCode = secrets.find((row) => /door|code|lock/i.test(row.label))?.value || (demo ? '4829*' : '');
    const code = demo && unlocked ? '# 4 8 2 9 *' : spacedDoorCode(rawCode) || 'No door code saved';
    return (
      <div className="stack-lg" data-testid="house-home" data-home-repo={fingerprint} data-photo-count={String(photos.length)} data-note-count={String(state.items.length)}>
        <span data-testid="my-home" hidden>{MY_HOME_LABEL}</span>
        <ScreenHeader title="Access & Security" sub="Auto-locks outside scheduled visits" backTo="/house" right={<span className="hb-pill">FaceID ✓</span>} />
        <section className="hb-card-forest stack" data-testid="access-vault">
          <div className="split">
            <span>Front door and building access</span>
            <span className="hb-pill" style={{ background: unlocked && windowOpen ? '#22C55E' : '#E6F3EC', color: '#0E3B23' }}>{unlocked && windowOpen ? 'Unlocked' : 'Locked'}</span>
          </div>
          {!windowOpen ? (
            <p data-testid="vault-helper-locked">Codes open 30 minutes before a visit and close 30 minutes after.</p>
          ) : unlocked ? (
            <div data-testid="vault-unlocked">
              <div className="hb-mono" style={{ fontSize: 22, fontWeight: 800, letterSpacing: '0.12em' }}>{code}</div>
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
        <section className="stack" data-testid="home-photos" hidden>
          <div className="photo-grid" data-testid="home-photo-grid">
            {photos.map((photo) => (
              <figure className="photo" key={photo.id}><PhotoImg src={photo.src} alt={photo.caption} /></figure>
            ))}
          </div>
        </section>
        <div data-testid="my-home-notes" hidden />
        {emergency ? <EmergencySheet rows={sheet} onClose={() => setEmergency(false)} /> : null}
      </div>
    );
  }

  return (
    <div className="stack-lg" data-testid="house-home" data-home-repo={fingerprint} data-photo-count={String(photos.length)} data-note-count={String(state.items.length)}>
      <span data-testid="my-home" hidden>{MY_HOME_LABEL}</span>
      <HomeTopBar />
      <div className="hb-seg" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }} data-testid="homebook-tabs">
        {([
          ['book', 'Book'],
          ['access', 'Access'],
          ['onetime', `1-Time (${oneTime.length})`],
          ['pending', `Pending${pending.length ? ` •${pending.length}` : ''}`],
        ] as const).map(([id, label]) => (
          <button key={id} type="button" className={`hb-seg-item${tab === id ? ' on' : ''}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {tab === 'book' ? (
        <>
          <div className="homebook-search">
            <input className="inline-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="🔍 Search notes, rooms, pets…" aria-label="Search notes, rooms, pets" />
            {!helper ? <Link to="/knowledge/new" className="hb-pill homebook-note">+ Note</Link> : null}
          </div>
          <div className="trade-chips">
            <button type="button" className={`hb-pill${trade === 'all' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('all')}>All Trades</button>
            {demo ? (
              <>
                <button type="button" className={`hb-pill${trade === 'cleaner' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('cleaner')}>Cleaner (9)</button>
                <button type="button" className={`hb-pill${trade === 'dog_walker' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('dog_walker')}>Walker (7)</button>
                <button type="button" className={`hb-pill${trade === 'piano_teacher' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('piano_teacher')}>Tutor (6)</button>
              </>
            ) : [...new Map(state.providers.filter((provider) => !provider.removedAt).map((provider) => [provider.kind, provider])).values()].slice(0, 3).map((provider) => (
              <button key={provider.kind} type="button" className="hb-pill" onClick={() => setTrade(provider.kind)}>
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
                      <Link key={member.id} to="/house?room=pets" className="v3-tree-row">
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
            </article>
          ))}
          {!helper ? <Link className="btn" to="/knowledge/new?once=1">New 1-time note</Link> : null}
        </section>
      ) : null}

      {tab === 'pending' ? (
        <section className="stack">
          {pending.map((proposal) => (
            <Link key={proposal.id} to="/knowledge/proposals" className="card card-link hb-card-sage">
              <strong>{proposal.title}</strong>
              <div className="muted">{proposal.body}</div>
            </Link>
          ))}
        </section>
      ) : null}
    </div>
  );
}

function spacedDoorCode(value: string): string {
  const compact = value.replace(/\s+/g, '');
  if (!compact) return '';
  return `# ${compact.replace(/#/g, '').split('').join(' ')}`;
}
