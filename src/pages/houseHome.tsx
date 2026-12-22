import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EmergencySheet } from '../components/EmergencySheet';
import { PhotoHotspotEditor } from '../components/PhotoHotspotEditor';
import { PhotoHotspotViewer } from '../components/PhotoHotspotViewer';
import { TranslatedText } from '../components/TranslatedText';
import { currentVisitLock, VaultPanel } from '../components/VaultPanel';
import { PageHeader, useToast } from '../components/ui';
import { ALEX_ID, HOME_CLIENT_ID } from '../data/load';
import { helperLanguageFor } from '../lib/translate';
import { useHousehold } from '../lib/householdContext';
import { helperSeesVault } from '../lib/permissions';
import { cacheMedia, mediaSrc, resolveDisplaySrc } from '../lib/media';
import { PhotoImg } from '../components/PhotoImg';
import { HomePhotoAdd } from '../components/HomePhotoAdd';
import { roomById, type RoomGuide } from '../lib/rooms';
import { useStore } from '../lib/store';
import { clipFileProblem } from '../lib/videoClip';
import { VendorPassManager } from './vendorPass';
import { addNamedRoom, collectHomePhotos, homeRepoFingerprint, MY_HOME_LABEL } from '../lib/myHome';
import { KnowledgeList } from './knowledge';
import { proposalsWaitingOnHomeowner } from '../lib/kbProposals';
import { CATEGORIES, kindLabel, type CategoryId } from '../lib/types';
import { instructionsFor } from '../lib/homeNotes';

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
  const { demo, name, address } = useHousehold();
  const toast = useToast();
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
  const rooms = state.rooms ?? [];
  const sheet = state.emergency ?? [];
  const language = helper ? helperLanguageFor(state.activeSpId, state.providers.find((row) => row.id === state.activeSpId)?.language) : 'en';
  const selected = roomById(rooms, roomId) ?? rooms[0];
  const photos = useMemo(() => collectHomePhotos(state), [state]);
  const fingerprint = homeRepoFingerprint(state);
  const pending = proposalsWaitingOnHomeowner(state.kbProposals);
  const oneTime = (state.oneTimeNotes ?? []).filter((note) => !note.readAt || +new Date(note.expiresAt) > Date.now());

  const persistRooms = (next: RoomGuide[]) => {
    saveRooms(next);
  };
  const [roomName, setRoomName] = useState('');

  const selectRoom = (nextRoomId: string) => {
    const next = new URLSearchParams(params);
    next.set('room', nextRoomId);
    setParams(next);
  };

  const setTab = (nextTab: BookTab) => {
    const next = new URLSearchParams(params);
    next.set('tab', nextTab);
    setParams(next);
  };

  const keepHomePhoto = (saved: { rooms: RoomGuide[]; src: string; roomId: string }) => {
    persistRooms(saved.rooms);
    if (saved.roomId) selectRoom(saved.roomId);
  };

  const addRoom = (event: FormEvent) => {
    event.preventDefault();
    const next = addNamedRoom(rooms, roomName);
    if (next.length === rooms.length) {
      toast('Name the room.');
      return;
    }
    persistRooms(next);
    const created = next[next.length - 1];
    setRoomName('');
    if (created) selectRoom(created.id);
    toast('Room added');
  };

  const notes = state.items.filter((item) => {
    if (query && !`${item.title} ${item.body}`.toLowerCase().includes(query.toLowerCase())) return false;
    if (trade !== 'all' && !(item.audience.includes('all') || item.audience.includes(trade as never))) return false;
    return true;
  });

  const grouped = CATEGORIES.map((category) => ({
    ...category,
    notes: notes.filter((item) => item.category === category.id),
    rooms: rooms.filter((room) => room.category === category.id),
  })).filter((group) => group.notes.length || group.rooms.length);

  return (
    <div
      className="stack-lg"
      data-testid="house-home"
      data-home-repo={fingerprint}
      data-photo-count={String(photos.length)}
      data-note-count={String(state.items.length)}
    >
      <span data-testid="my-home" hidden>{MY_HOME_LABEL}</span>
      <div className="home-topbar">
        <div className="person">
          <span className="home-mark" aria-hidden>⌂</span>
          <div>
            <strong>{demo ? 'Chelsea Apt 4B' : name || MY_HOME_LABEL}</strong>
            <div className="faint">{helper ? 'Provider' : 'Owner · Profile'}</div>
          </div>
        </div>
        <Link to="/profile" className="hb-pill">Profile</Link>
      </div>

      <PageHeader
        kicker="Homebook"
        title={demo ? 'Chelsea apartment' : name || MY_HOME_LABEL}
        lede={demo ? 'Nested notes, access, and 1-time visit requests.' : address || 'Nested notes, access, and 1-time visit requests.'}
      >
        <button type="button" className="btn btn-small" data-testid="emergency-open" onClick={() => setEmergency(true)}>
          Emergency
        </button>
        {state.persona !== 'provider' ? (
          <Link to="/knowledge/new" className="btn btn-small">+ Note</Link>
        ) : null}
        {state.persona !== 'provider' ? (
          <Link to="/house/print" className="btn btn-small btn-ghost">Print</Link>
        ) : null}
      </PageHeader>

      <div className="hb-seg" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }} data-testid="homebook-tabs">
        {([
          ['book', 'Book'],
          ['access', 'Access'],
          ['onetime', `1-Time (${oneTime.length})`],
          ['pending', `Pending${pending.length ? ` •${pending.length}` : ''}`],
        ] as const).map(([id, label]) => (
          <button key={id} type="button" className={`hb-seg-item${tab === id ? ' on' : ''}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'book' ? (
        <>
          <div className="cluster">
            <input
              className="inline-input"
              style={{ flex: 1 }}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search notes, rooms, pets…"
              aria-label="Search notes, rooms, pets"
            />
            <Link to="/visibility" className="btn btn-small btn-soft">Matrix</Link>
          </div>
          <div className="cluster">
            <button type="button" className={`hb-pill${trade === 'all' ? ' hb-pill-dark' : ''}`} onClick={() => setTrade('all')}>All Trades</button>
            {[...new Map(state.providers.filter((provider) => !provider.removedAt).map((provider) => [provider.kind, provider])).values()].slice(0, 4).map((provider) => (
              <button key={provider.kind} type="button" className="hb-pill" onClick={() => setTrade(provider.kind)}>
                {kindLabel(provider.kind)} ({instructionsFor(state.items, provider).length})
              </button>
            ))}
          </div>

          <section className="stack" data-testid="home-photos">
            <div className="split">
              <h2 style={{ margin: 0 }}>Photos</h2>
            </div>
            {!helper ? (
              <HomePhotoAdd
                rooms={rooms}
                selectedRoomId={selected?.id}
                homeState={state}
                onSaved={keepHomePhoto}
              />
            ) : null}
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

          <section className="stack" data-testid="room-guide">
            <div className="split">
              <h2 style={{ margin: 0 }}>Rooms & nested notes</h2>
              {!helper && selected?.photo ? (
                <button type="button" className="btn btn-small btn-ghost" onClick={() => setEditing((value) => !value)}>
                  {editing ? 'Done' : 'Pins'}
                </button>
              ) : null}
            </div>
            {!helper ? (
              <form className="add-room-row" data-testid="add-room" onSubmit={addRoom}>
                <input
                  value={roomName}
                  onChange={(event) => setRoomName(event.target.value)}
                  placeholder="Kitchen"
                  aria-label="Room name"
                />
                <button type="submit" className="btn btn-small">Add room</button>
              </form>
            ) : null}
            {grouped.map((group) => (
              <article key={group.id} className="card stack">
                <div className="split">
                  <strong>▾ {group.label}</strong>
                  <span className="hb-pill hb-pill-muted">{group.notes.length} notes</span>
                </div>
                <div className="tree-children">
                  {group.rooms.map((room) => (
                    <button key={room.id} type="button" className="split" style={{ background: 'transparent', border: 0, padding: 0, textAlign: 'left' }} onClick={() => selectRoom(room.id)}>
                      <span><strong>{room.label}</strong> · {room.blurb}</span>
                      <span className="hb-pill">{room.category}</span>
                    </button>
                  ))}
                  {group.notes.map((item) => (
                    <Link key={item.id} to={`/knowledge/${item.id}`} className="split" style={{ textDecoration: 'none', color: 'inherit' }}>
                      <span>{item.title}</span>
                      <span className="hb-pill">{item.audience.includes('all') ? 'All' : item.audience.map((id) => kindLabel(id)).join(' · ')}</span>
                    </Link>
                  ))}
                </div>
              </article>
            ))}
            {selected ? (
              <article className="card stack" data-testid="room-card">
                <TranslatedText text={selected.label} to={language} as="h3" />
                <TranslatedText text={selected.blurb} to={language} />
                {!selected.photo ? (
                  <p className="muted" data-testid="room-empty-photo">No photo yet. Add one for this room.</p>
                ) : editing && !helper ? (
                  <PhotoHotspotEditor
                    src={selected.photo}
                    alt={selected.label}
                    pins={selected.hotspots}
                    onChange={(hotspots) => persistRooms(rooms.map((room) => room.id === selected.id ? { ...room, hotspots } : room))}
                  />
                ) : (
                  <PhotoHotspotViewer src={selected.photo} alt={selected.label} pins={selected.hotspots} />
                )}
                {!helper ? (
                  <div className="cluster">
                    <label className="field" style={{ flex: 1 }}>
                      <span className="field-label">Room name</span>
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
                    <button
                      type="button"
                      className="btn btn-small btn-danger"
                      onClick={() => {
                        if (!window.confirm(`Remove ${selected.label}?`)) return;
                        persistRooms(rooms.filter((room) => room.id !== selected.id));
                        setParams({ tab: 'book' });
                      }}
                    >
                      Remove room
                    </button>
                  </div>
                ) : null}
                {selected.clip ? <RoomClipPlayer mediaId={selected.clip.mediaId} /> : null}
                {!helper ? (
                  <HomePhotoAdd
                    rooms={rooms}
                    selectedRoomId={selected.id}
                    inputTestId="room-add-photo"
                    addLabel="Add photo"
                    homeState={state}
                    onSaved={keepHomePhoto}
                  />
                ) : null}
                {!helper ? (
                  <label className="btn btn-ghost btn-small">
                    Add clip
                    <input
                      type="file"
                      accept="video/*"
                      hidden
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        if (!file) return;
                        void (async () => {
                          const problem = await clipFileProblem(file);
                          if (problem) {
                            toast(problem);
                            return;
                          }
                          const id = `clip-${selected.id}`;
                          await cacheMedia(id, file, file.type);
                          persistRooms(rooms.map((room) => room.id === selected.id ? {
                            ...room,
                            clip: { id, mediaId: mediaSrc(id), durationSec: 15, caption: file.name },
                          } : room));
                        })();
                      }}
                    />
                  </label>
                ) : null}
              </article>
            ) : (
              <p className="empty">No rooms yet.</p>
            )}
          </section>
          <div data-testid="my-home-notes">
            <KnowledgeList embedded />
          </div>
          <VaultPanel
            demo={demo}
            helper={helper}
            windowOpen={windowOpen}
            visitWindowLock={visitWindowLock}
            onToggleLock={setVisitWindowLock}
          />
        </>
      ) : null}

      {tab === 'access' ? (
        <>
          <VaultPanel
            demo={demo}
            helper={helper}
            windowOpen={windowOpen}
            visitWindowLock={visitWindowLock}
            onToggleLock={setVisitWindowLock}
          />
          {state.persona !== 'provider' ? <VendorPassManager /> : null}
        </>
      ) : null}

      {tab === 'onetime' ? (
        <section className="stack">
          {oneTime.length === 0 ? <p className="empty">No 1-time visit notes.</p> : null}
          {oneTime.map((note) => (
            <article key={note.id} className="card" style={{ borderColor: '#F59E0B', background: '#FFFBEB' }}>
              <div className="split">
                <strong style={{ color: '#92400E' }}>Today only</strong>
                <span className="hb-pill hb-pill-warn">Expires {new Date(note.expiresAt).toLocaleString()}</span>
              </div>
              <p>{note.body}</p>
            </article>
          ))}
          {state.persona !== 'provider' ? <Link className="btn" to="/knowledge/new?once=1">New 1-time note</Link> : null}
        </section>
      ) : null}

      {tab === 'pending' ? (
        <section className="stack">
          {pending.length === 0 ? <p className="empty">No pending Homebook suggestions.</p> : null}
          {pending.map((proposal) => (
            <Link key={proposal.id} to="/knowledge/proposals" className="card card-link hb-card-sage">
              <strong>{proposal.title}</strong>
              <div className="muted">{proposal.body}</div>
            </Link>
          ))}
        </section>
      ) : null}

      {emergency ? <EmergencySheet rows={sheet} onClose={() => setEmergency(false)} /> : null}
    </div>
  );
}

export function categoryLabel(id: CategoryId): string {
  return CATEGORIES.find((row) => row.id === id)?.label ?? id;
}
