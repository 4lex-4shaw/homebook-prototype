import { useCallback, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader, highlight } from '../components/ui';
import { ScreenHeader } from '../components/V3Header';
import { currentVisitLock } from '../components/VaultPanel';
import { providerById } from '../data/load';
import { threadIdFor } from '../lib/inbox';
import { helperSeesNote, helperSeesVault } from '../lib/permissions';
import { providerSearchText } from '../lib/providers';
import { useHousehold } from '../lib/householdContext';
import { notificationsFor, useStore } from '../lib/store';
import { formatDayTime } from '../lib/time';

export function SearchPage() {
  const { state } = useStore();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const needle = q.trim().toLowerCase();
  const helper = state.persona === 'provider';
  const activeProvider = helper ? state.providers.find((row) => row.id === state.activeSpId) : undefined;
  const windowOpen = !helper || helperSeesVault({
    helperId: state.activeSpId,
    visits: state.visits,
    visitWindowLock: currentVisitLock(),
  });
  const items = needle
    ? state.items.filter((item) => {
        if (helper) {
          if (!activeProvider || !helperSeesNote(item, activeProvider)) return false;
          if (!windowOpen && (item.category === 'apartment_access' || item.category === 'wifi')) return false;
        }
        return `${item.title} ${item.body}`.toLowerCase().includes(needle);
      })
    : [];
  const providers = needle && !helper
    ? state.providers.filter((provider) => !provider.removedAt && providerSearchText(provider).includes(needle))
    : [];
  const ownThreadIds = helper
    ? new Set([
        threadIdFor(state.activeSpId),
        ...state.threads.filter((row) => row.spId === state.activeSpId).map((row) => row.id),
      ])
    : null;
  const messages = needle
    ? state.messages.filter((message) => {
        if (ownThreadIds && !ownThreadIds.has(message.threadId)) return false;
        return message.body.toLowerCase().includes(needle);
      })
    : [];
  return (
    <div className="stack-lg">
      <PageHeader kicker="Search" title="Notes and conversations" lede="Filed messages link back to the note." />
      <form
        className="cluster"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setParams({ q: String(data.get('q') ?? '') });
        }}
      >
        <input name="q" defaultValue={q} aria-label="Search" placeholder="Try harness, espresso, scales" className="inline-input" />
        <button className="btn" type="submit">
          Search
        </button>
      </form>
      {!needle ? <p className="muted">Search notes and messages.</p> : null}
      {needle ? (
        <>
          {!helper ? (
            <section className="stack">
              <h2 style={{ margin: 0 }}>Providers · {providers.length}</h2>
              {providers.map((provider) => (
                <Link key={provider.id} to={`/providers/${provider.id}`} className="card card-link">
                  <strong>{highlight(provider.name, q)}</strong>
                  <p className="muted">{highlight(`${provider.company ?? ''} ${provider.phone} ${provider.email ?? ''} ${provider.serviceArea ?? ''}`, q)}</p>
                </Link>
              ))}
            </section>
          ) : null}
          <section className="stack">
            <h2 style={{ margin: 0 }}>Knowledge base · {items.length}</h2>
            {items.map((item) => (
              <Link key={item.id} to={`/knowledge/${item.id}`} className="card card-link">
                <strong>{highlight(item.title, q)}</strong>
                <p className="muted">{highlight(item.body.slice(0, 180), q)}</p>
              </Link>
            ))}
          </section>
          <section className="stack">
            <h2 style={{ margin: 0 }}>Messages · {messages.length}</h2>
            {messages.map((message) => {
              const thread = state.threads.find((row) => row.id === message.threadId);
              const provider = thread ? providerById(thread.spId) : undefined;
              const saved = message.savedAsKbItemId ? state.items.find((item) => item.id === message.savedAsKbItemId) : undefined;
              return (
                <div key={message.id} className="card stack">
                  <Link to={`/messages/${message.threadId}?message=${message.id}`}>
                    <strong>{provider?.name ?? 'Conversation'}</strong>
                    <span className="faint"> · {formatDayTime(message.createdAt)}</span>
                  </Link>
                  <p style={{ margin: 0 }}>{highlight(message.body, q)}</p>
                  {saved ? (
                    <Link to={`/knowledge/${saved.id}`} className="chip">
                      Knowledge base · {saved.title}
                    </Link>
                  ) : null}
                </div>
              );
            })}
            {items.length + messages.length + providers.length === 0 ? <p className="empty">Nothing matches “{q}”.</p> : null}
          </section>
        </>
      ) : null}
    </div>
  );
}

function alertsHome(persona: string) {
  return persona === 'provider' ? '/sp' : '/';
}

function useSwipeRightToClose(onClose: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const onStart = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!touch) return;
      start.current = { x: touch.clientX, y: touch.clientY };
    };
    const onEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      const origin = start.current;
      start.current = null;
      if (!touch || !origin) return;
      const dx = touch.clientX - origin.x;
      const dy = touch.clientY - origin.y;
      if (dx > 70 && Math.abs(dy) < 60) onClose();
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchend', onEnd);
    };
  }, [onClose]);
}

export function NotificationsPage() {
  const { state, markNotificationRead, markAllNotificationsRead } = useStore();
  const { demo } = useHousehold();
  const navigate = useNavigate();
  const notes = notificationsFor(state);
  const home = alertsHome(state.persona);
  const closeAlerts = useCallback(() => navigate(home), [home, navigate]);
  useSwipeRightToClose(closeAlerts);
  if (demo) {
    return (
      <div className="lock-alerts">
        <div className="lock-alerts-bar">
          <Link to={home} className="lock-alerts-close" aria-label="Close alerts">
            ← Close alerts
          </Link>
        </div>
        <div className="lock-clock">
          <div className="lock-time hb-mono">18:00</div>
          <div className="lock-date">Tuesday, December 22</div>
        </div>
        {state.persona === 'customer' ? (
          <>
            <article className="lock-note">
              <div className="split"><span className="lock-badge">H · IMMEDIATE · INVOICE</span><span className="lock-when">now</span></div>
              <strong>Pay Maria Alvarez — $387.01 ready</strong>
              <p>3 visits + $15.76 Trader Joe’s receipt. Tap to pay via Venmo/Zelle.</p>
            </article>
            <article className="lock-note">
              <div className="split"><span className="lock-badge">H · DAILY SUMMARY · 6:00 PM</span><span className="lock-when">6:00p</span></div>
              <strong>Chelsea Apt 4B Daily Recap (3 updates)</strong>
              <p>• Jordan walked Miso (12:04–12:48)<br />• 1-time wine note marked read<br />• Sarah added wool rule to Book</p>
            </article>
          </>
        ) : (
          <article className="lock-note">
            <div className="split"><span className="lock-badge">H · PROVIDER · IMMEDIATE</span><span className="lock-when">11:30a</span></div>
            <strong>🔑 Entry code unlocked · Chelsea Apt 4B</strong>
            <p>Your upcoming visit starts in 30m. 1 new 1-time note.</p>
          </article>
        )}
      </div>
    );
  }
  return (
    <div className="stack-lg">
      <ScreenHeader
        title="Alerts"
        sub={demo ? 'Immediate and daily summary previews' : 'Updates for this home'}
        backTo={home}
        right={
          <div className="alerts-head-actions">
            <Link to={home} className="alerts-close" aria-label="Close alerts">Close</Link>
            <Link to="/notify-settings" className="hb-pill">Settings</Link>
          </div>
        }
      />
      <button type="button" className="btn btn-ghost" onClick={() => markAllNotificationsRead()}>Mark all read</button>
      <div className="stack">
        {notes.map((note) => (
          <Link
            key={note.id}
            to={note.href}
            className="card card-link"
            onClick={() => markNotificationRead(note.id)}
          >
            <div className="split">
              <strong>{note.title}</strong>
              {!note.read ? <span className="chip">New</span> : null}
            </div>
            <p className="muted" style={{ marginBottom: 0 }}>{note.body}</p>
            <span className="faint">{formatDayTime(note.createdAt)}</span>
          </Link>
        ))}
        {notes.length === 0 ? <p className="empty">{demo ? 'Nothing for this persona.' : 'Nothing new.'}</p> : null}
      </div>
    </div>
  );
}
