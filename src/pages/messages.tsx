import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useEffect } from 'react';
import { pullHomeMessages } from '../lib/homeMessages';
import { useHousehold } from '../lib/householdContext';
import { ThreadView } from '../components/blocks';
import { Avatar, PageHeader, usePageTitle } from '../components/ui';
import { providerById } from '../data/load';
import { conversationFor } from '../lib/inbox';
import { useStore } from '../lib/store';
import { formatDayTime } from '../lib/time';
import { kindLabel } from '../lib/types';

export function MessagesPage() {
  const { state, replaceState } = useStore();
  const { demo } = useHousehold();
  useEffect(() => {
    if (demo) return;
    let stop = false;
    void pullHomeMessages().then((remote) => {
      if (stop || remote.length === 0) return;
      const known = new Set(state.messages.map((message) => message.id));
      const extra = remote.filter((message) => !known.has(message.id));
      if (extra.length === 0) return;
      replaceState({ ...state, messages: [...state.messages, ...extra] });
    });
    return () => {
      stop = true;
    };
  }, [demo, replaceState, state]);
  const people = state.persona === 'provider'
    ? state.providers.filter((provider) => provider.id === state.activeSpId)
    : [...state.providers].sort((a, b) => {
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
                  {provider.name} · {kindLabel(provider.kind)}
                </strong>
                <span className="muted" style={{ display: 'block' }}>
                  {last ? `${last.body.slice(0, 90)}${last.body.length > 90 ? '…' : ''}` : 'No texts yet. Write one.'}
                </span>
                {last ? <span className="faint">{formatDayTime(last.createdAt)} · {messages.length} {messages.length === 1 ? 'text' : 'texts'}</span> : null}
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
  const { state } = useStore();
  const thread = state.threads.find((row) => row.id === threadId);
  const provider = thread ? providerById(thread.spId) : undefined;
  usePageTitle(provider ? provider.name : 'Message');
  useEffect(() => {
    const id = params.get('message');
    if (!id) return;
    document.getElementById(`msg-${id}`)?.scrollIntoView({ block: 'nearest' });
  }, [params, threadId, state.messages.length]);
  return (
    <div className="stack">
      <Link to="/messages" className="kicker">
        ← Inbox
      </Link>
      <ThreadView threadId={threadId} />
    </div>
  );
}
