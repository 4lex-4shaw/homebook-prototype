import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useEffect } from 'react';
import { mergePhase4, pullPhase4 } from '../lib/providerRemote';
import { ThreadView } from '../components/blocks';
import { usePageTitle } from '../components/ui';
import { HomeTopBar, PhotoAvatar, ScreenHeader } from '../components/V3Header';
import { providerById } from '../data/load';
import { conversationFor } from '../lib/inbox';
import { richPreview } from '../lib/inboxRich';
import { useHousehold } from '../lib/householdContext';
import { useStore } from '../lib/store';
import { markMessagesSeen } from '../lib/homeMessages';
import { formatMessageTime } from '../lib/time';
import { isListedProvider } from '../lib/providers';
import { kindLabel } from '../lib/types';
import { proposalsWaitingOnHomeowner } from '../lib/kbProposals';

export function MessagesPage() {
  const { state } = useStore();
  const { name, demo } = useHousehold();
  const people = state.persona === 'provider'
    ? state.providers.filter((provider) => provider.id === state.activeSpId)
    : [...state.providers].filter((provider) => (demo ? ['sp-jordan', 'sp-maria', 'sp-lena'].includes(provider.id) : isListedProvider(provider) || conversationFor(state, provider.id).messages.length > 0)).sort((a, b) => {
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
  return (
    <div className="stack-lg">
      <HomeTopBar role={state.persona === 'customer' ? 'Owner + co-owner' : 'Provider'} />
      <h1 className="page-title">Inbox</h1>
      <input className="inline-input" placeholder="Search messages & voice transcripts…" aria-label="Search messages and voice transcripts" />
      <div className="stack">
        {people.map((provider) => {
          const { threadId, messages } = conversationFor(state, provider.id);
          const last = messages[messages.length - 1];
          const proposal = [...messages].reverse().find((message) => message.proposal && message.proposal.status !== 'accepted');
          const suggestion = state.kbProposals.find((row) => row.status === 'pending');
          const preview = demo && provider.id === 'sp-jordan'
            ? 'Suggested Homebook note: Miso prefers the green harness...'
            : demo && provider.id === 'sp-maria'
              ? 'Sarah (Co-owner): Added wool rule to Homebook ✓'
              : demo && provider.id === 'sp-lena'
                ? 'Proposed Thu Dec 24 · 5:00 PM instead of 4:30 PM'
                : last?.savedAsKbItemId
            ? `Added to Homebook ✓`
            : suggestion && provider.id === 'sp-jordan'
              ? `Suggested Homebook note: ${suggestion.body || suggestion.title}`
              : last ? richPreview(last) : 'No texts yet.';
          return (
            <Link key={provider.id} to={proposal ? `/propose/${threadId}` : `/messages/${threadId}`} className="card card-link people-row">
              <PhotoAvatar name={provider.name} tone={provider.id === 'sp-jordan' ? 'warn' : 'sage'} src={provider.photo} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="split">
                  <strong>{state.persona === 'provider' ? (name || 'Home') : provider.name}</strong>
                  <span className="faint">{last ? formatMessageTime(last.createdAt) : ''}</span>
                </span>
                <span style={{ display: 'block', color: '#165B33', fontWeight: 600, fontSize: 12 }}>{kindLabel(provider.kind)}</span>
                <span className="muted" style={{ display: 'block' }}>{preview.slice(0, 90)}</span>
                {suggestion && provider.id === 'sp-jordan' ? <span className="hb-pill hb-pill-warn">1 Request</span> : null}
                {proposal && !(demo && provider.id === 'sp-jordan') ? <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Time Proposal</span> : null}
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
      <ScreenHeader
        title={state.persona === 'provider' ? 'Chelsea Apt 4B' : provider?.name || 'Message'}
        sub={state.persona === 'provider' ? 'Alex & Sarah (Owners) · Shared thread' : `${provider ? kindLabel(provider.kind) : 'Inbox'} · Shared with Sarah`}
        backTo="/messages"
        right={<span className="hb-pill">{state.persona === 'provider' ? 'Provider' : 'On Site'}</span>}
      />
      {state.persona === 'customer' && proposalsWaitingOnHomeowner(state.kbProposals).some((row) => row.spId === provider?.id) ? (
        <Link to="/knowledge/proposals" className="hb-card-sage card-link proposal-inline">
          <span className="hb-pill" style={{ background: '#165B33', color: '#fff', alignSelf: 'flex-start' }}>Proposed Permanent Note</span>
          <strong>{proposalsWaitingOnHomeowner(state.kbProposals).find((row) => row.spId === provider?.id)?.title}</strong>
          <span>Review and add to Homebook ›</span>
        </Link>
      ) : null}
      {state.persona === 'provider' ? (
        <div className="hb-card-sage stack">
          <div className="split"><strong>Request Permanent Note</strong><span className="hb-pill">Pets › Walks</span></div>
          <p style={{ margin: 0 }}>“Miso pulls less with the green step-in harness on the 2nd hook. The blue collar chafes her neck.”</p>
          <div className="muted">Sent to Alex & Sarah for Homebook approval</div>
        </div>
      ) : null}
      <ThreadView threadId={threadId} />
    </div>
  );
}
