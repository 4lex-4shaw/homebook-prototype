import { useState } from 'react';
import { EmergencySheet } from '../components/EmergencySheet';
import { PageHeader } from '../components/ui';
import { MY_HOME_LABEL, MY_HOME_PATH } from '../lib/myHome';
import { useStore } from '../lib/store';

export function EmergencyPage() {
  const { state } = useStore();
  const [open, setOpen] = useState(true);
  const rows = state.emergency ?? [];
  return (
    <div className="stack-lg" data-testid="emergency-page">
      <PageHeader kicker="My home" title="Emergency" lede="Shutoffs and contacts for this home." back={{ to: MY_HOME_PATH, label: MY_HOME_LABEL }} />
      <button type="button" className="btn" onClick={() => setOpen(true)}>Open sheet</button>
      {open ? <EmergencySheet rows={rows} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}
