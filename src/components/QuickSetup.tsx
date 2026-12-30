import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { joinedExistingHome } from '../lib/coOwner';
import { readMeta } from '../lib/householdCache';
import { dismissQuickSetup, hideQuickSetupForJoinedHome, markQuickSetupVisit, quickSetupComplete, quickSetupItems, readQuickSetup, type QuickSetupId } from '../lib/quickSetup';
import { useStore } from '../lib/store';
import { isListedProvider } from '../lib/providers';

export function QuickSetupCard({ demo }: { demo: boolean }) {
  const { state } = useStore();
  const [setup, setSetup] = useState(() => readQuickSetup());
  const items = useMemo(() => quickSetupItems({
    hasEntry: !demo && state.items.some((item) => item.category === 'apartment_access' || item.category === 'wifi'),
    hasHelper: !demo && state.providers.some((provider) => isListedProvider(provider)),
    hasNote: !demo && state.items.length > 0,
    visited: setup.visited,
  }), [demo, setup.visited, state.items, state.providers]);

  if (hideQuickSetupForJoinedHome({
    demo,
    joinedExistingHome: joinedExistingHome(readMeta()),
    dismissed: setup.dismissed,
    complete: quickSetupComplete(items),
    visitedCount: setup.visited.length,
  })) return null;

  const visit = (id: QuickSetupId) => setSetup(markQuickSetupVisit(id));

  return (
    <section className="card stack" data-testid="quick-setup">
      <div className="split">
        <div>
          <p className="kicker">Quick setup</p>
          <h2 style={{ margin: 0 }}>Three things to start</h2>
        </div>
        <button type="button" className="btn btn-small btn-ghost" onClick={() => setSetup(dismissQuickSetup())}>
          Dismiss
        </button>
      </div>
      <p className="muted" style={{ margin: 0 }}>Each step is one tap. You can come back later.</p>
      {items.map((item) => (
        <Link
          key={item.id}
          to={item.href}
          className="card card-link split"
          onClick={() => visit(item.id)}
        >
          <strong>{item.title}</strong>
          <span className={item.done ? 'chip chip-on' : 'chip'}>{item.done ? 'Done' : 'Open'}</span>
        </Link>
      ))}
    </section>
  );
}
