import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui';
import { useHousehold } from '../lib/householdContext';
import { isTask } from '../lib/tasks';
import { notePath, roomPath, stickerHref } from '../lib/rooms';
import { useStore } from '../lib/store';
import { MY_HOME_LABEL, MY_HOME_PATH } from '../lib/myHome';
import { qrDataUrl } from '../lib/wifiQr';

export function HousePrintPage() {
  const { state } = useStore();
  const { demo, name } = useHousehold();
  const rooms = state.rooms ?? [];
  const sheet = state.emergency ?? [];
  // A task is for one provider, so it stays off paper that anyone in the home can read.
  const printNotes = useMemo(() => state.items.filter((item) => !isTask(item)).slice(0, 8), [state.items]);
  const [qr, setQr] = useState<Record<string, string>>({});

  useEffect(() => {
    let stop = false;
    void (async () => {
      const next: Record<string, string> = {};
      for (const room of rooms) {
        next[room.id] = await qrDataUrl(stickerHref(roomPath(room.id))).catch(() => '');
      }
      for (const item of printNotes) {
        next[item.id] = await qrDataUrl(stickerHref(notePath(item.id))).catch(() => '');
      }
      if (!stop) setQr(next);
    })();
    return () => {
      stop = true;
    };
  }, [demo, rooms, printNotes]);

  return (
    <div className="stack-lg print-root" data-testid="house-print">
      <PageHeader kicker="My home" title="Binder & stickers" lede="Print room stickers and a one-page house summary." back={{ to: MY_HOME_PATH, label: MY_HOME_LABEL }}>
        <button type="button" className="btn" onClick={() => window.print()}>Print</button>
      </PageHeader>
      <section className="stack print-stickers">
        <h2>Room stickers</h2>
        <div className="sticker-grid">
          {rooms.map((room) => (
            <article key={room.id} className="sticker card">
              {qr[room.id] ? <img src={qr[room.id]} alt="" width={96} height={96} /> : null}
              <strong>{room.label}</strong>
              <span className="faint">#/house?room={room.id}</span>
            </article>
          ))}
        </div>
        <h2>Note stickers</h2>
        <div className="sticker-grid">
          {printNotes.map((item) => (
            <article key={item.id} className="sticker card">
              {qr[item.id] ? <img src={qr[item.id]} alt="" width={96} height={96} /> : null}
              <strong>{item.title}</strong>
              <span className="faint">#/note/{item.id}</span>
            </article>
          ))}
        </div>
      </section>
      <section className="stack print-binder">
        <h2>{demo ? 'Chelsea apartment' : name || 'House'} binder</h2>
        {rooms.map((room) => (
          <article key={room.id} className="card">
            <strong>{room.label}</strong>
            <p className="muted" style={{ margin: '6px 0 0' }}>{room.blurb}</p>
            <ul>
              {room.hotspots.map((pin) => (
                <li key={pin.id}>{pin.n}. {pin.label}: {pin.note}</li>
              ))}
            </ul>
          </article>
        ))}
        <h3>Emergency</h3>
        {sheet.map((row) => (
          <p key={row.id}><strong>{row.title}</strong> · {row.location}. {row.detail}</p>
        ))}
      </section>
      <Link to={MY_HOME_PATH} className="btn btn-ghost no-print">My home</Link>
    </div>
  );
}
