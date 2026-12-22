import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, useToast } from '../components/ui';
import { MY_HOME_PATH, OPEN_MY_HOME_LABEL } from '../lib/myHome';
import { BackupPage } from './onboarding';
import { useHousehold } from '../lib/householdContext';
import { submitToSupabase } from '../lib/feedbackRemote';
import { buildTicketInsert } from '../lib/feedbackSync';
import { useResolvedFlow } from '../lib/useFlowStep';
import { registerPush } from '../lib/native';

export function SettingsPage() {
  const { demo } = useHousehold();
  const toast = useToast();
  const flow = useResolvedFlow();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <div className="stack-lg" data-testid="settings-page">
      <PageHeader kicker="Account" title="Settings" lede="Home details, support, and sign-in." />
      <section className="card stack">
        <h2 style={{ margin: 0 }}>My home</h2>
        <p className="muted" style={{ margin: 0 }}>Photos, rooms, access, and notes live in one place.</p>
        <Link className="btn" to={MY_HOME_PATH} data-testid="open-my-home">{OPEN_MY_HOME_LABEL}</Link>
      </section>
      {!demo ? <BackupPage /> : (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Demo</h2>
          <p className="muted">This sample apartment stays in this browser.</p>
        </section>
      )}
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Alerts</h2>
        <p className="muted" style={{ margin: 0 }}>Get a ping when someone checks in, flags a supply, or sends a receipt.</p>
        <button
          type="button"
          className="btn btn-soft"
          onClick={() => {
            void registerPush().then((status) => {
              toast(status === 'denied' ? 'Alerts are off on this device.' : 'Alerts are on for this device.');
            });
          }}
        >
          Turn on alerts
        </button>
      </section>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Support</h2>
        <p className="muted" style={{ margin: 0 }}>Tell us what should change.</p>
        <label className="field">
          <span className="field-label">What should change?</span>
          <textarea value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        <button
          type="button"
          className="btn"
          disabled={busy || note.trim().length < 4}
          onClick={() => {
            setBusy(true);
            const built = buildTicketInsert({
              type: 'idea',
              text: note.trim(),
              context: {
                route: window.location.hash,
                flow: flow.flow,
                step: flow.step,
                screen: flow.screen,
                routeFlow: flow.routeFlow,
                routeStep: flow.routeStep,
                routeScreen: flow.routeScreen,
                overlay: flow.overlay,
                role: 'customer',
                activeSpId: '',
                entityIds: flow.entityIds,
                viewport: `${window.innerWidth}x${window.innerHeight}`,
                device: navigator.userAgent,
                appVersion: '1.0.0',
                commit: 'local',
              },
            });
            if (!built.ok) {
              toast(built.reason);
              setBusy(false);
              return;
            }
            void submitToSupabase(built.row)
              .then(() => {
                setNote('');
                toast('Sent to support.');
              })
              .catch(() => toast('Could not send that note.'))
              .finally(() => setBusy(false));
          }}
        >
          Send
        </button>
      </section>
    </div>
  );
}
