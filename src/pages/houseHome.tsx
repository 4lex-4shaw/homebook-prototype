import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { KbCard } from '../components/blocks';
import { EmergencySheet } from '../components/EmergencySheet';
import { PhotoHotspotEditor } from '../components/PhotoHotspotEditor';
import { PhotoHotspotViewer } from '../components/PhotoHotspotViewer';
import { TranslatedText } from '../components/TranslatedText';
import { currentVisitLock, VaultPanel } from '../components/VaultPanel';
import { PageHeader, useToast } from '../components/ui';
import { ALEX_ID, HOME_CLIENT_ID } from '../data/load';
import { ensureEmergencyCache, type EmergencyRecord } from '../lib/emergency';
import { helperLanguageFor } from '../lib/translate';
import { useHousehold } from '../lib/householdContext';
import { helperSeesVault } from '../lib/permissions';
import { cacheMedia, mediaSrc, resolveMediaSrc } from '../lib/media';
import { readRooms, roomById, writeRooms, type RoomGuide } from '../lib/rooms';
import { useStore } from '../lib/store';
import { clipFileProblem } from '../lib/videoClip';
import { CATEGORIES } from '../lib/types';
import { VendorPassManager } from './vendorPass';
import { RestockQueue } from '../components/RestockQueue';

function RoomClipPlayer({ mediaId }: { mediaId: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let stop = false;
    void resolveMediaSrc(mediaId).then((url) => {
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
  const { state } = useStore();
  const { demo } = useHousehold();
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
  const [rooms, setRooms] = useState<RoomGuide[]>(() => readRooms(localStorage, demo));
  const [sheet, setSheet] = useState<EmergencyRecord[]>(() => ensureEmergencyCache(demo));
  const language = helper ? helperLanguageFor(state.activeSpId, state.providers.find((row) => row.id === state.activeSpId)?.language) : 'en';
  const selected = roomById(rooms, roomId) ?? rooms[0];
  const notes = useMemo(() => {
    return CATEGORIES.map((category) => ({
      ...category,
      items: state.items.filter((item) => item.category === category.id),
    })).filter((room) => room.items.length > 0);
  }, [state.items]);

  useEffect(() => {
    setRooms(readRooms(localStorage, demo));
    setSheet(ensureEmergencyCache(demo));
  }, [demo]);

  useEffect(() => {
    if (!selected?.photo.startsWith('media:')) return;
    void resolveMediaSrc(selected.photo);
  }, [selected?.photo]);

  const saveRooms = (next: RoomGuide[]) => {
    setRooms(next);
    writeRooms(next);
  };

  return (
    <div className="stack-lg" data-testid="house-home">
      <PageHeader kicker="House" title={demo ? 'Chelsea apartment' : 'House'} lede="Access, rooms, and what to do if something goes wrong.">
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

      <section className="stack" data-testid="room-guide">
        <div className="split">
          <h2 style={{ margin: 0 }}>Rooms</h2>
          {!helper ? (
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setEditing((value) => !value)}>
              {editing ? 'Done' : 'Pins'}
            </button>
          ) : null}
        </div>
        <div className="cluster">
          {rooms.map((room) => (
            <button
              key={room.id}
              type="button"
              className={`chip-button${selected?.id === room.id ? ' chip-on' : ''}`}
              onClick={() => setParams({ room: room.id })}
            >
              {room.label}
            </button>
          ))}
        </div>
        {selected ? (
          <article className="card stack" data-testid="room-card">
            <TranslatedText text={selected.label} to={language} as="h3" />
            <TranslatedText text={selected.blurb} to={language} />
            {editing && !helper ? (
              <PhotoHotspotEditor
                src={selected.photo}
                alt={selected.label}
                pins={selected.hotspots}
                onChange={(hotspots) => saveRooms(rooms.map((room) => room.id === selected.id ? { ...room, hotspots } : room))}
              />
            ) : (
              <PhotoHotspotViewer src={selected.photo} alt={selected.label} pins={selected.hotspots} />
            )}
            {selected.clip ? <RoomClipPlayer mediaId={selected.clip.mediaId} /> : null}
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
                      saveRooms(rooms.map((room) => room.id === selected.id ? {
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

      <section className="stack">
        <div className="split">
          <h2 style={{ margin: 0 }}>Notes</h2>
          <Link to="/knowledge" className="btn btn-small btn-ghost">All notes</Link>
        </div>
        {notes.map((room) => (
          <section key={room.id} className="stack">
            <h3 style={{ margin: 0 }}>{room.label}</h3>
            {room.items.slice(0, 3).map((item) => (
              helper && !windowOpen && (item.category === 'apartment_access' || item.category === 'wifi') ? (
                <article key={item.id} className="card">
                  <strong>{item.title}</strong>
                  <p className="muted" style={{ margin: '6px 0 0' }}>Codes open 30 minutes before a visit.</p>
                </article>
              ) : helper && language !== 'en' ? (
                <article key={item.id} className="card stack">
                  <TranslatedText text={item.title} to={language} as="strong" />
                  <TranslatedText text={item.body} to={language} />
                  <Link to={`/knowledge/${item.id}`}>Open</Link>
                </article>
              ) : (
                <KbCard key={item.id} item={item} />
              )
            ))}
          </section>
        ))}
        {notes.length === 0 ? <p className="empty">No notes yet.</p> : null}
      </section>

      {state.persona !== 'provider' ? <VendorPassManager /> : null}

      {emergency ? <EmergencySheet rows={sheet} onClose={() => setEmergency(false)} /> : null}
    </div>
  );
}
