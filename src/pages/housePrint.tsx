import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui';
import { ensureEmergencyCache } from '../lib/emergency';
import { useHousehold } from '../lib/householdContext';
import { readRooms, notePath, roomPath, stickerHref } from '../lib/rooms';
import { useStore } from '../lib/store';
import { qrDataUrl } from '../lib/wifiQr';

export function HousePrintPage() {
  const { state } = useStore();
  const { demo, name } = useHousehold();
  const rooms = readRooms(localStorage, demo);
  const sheet = ensureEmergencyCache(demo);
  const [qr, setQr] = useState<Record<string, string>>({});

  useEffect(() => {
    let stop = false;
    void (async () => {
      const next: Record<string, string> = {};
      for (const room of rooms) {
        next[room.id] = await qrDataUrl(stickerHref(roomPath(room.id))).catch(() => '');
      }
      for (const item of state.items.slice(0, 8)) {
        next[item.id] = await qrDataUrl(stickerHref(notePath(item.id))).catch(() => '');
      }
      if (!stop) setQr(next);
    })();
    return () => {
      stop = true;
    };
  }, [demo, rooms, state.items]);

  return (
    <div className="stack-lg print-root" data-testid="house-print">
      <PageHeader kicker="House" title="Binder & stickers" lede="Print room stickers and a one-page house summary." back={{ to: '/house', label: 'House' }}>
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
          {state.items.slice(0, 8).map((item) => (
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
      <Link to="/house" className="btn btn-ghost no-print">House</Link>
    </div>
  );
}
