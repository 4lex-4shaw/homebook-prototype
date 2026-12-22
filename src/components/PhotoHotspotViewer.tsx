import { useEffect, useState } from 'react';
import { hotspotCallout, type PhotoHotspot } from '../lib/hotspots';
import { asset } from '../lib/links';
import { resolveHomeMedia } from '../lib/media';

export function PhotoHotspotViewer({
  src,
  alt,
  pins,
}: {
  src: string;
  alt: string;
  pins: PhotoHotspot[];
}) {
  const [active, setActive] = useState<string | null>(pins[0]?.id ?? null);
  const [resolved, setResolved] = useState(src);
  useEffect(() => {
    setActive(pins[0]?.id ?? null);
  }, [pins]);
  useEffect(() => {
    let stop = false;
    void resolveHomeMedia(src).then((url) => {
      if (!stop) setResolved(url || src);
    });
    return () => {
      stop = true;
    };
  }, [src]);
  const selected = pins.find((pin) => pin.id === active) ?? pins[0] ?? null;
  return (
    <div className="hotspot-frame" data-testid="hotspot-viewer">
      <img src={asset(resolved)} alt={alt} />
      {pins.map((pin) => (
        <button
          key={pin.id}
          type="button"
          className={`hotspot-pin${active === pin.id ? ' is-on' : ''}`}
          style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
          aria-label={pin.label}
          aria-pressed={active === pin.id}
          onClick={() => setActive(pin.id)}
        >
          {pin.n}
        </button>
      ))}
      {selected ? (
        <div className="hotspot-callout" data-testid="hotspot-callout">
          <strong>{hotspotCallout(selected).title}</strong>
          <p className="muted" style={{ margin: '4px 0 0' }}>{hotspotCallout(selected).body}</p>
        </div>
      ) : null}
    </div>
  );
}
