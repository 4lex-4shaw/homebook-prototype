import { useState } from 'react';
import { EmergencySheet } from '../components/EmergencySheet';
import { PageHeader } from '../components/ui';
import { ensureEmergencyCache } from '../lib/emergency';
import { useHousehold } from '../lib/householdContext';

export function EmergencyPage() {
  const { demo } = useHousehold();
  const [open, setOpen] = useState(true);
  const rows = ensureEmergencyCache(demo);
  return (
    <div className="stack-lg" data-testid="emergency-page">
      <PageHeader kicker="House" title="Emergency" lede="Shutoffs and contacts, saved on this phone." back={{ to: '/house', label: 'House' }} />
      <button type="button" className="btn" onClick={() => setOpen(true)}>Open sheet</button>
      {open ? <EmergencySheet rows={rows} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}
