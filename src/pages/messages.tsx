import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { mergePhase4, pullPhase4 } from '../lib/providerRemote';
import { ThreadView } from '../components/blocks';
import { usePageTitle } from '../components/ui';
import { HomeTopBar, PhotoAvatar, ScreenHeader } from '../components/V3Header';
import { providerById } from '../data/load';
import { conversationFor } from '../lib/inbox';
import { richPreview } from '../lib/inboxRich';
import { sessionUserId } from '../lib/account';
import { useHousehold } from '../lib/householdContext';
import { useStore } from '../lib/store';
import { MESSAGES_SEEN_EVENT, markMessagesSeen, markThreadReadRemote, threadUnreadCount } from '../lib/homeMessages';
import { formatMessageTime } from '../lib/time';
import { isDepartedProvider, isListedProvider } from '../lib/providers';
import { PasskeyPromptCard } from '../components/PasskeyPromptCard';
import { kindLabel } from '../lib/types';

const DEMO_INBOX: Record<string, { emoji: string; bg: string; tag: string; preview: string; time: string; badge?: string; badgeTone?: 'warn' | 'forest' }> = {
  'sp-jordan': {
    emoji: '🧑🏾',
    bg: '#FEF3C7',
    tag: 'Dog Walker',
    preview: '📝 Suggested Homebook note: Miso prefers the green harness…',
    time: '2m',
    badge: '1 Request',
    badgeTone: 'warn',
  },
  'sp-maria': {
    emoji: '👩🏽',
    bg: '#E6F3EC',
    tag: 'Cleaner',
    preview: 'Sarah (Owner): Added wool rule to Homebook ✓',
    time: '1h',
  },
  'sp-lena': {
    emoji: '👩🏼',
    bg: '#E0E7FF',
    tag: 'Piano Tutor',
    preview: 'Proposed Thu Dec 24 · 5:00 PM instead of 4:30 PM',
    time: '3h',
    badge: 'Time Proposal',
    badgeTone: 'forest',
  },
};

function tradeLabel(kind: string, demo: boolean): string {
  if (demo && kind === 'dog_walker') return 'Dog Walker';
  if (demo && kind === 'piano_teacher') return 'Piano Tutor';
  if (demo && kind === 'cleaner') return 'Cleaner';
  return kindLabel(kind as Parameters<typeof kindLabel>[0]);
}

export function MessagesPage() {
  const { state } = useStore();
  const { name, demo } = useHousehold();
  const [query, setQuery] = useState('');
  const [seenTick, setSeenTick] = useState(0);
  const [viewerUserId, setViewerUserId] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    void sessionUserId().then((id) => {
      if (!stop) setViewerUserId(id);
    });
    return () => {
      stop = true;
    };
  }, []);
  useEffect(() => {
    const onSeen = () => setSeenTick((value) => value + 1);
    window.addEventListener(MESSAGES_SEEN_EVENT, onSeen);
    return () => window.removeEventListener(MESSAGES_SEEN_EVENT, onSeen);
  }, []);
  const sortPeople = (rows: typeof state.providers) => [...rows].sort((a, b) => {
    const latest = (id: string) => {
      const { messages } = conversationFor(state, id);
      const last = messages[messages.length - 1];
      return last ? +new Date(last.createdAt) : 0;
    };
    if (demo) {
      const order = ['sp-jordan', 'sp-maria', 'sp-lena'];
      const rank = (id: string) => {
        const index = order.indexOf(id);
        return index === -1 ? order.length : index;
      };
      return rank(a.id) - rank(b.id) || a.name.localeCompare(b.name);
    }
    return latest(b.id) - latest(a.id) || a.name.localeCompare(b.name);
  });
  const people = state.persona === 'provider'
    ? state.providers.filter((provider) => provider.id === state.activeSpId)
    : sortPeople(state.providers.filter((provider) => (demo ? ['sp-jordan', 'sp-maria', 'sp-lena'].includes(provider.id) : isListedProvider(provider))));
  const archived = state.persona === 'provider' || demo
    ? []
    : sortPeople(state.providers.filter((provider) => isDepartedProvider(provider) && conversationFor(state, provider.id).messages.length > 0));
  const matchesQuery = (provider: (typeof state.providers)[number]) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    const demoRow = demo ? DEMO_INBOX[provider.id] : undefined;
    const hay = `${provider.name} ${demoRow?.preview ?? ''} ${demoRow?.tag ?? ''}`.toLowerCase();
    return hay.includes(needle);
  };
  const visible = useMemo(() => people.filter(matchesQuery), [demo, people, query]);
  const visibleArchived = useMemo(() => archived.filter(matchesQuery), [archived, demo, query]);
  return (
    <div className="stack-lg v3-inbox">
      <HomeTopBar />
      <PasskeyPromptCard demo={demo} />
      <label className="v3-inbox-search">
        <span aria-hidden>🔍</span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search messages & voice transcripts…"
          aria-label="Search messages and voice transcripts"
        />
      </label>
      <div className="stack">
        {visible.map((provider) => {
          void seenTick;
          const { threadId, messages } = conversationFor(state, provider.id);
          const last = messages[messages.length - 1];
          const unreadCount = threadUnreadCount(messages, state.persona, !demo, viewerUserId);
          const demoRow = demo ? DEMO_INBOX[provider.id] : undefined;
          const preview = demoRow?.preview
            ?? (last?.savedAsKbItemId ? 'Added to Homebook ✓' : last ? richPreview(last) : 'No texts yet.');
          return (
            <Link key={provider.id} to={`/messages/${threadId}`} className="card card-link v3-inbox-row">
              {demoRow ? (
                <span className="v3-photo-avatar" style={{ background: demoRow.bg }} aria-hidden>{demoRow.emoji}</span>
              ) : (
                <PhotoAvatar name={provider.name} tone={provider.id === 'sp-jordan' ? 'warn' : 'sage'} src={provider.photo} />
              )}
              <span className="v3-inbox-copy">
                <span className="split">
                  <strong>{state.persona === 'provider' ? (name || 'Home') : provider.name}</strong>
                  <span className="v3-inbox-time">{demoRow?.time ?? (last ? formatMessageTime(last.createdAt) : '')}</span>
                </span>
                <span className="v3-inbox-tag">{demoRow?.tag ?? tradeLabel(provider.kind, demo)}</span>
                <span className="v3-inbox-preview">{preview}</span>
                <span className="cluster" style={{ gap: 6 }}>
                  {unreadCount > 0 ? (
                    <span className="hb-pill hb-pill-onsite" data-testid="thread-unread-badge">
                      {unreadCount} unread
                    </span>
                  ) : null}
                  {demoRow?.badge ? (
                    <span className={`hb-pill${demoRow.badgeTone === 'warn' ? ' hb-pill-warn' : ''}`} style={demoRow.badgeTone === 'forest' ? { background: '#165B33', color: '#fff' } : undefined}>
                      {demoRow.badge}
                    </span>
                  ) : null}
                </span>
              </span>
            </Link>
          );
        })}
        {visible.length === 0 && visibleArchived.length === 0 ? (
          <p className="empty">
            {state.persona === 'provider'
              ? 'Ask a homeowner to invite this account. Their home opens after you accept.'
              : <>Invite someone, then the texts you send them show up here. <Link to="/invite-person">Invite someone</Link> · <Link to="/providers/new">Add a provider</Link></>}
          </p>
        ) : null}
      </div>
      {visibleArchived.length > 0 ? (
        <section className="stack" data-testid="archived-threads">
          <h2 className="page-title" style={{ fontSize: 18, margin: 0 }}>Archived</h2>
          <p className="muted" style={{ margin: 0 }}>These providers are no longer on this home. The conversation stays here and cannot receive new messages.</p>
          {visibleArchived.map((provider) => {
            void seenTick;
            const { threadId, messages } = conversationFor(state, provider.id);
            const last = messages[messages.length - 1];
            const unreadCount = threadUnreadCount(messages, state.persona, !demo, viewerUserId);
            const preview = last?.savedAsKbItemId ? 'Added to Homebook ✓' : last ? richPreview(last) : 'No texts yet.';
            return (
              <Link key={provider.id} to={`/messages/${threadId}`} className="card card-link v3-inbox-row" data-testid={`archived-thread-${provider.id}`}>
                <PhotoAvatar name={provider.name} tone="sage" src={provider.photo} />
                <span className="v3-inbox-copy">
                  <span className="split">
                    <strong>{provider.name}</strong>
                    <span className="v3-inbox-time">{last ? formatMessageTime(last.createdAt) : ''}</span>
                  </span>
                  <span className="v3-inbox-tag">Archived · read only</span>
                  <span className="v3-inbox-preview">{preview}</span>
                  {unreadCount > 0 ? (
                    <span className="hb-pill hb-pill-onsite" data-testid="thread-unread-badge">{unreadCount} unread</span>
                  ) : null}
                </span>
              </Link>
            );
          })}
        </section>
      ) : null}
    </div>
  );
}

export function ThreadPage() {
  const { threadId = '' } = useParams();
  const [params] = useSearchParams();
  const { state, markThreadSeen, updateState } = useStore();
  const { name, demo } = useHousehold();
  const thread = state.threads.find((row) => row.id === threadId);
  const spId = thread?.spId ?? (threadId.startsWith('thread-') ? threadId.slice('thread-'.length) : '');
  const provider = (spId ? state.providers.find((row) => row.id === spId) : undefined) ?? (spId ? providerById(spId) : undefined);
  usePageTitle(state.persona === 'provider' ? (name || 'Home') : provider ? provider.name : 'Message');
  useEffect(() => {
    const incomingIds = state.messages
      .filter((message) => message.threadId === threadId)
      .map((message) => message.id);
    markMessagesSeen(incomingIds, state.persona);
    markThreadSeen(threadId);
    void markThreadReadRemote(threadId, incomingIds, state.persona === 'provider').catch(() => undefined);
    const id = params.get('message');
    if (!id) return;
    document.getElementById(`msg-${id}`)?.scrollIntoView({ block: 'nearest' });
  }, [params, threadId, state.messages, state.persona, markThreadSeen]);
  useEffect(() => {
    let stop = false;
    void pullPhase4().then((remote) => {
      if (stop || !remote) return;
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Thread open still merges a phase4 pull into the local store cache. Native app should read reactions and live visits from the server subscription.
      updateState((latest) => mergePhase4(latest, remote));
    }).catch(() => undefined);
    return () => {
      stop = true;
    };
    // Pull reactions as soon as the thread opens, including after a fresh sign-in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);
  const trade = provider ? tradeLabel(provider.kind, demo) : 'Inbox';
  const liveVisit = provider
    ? state.visits.find((visit) => visit.spId === provider.id && visit.checkedInAt && !visit.checkedOutAt)
    : undefined;
  const statusLabel = state.persona === 'provider'
    ? 'Provider'
    : liveVisit || (demo && provider?.id === 'sp-jordan')
      ? 'On Site'
      : provider && (!provider.active || provider.removedAt || provider.leftAt || provider.directoryHidden)
        ? 'Past'
        : 'Active';
  const statusClass = state.persona === 'provider'
    ? ' hb-pill-dark'
    : statusLabel === 'On Site'
      ? ' hb-pill-onsite'
      : statusLabel === 'Past'
        ? ' hb-pill-muted'
        : '';
  return (
    <div className="v3-thread-page">
      <ScreenHeader
        title={state.persona === 'provider' ? (name || 'Home') : provider?.name || 'Message'}
        sub={state.persona === 'provider' ? 'Shared thread' : `${trade} · Shared thread`}
        backTo="/messages"
        right={<span className={`hb-pill${statusClass}`}>{statusLabel}</span>}
      />
      <PasskeyPromptCard demo={demo} />
      <ThreadView threadId={threadId} />
    </div>
  );
}
