import type { Message, State } from './types';

export function threadIdFor(providerId: string): string {
  return `thread-${providerId}`;
}

export function inviteThreadPath(spId: string): string {
  return `/messages/${threadIdFor(spId)}`;
}

/** Profile and list links must use the stored thread id, not a rewritten provider id. */
export function messagePath(providerId: string, threads: { id: string; spId: string }[]): string {
  const thread = threads.find((row) => row.spId === providerId);
  return `/messages/${thread?.id ?? threadIdFor(providerId)}`;
}

export function conversationFor(
  state: Pick<State, 'threads' | 'messages' | 'visits' | 'appointments'>,
  providerId: string,
): { threadId: string; messages: Message[] } {
  const thread = state.threads.find((row) => row.spId === providerId);
  const threadId = thread?.id ?? threadIdFor(providerId);
  const stored = state.messages.filter((message) => message.threadId === (thread?.id ?? threadId));
  const extras: Message[] = [];
  const remembered = (summary: string) =>
    stored.some((message) => message.body.includes(summary)) || extras.some((message) => message.body.includes(summary));
  const add = (id: string, summary: string | undefined, at: string) => {
    if (!summary || remembered(summary)) return;
    extras.push({
      id,
      threadId,
      from: 'customer',
      body: `Confirmation link, not sent as a text: ${summary}`,
      createdAt: at,
    });
  };
  for (const visit of state.visits) {
    if (visit.spId !== providerId) continue;
    add(`sent-${visit.id}`, visit.confirmSummary, visit.updatedAt || visit.start);
  }
  for (const appointment of state.appointments) {
    if (appointment.providerId !== providerId) continue;
    add(`sent-${appointment.id}`, appointment.confirmSummary, appointment.updatedAt || appointment.createdAt);
  }
  const messages = [...stored, ...extras].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
  return { threadId, messages };
}
