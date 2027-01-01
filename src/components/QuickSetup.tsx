import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  completeAccountOnboarding,
  firstHomeSessionActive,
  loadAccountOnboarding,
  subscribeAccountOnboarding,
  watchAccountOnboarding,
  type AccountOnboardingStatus,
} from '../lib/accountOnboarding';
import { joinedExistingHome } from '../lib/coOwner';
import { readMeta } from '../lib/householdCache';
import { dismissQuickSetup, hideQuickSetupForJoinedHome, markQuickSetupVisit, quickSetupComplete, quickSetupItems, readQuickSetup, type QuickSetupId } from '../lib/quickSetup';
import { sessionSignedIn } from '../lib/account';
import { useStore } from '../lib/store';
import { isListedProvider } from '../lib/providers';

export function QuickSetupCard({ demo }: { demo: boolean }) {
  const { state } = useStore();
  const [setup, setSetup] = useState(() => readQuickSetup());
  const [status, setStatus] = useState<AccountOnboardingStatus | null>(demo ? {
    completed: false,
    hasMembership: false,
    hasProviderProfile: false,
    established: false,
    passkeyPromptDismissed: false,
    passkeySetupSkipped: false,
    passkeyRegistered: false,
    source: 'fallback',
  } : null);
  const [signedIn, setSignedIn] = useState(false);
  const items = useMemo(() => quickSetupItems({
    hasEntry: !demo && state.items.some((item) => item.category === 'apartment_access' || item.category === 'wifi'),
    hasHelper: !demo && state.providers.some((provider) => isListedProvider(provider)),
    hasNote: !demo && state.items.length > 0,
    visited: setup.visited,
  }), [demo, setup.visited, state.items, state.providers]);
  const complete = quickSetupComplete(items);

  useEffect(() => {
    if (demo) return;
    let stop = false;
    const refresh = () => {
      void sessionSignedIn().then((value) => {
        if (!stop) setSignedIn(value);
        if (!value) {
          if (!stop) {
            setStatus({
              completed: false,
              hasMembership: false,
              hasProviderProfile: false,
              established: false,
              passkeyPromptDismissed: false,
              passkeySetupSkipped: false,
              passkeyRegistered: false,
              source: 'fallback',
            });
          }
          return;
        }
        void loadAccountOnboarding({ fresh: true }).then((next) => {
          if (!stop) setStatus(next);
        }).catch(() => {
          if (!stop) {
            setStatus({
              completed: !firstHomeSessionActive(),
              hasMembership: true,
              hasProviderProfile: false,
              established: true,
              passkeyPromptDismissed: false,
              passkeySetupSkipped: false,
              passkeyRegistered: false,
              source: 'fallback',
            });
          }
        });
      });
    };
    refresh();
    const unsubscribe = subscribeAccountOnboarding((next) => {
      if (!stop) setStatus(next);
    });
    const watch = watchAccountOnboarding(() => {
      void loadAccountOnboarding({ fresh: true });
    });
    return () => {
      stop = true;
      unsubscribe();
      watch.unsubscribe();
    };
  }, [demo]);

  useEffect(() => {
    if (demo || !complete || !signedIn) return;
    void completeAccountOnboarding().catch(() => undefined);
  }, [complete, demo, signedIn]);

  const hideJoined = hideQuickSetupForJoinedHome({
    demo,
    joinedExistingHome: joinedExistingHome(readMeta()),
    dismissed: setup.dismissed,
    complete,
    visitedCount: setup.visited.length,
    serverCompleted: status?.completed,
    establishedAccount: status?.source === 'fallback' && Boolean(status.established),
    firstHomeSession: firstHomeSessionActive(),
  });

  if (!demo && signedIn && !status) return null;
  if (hideJoined) return null;
  if (!demo && signedIn && status?.completed) return null;

  const visit = (id: QuickSetupId) => setSetup(markQuickSetupVisit(id));
  const dismiss = () => {
    setSetup(dismissQuickSetup());
    if (!demo) void completeAccountOnboarding().catch(() => undefined);
  };

  return (
    <section className="card stack" data-testid="quick-setup">
      <div className="split">
        <div>
          <p className="kicker">Quick setup</p>
          <h2 style={{ margin: 0 }}>Three things to start</h2>
        </div>
        <button type="button" className="btn btn-small btn-ghost" onClick={dismiss}>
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
