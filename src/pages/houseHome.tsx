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
import { RestockQueue } from '../components/RestockQueue';
import { KnowledgeList } from './knowledge';
import { addNamedRoom, collectHomePhotos, homeRepoFingerprint, MY_HOME_LABEL } from '../lib/myHome';

function RoomClipPlayer({ mediaId }: { mediaId: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let stop = false;
    void resolveDisplaySrc(mediaId).then((url) => {
      if (!stop) setSrc(url || mediaId);
    });
    return () => {
      stop = true;
    };
  }, [mediaId]);
  if (!src) return <div className="skeleton" style={{ minHeight: 160 }} />;
  return (
    <video className="room-clip" controls playsInline src={src} data-testid="room-clip">
      <track kind="captions" />
    </video>
  );
}

export function HouseHome() {
  const { state, saveRooms } = useStore();
  const { demo, name, address } = useHousehold();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const roomId = params.get('room') ?? '';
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
  const rooms = state.rooms ?? [];
  const sheet = state.emergency ?? [];
  const language = helper ? helperLanguageFor(state.activeSpId, state.providers.find((row) => row.id === state.activeSpId)?.language) : 'en';
  const selected = roomById(rooms, roomId) ?? rooms[0];
  const photos = useMemo(() => collectHomePhotos(state), [state]);
  const fingerprint = homeRepoFingerprint(state);

  const persistRooms = (next: RoomGuide[]) => {
    saveRooms(next);
  };
  const [roomName, setRoomName] = useState('');

  const selectRoom = (nextRoomId: string) => {
    const next = new URLSearchParams(params);
    next.set('room', nextRoomId);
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

  return (
    <div
      className="stack-lg"
      data-testid="house-home"
      data-home-repo={fingerprint}
      data-photo-count={String(photos.length)}
      data-note-count={String(state.items.length)}
    >
      <span data-testid="my-home" hidden>{MY_HOME_LABEL}</span>
      <PageHeader
        kicker="My home"
        title={demo ? 'Chelsea apartment' : name || MY_HOME_LABEL}
        lede={demo ? 'Access, rooms, photos, and notes for this apartment.' : address || 'Access, rooms, photos, and notes for this home.'}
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

      {state.persona !== 'provider' ? <RestockQueue /> : null}

      <VaultPanel
        demo={demo}
        helper={helper}
        windowOpen={windowOpen}
        visitWindowLock={visitWindowLock}
        onToggleLock={setVisitWindowLock}
      />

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
          <h2 style={{ margin: 0 }}>Rooms</h2>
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
        <div className="cluster">
          {rooms.map((room) => (
            <button
              key={room.id}
              type="button"
              className={`chip-button${selected?.id === room.id ? ' chip-on' : ''}`}
              onClick={() => selectRoom(room.id)}
            >
              {room.label}
            </button>
          ))}
        </div>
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
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() => {
                    const next = window.prompt('Room name', selected.label)?.trim();
                    if (!next) return;
                    persistRooms(rooms.map((room) => room.id === selected.id ? { ...room, label: next, updatedAt: new Date().toISOString() } : room));
                  }}
                >
                  Rename room
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => {
                    if (!window.confirm(`Remove ${selected.label}?`)) return;
                    persistRooms(rooms.filter((room) => room.id !== selected.id));
                    setParams({});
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

      <KnowledgeList embedded />

      {state.persona !== 'provider' ? <VendorPassManager /> : null}

      {emergency ? <EmergencySheet rows={sheet} onClose={() => setEmergency(false)} /> : null}
    </div>
  );
}
