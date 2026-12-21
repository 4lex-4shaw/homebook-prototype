export interface PhotoHotspot {
  id: string;
  n: number;
  x: number;
  y: number;
  label: string;
  note: string;
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10));
}

export function nextHotspotNumber(pins: PhotoHotspot[]): number {
  return pins.reduce((max, pin) => Math.max(max, pin.n), 0) + 1;
}

export function placeHotspot(
  pins: PhotoHotspot[],
  point: { x: number; y: number },
  draft: { label: string; note: string },
  id = `pin-${Date.now().toString(36)}`,
): PhotoHotspot[] {
  const pin: PhotoHotspot = {
    id,
    n: nextHotspotNumber(pins),
    x: clampPercent(point.x),
    y: clampPercent(point.y),
    label: draft.label.trim() || `Pin ${nextHotspotNumber(pins)}`,
    note: draft.note.trim(),
  };
  return [...pins, pin];
}

export function hotspotCallout(pin: PhotoHotspot): { title: string; body: string } {
  return { title: `${pin.n}. ${pin.label}`, body: pin.note || pin.label };
}

export function hotspotProblem(pin: Pick<PhotoHotspot, 'x' | 'y' | 'label'>): string | null {
  if (pin.x < 0 || pin.x > 100 || pin.y < 0 || pin.y > 100) return 'Keep the pin on the photo.';
  if (!pin.label.trim()) return 'Add a short label.';
  return null;
}
