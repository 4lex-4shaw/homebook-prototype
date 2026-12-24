import { useState, type MouseEvent } from 'react';
import { placeHotspot, type PhotoHotspot } from '../lib/hotspots';
import { PhotoImg } from './PhotoImg';
import { Field } from './ui';

export function PhotoHotspotEditor({
  src,
  alt,
  pins,
  onChange,
}: {
  src: string;
  alt: string;
  pins: PhotoHotspot[];
  onChange: (pins: PhotoHotspot[]) => void;
}) {
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const drop = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 100;
    const y = ((event.clientY - box.top) / box.height) * 100;
    onChange(placeHotspot(pins, { x, y }, { label: label || `Pin ${pins.length + 1}`, note }));
    setLabel('');
    setNote('');
  };
  return (
    <div className="stack" data-testid="hotspot-editor">
      <div className="hotspot-frame is-edit" onClick={drop} role="presentation">
        <PhotoImg src={src} alt={alt} />
        {pins.map((pin) => (
          <span
            key={pin.id}
            className="hotspot-pin"
            style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
          >
            {pin.n}
          </span>
        ))}
      </div>
      <p className="faint" style={{ margin: 0 }}>Tap the photo to drop a numbered pin.</p>
      <Field label="Pin label">
        <input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Espresso" />
      </Field>
      <Field label="Callout">
        <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Wipe with a dry cloth." />
      </Field>
      {pins.length ? (
        <div className="stack">
          {pins.map((pin) => (
            <div key={pin.id} className="split">
              <span>{pin.n}. {pin.label}</span>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => onChange(pins.filter((row) => row.id !== pin.id).map((row, index) => ({ ...row, n: index + 1 })))}
              >
                Remove pin
              </button>
            </div>
          ))}
          <button type="button" className="btn btn-ghost btn-small" onClick={() => onChange(pins.slice(0, -1))}>
            Undo pin
          </button>
        </div>
      ) : null}
    </div>
  );
}
