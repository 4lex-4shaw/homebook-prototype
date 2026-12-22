import type { Message } from './types';

export function messageAuthorLabel(input: {
  message: Pick<Message, 'from' | 'authorUserId' | 'authorName'>;
  viewerUserId?: string;
  persona: 'customer' | 'provider';
  demo: boolean;
  providerFirst: string;
}): string {
  if (input.message.authorUserId && input.viewerUserId && input.message.authorUserId === input.viewerUserId) {
    return 'You';
  }
  if (!input.message.authorUserId && input.message.from === (input.persona === 'customer' ? 'customer' : 'provider')) {
    return 'You';
  }
  if (input.message.authorName?.trim()) return input.message.authorName.trim();
  if (input.message.from === 'customer') return input.demo ? 'Alex' : 'Home';
  return input.providerFirst;
}
