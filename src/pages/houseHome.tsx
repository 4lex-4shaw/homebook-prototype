import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { KbCard } from '../components/blocks';
import { PageHeader } from '../components/ui';
import { useHousehold } from '../lib/householdContext';
import { helperSeesVault } from '../lib/permissions';
import { demoVault } from '../lib/vault';
import { useStore } from '../lib/store';
import { CATEGORIES } from '../lib/types';
import { VendorPassManager } from './vendorPass';

export function HouseHome() {
  const { state } = useStore();
  const { demo } = useHousehold();
  const [revealed, setRevealed] = useState(false);
  const [emergency, setEmergency] = useState(false);
  const helper = state.persona === 'provider';
  const vaultOpen = !helper || helperSeesVault({ helperId: state.activeSpId, visits: state.visits }) || demo;
  const rooms = useMemo(() => {
    return CATEGORIES.map((category) => ({
      ...category,
      items: state.items.filter((item) => item.category === category.id),
    })).filter((room) => room.items.length > 0);
  }, [state.items]);
  const emergencyNotes = state.items.filter((item) => item.category === 'emergency' || item.category === 'apartment_access');
  const vault = demo ? demoVault() : [];

  return (
    <div className="stack-lg" data-testid="house-home">
      <PageHeader kicker="House" title={demo ? 'Chelsea apartment' : 'House'} lede="Access, rooms, and what to do if something goes wrong.">
        {state.persona !== 'provider' ? (
          <Link to="/knowledge/new" className="btn">+ Note</Link>
        ) : null}
      </PageHeader>

      <section className="card stack vault-card" data-testid="access-vault">
        <div className="split">
          <div>
            <p className="kicker">Access vault</p>
            <h2 style={{ margin: 0 }}>Door, Wi-Fi, alarm</h2>
          </div>
          {vaultOpen ? (
            <button type="button" className="btn btn-small" onClick={() => setRevealed((value) => !value)}>
              {revealed ? 'Hide' : 'Reveal'}
            </button>
          ) : (
            <span className="chip chip-warn">Opens near a visit</span>
          )}
        </div>
        {vaultOpen && revealed ? (
          <div className="stack">
            {(vault.length ? vault : [{ id: 'empty', label: 'No vault items yet', value: 'Add door, Wi-Fi, and alarm details as house notes.' }]).map((row) => (
              <div key={row.id} className="split">
                <strong>{row.label}</strong>
                <span>{row.value}</span>
              </div>
            ))}
            {state.items.filter((item) => item.category === 'apartment_access' || item.category === 'wifi').map((item) => (
              <Link key={item.id} to={`/knowledge/${item.id}`} className="card card-link">
                <strong>{item.title}</strong>
                <p className="muted" style={{ margin: '6px 0 0' }}>{item.body.slice(0, 140)}</p>
              </Link>
            ))}
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {vaultOpen ? 'Reveal when you are ready. Codes stay with this home.' : 'Vault codes open 30 minutes before a visit and close 30 minutes after.'}
          </p>
        )}
      </section>

      <section className="stack">
        <div className="split">
          <h2 style={{ margin: 0 }}>Rooms</h2>
          <Link to="/knowledge" className="btn btn-small btn-ghost">All notes</Link>
        </div>
        {rooms.map((room) => (
          <section key={room.id} className="stack">
            <h3 style={{ margin: 0 }}>{room.label}</h3>
            {room.items.slice(0, 3).map((item) => (
              <KbCard key={item.id} item={item} />
            ))}
          </section>
        ))}
        {rooms.length === 0 ? <p className="empty">No notes yet.</p> : null}
      </section>

      {state.persona !== 'provider' ? <VendorPassManager /> : null}

      <section className="card stack">
        <div className="split">
          <h2 style={{ margin: 0 }}>Emergency</h2>
          <button type="button" className="btn btn-small" onClick={() => setEmergency(true)}>Open sheet</button>
        </div>
        <p className="muted" style={{ margin: 0 }}>Shutoffs, contacts, and how to get in.</p>
      </section>

      {emergency ? (
        <div className="modal-back modal-sheet" onMouseDown={() => setEmergency(false)}>
          <div className="modal" role="dialog" aria-label="Emergency sheet" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-grab" aria-hidden />
            <h2>Emergency sheet</h2>
            {emergencyNotes.map((item) => (
              <article key={item.id} className="card">
                <strong>{item.title}</strong>
                <p style={{ margin: '6px 0 0' }}>{item.body}</p>
              </article>
            ))}
            <button type="button" className="btn" onClick={() => setEmergency(false)}>Close</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
