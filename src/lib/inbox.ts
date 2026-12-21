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
  const messages = [...stored].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
  return { threadId, messages };
}
