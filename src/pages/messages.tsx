import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useEffect } from 'react';
import { mergePhase4, pullPhase4 } from '../lib/providerRemote';
import { ThreadView } from '../components/blocks';
import { Avatar, PageHeader, usePageTitle } from '../components/ui';
import { providerById } from '../data/load';
import { conversationFor } from '../lib/inbox';
import { richPreview } from '../lib/inboxRich';
import { useHousehold } from '../lib/householdContext';
import { useStore } from '../lib/store';
import { deliveryWord, markMessagesSeen, messageIsUnread } from '../lib/homeMessages';
import { formatMessageTime } from '../lib/time';
import { isListedProvider } from '../lib/providers';
import { kindLabel } from '../lib/types';

export function MessagesPage() {
  const { state } = useStore();
  const { demo, name } = useHousehold();
  const people = state.persona === 'provider'
    ? state.providers.filter((provider) => provider.id === state.activeSpId)
    : [...state.providers].filter((provider) => isListedProvider(provider) || conversationFor(state, provider.id).messages.length > 0).sort((a, b) => {
        const latest = (id: string) => {
          const { messages } = conversationFor(state, id);
          const last = messages[messages.length - 1];
          return last ? +new Date(last.createdAt) : 0;
        };
        return latest(b.id) - latest(a.id) || a.name.localeCompare(b.name);
      });
  return (
    <div className="stack-lg">
      <PageHeader
        kicker="Inbox"
        title={state.persona === 'customer' ? 'Messages' : 'Messages'}
        lede="Texts you send from Homebook stay here, with each person."
      />
      <div className="stack">
        {people.map((provider) => {
          const { threadId, messages } = conversationFor(state, provider.id);
          const last = messages[messages.length - 1];
          return (
            <Link key={provider.id} to={`/messages/${threadId}`} className="card card-link person">
              <Avatar name={provider.name} color={provider.color} />
              <span>
                <strong>
                  {state.persona === 'provider' ? (name || 'Home') : provider.name} · {kindLabel(provider.kind)}{provider.removedAt ? ' · Removed' : ''}
                </strong>
                <span className="muted" style={{ display: 'block' }}>
                  {last ? `${richPreview(last).slice(0, 90)}${richPreview(last).length > 90 ? '…' : ''}` : 'No texts yet. Write one.'}
                </span>
                {last ? <span className={messageIsUnread(last, state.persona) ? '' : 'faint'}>{formatMessageTime(last.createdAt)} · {messages.length} {messages.length === 1 ? 'text' : 'texts'}{messageIsUnread(last, state.persona) ? ' · Unread' : deliveryWord(last, !demo, state.persona) ? ` · ${deliveryWord(last, !demo, state.persona)}` : ''}</span> : null}
              </span>
            </Link>
          );
        })}
        {people.length === 0 ? (
          <p className="empty">
            Add a provider, then the texts you send them show up here. <Link to="/providers/new">Add a provider</Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function ThreadPage() {
  const { threadId = '' } = useParams();
  const [params] = useSearchParams();
  const { state, markThreadSeen, replaceState } = useStore();
  const { name } = useHousehold();
  const thread = state.threads.find((row) => row.id === threadId);
  const provider = thread ? providerById(thread.spId) : undefined;
  usePageTitle(state.persona === 'provider' ? (name || 'Home') : provider ? provider.name : 'Message');
  useEffect(() => {
    markMessagesSeen(state.messages.filter((message) => message.threadId === threadId).map((message) => message.id));
    markThreadSeen(threadId);
    const id = params.get('message');
    if (!id) return;
    document.getElementById(`msg-${id}`)?.scrollIntoView({ block: 'nearest' });
  }, [params, threadId, state.messages, markThreadSeen]);
  useEffect(() => {
    let stop = false;
    void pullPhase4().then((remote) => {
      if (stop || !remote) return;
      replaceState(mergePhase4(state, remote));
    }).catch(() => undefined);
    return () => {
      stop = true;
    };
    // Pull reactions as soon as the thread opens, including after a fresh sign-in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);
  return (
    <div className="stack">
      <Link to="/messages" className="kicker">
        ← Inbox
      </Link>
      <ThreadView threadId={threadId} />
    </div>
  );
}
