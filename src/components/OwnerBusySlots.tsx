import { BOOKED_IN_APP_LABEL, type ProviderBusySlot } from '../lib/providerIdentity';
import { formatRange } from '../lib/time';

export function OwnerBusySlots({ slots }: { slots: ProviderBusySlot[] }) {
  if (!slots.length) return null;
  return (
    <section className="card stack" data-testid="owner-busy-slots">
      <strong>Other in-app bookings</strong>
      <p className="muted" style={{ margin: 0 }}>
        These times are already booked for this provider in Homebook. Private household details stay hidden.
      </p>
      {slots.map((slot) => (
        <div key={`${slot.start}-${slot.end}`} className="split">
          <span>{formatRange(slot.start, slot.end)}</span>
          <span className="hb-pill">{slot.label || BOOKED_IN_APP_LABEL}</span>
        </div>
      ))}
    </section>
  );
}
