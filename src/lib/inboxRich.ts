import { uid } from './time';
import type {
  CardKind,
  CategoryId,
  KbItem,
  Message,
  MessageCard,
  MessageMedia,
  MessageReaction,
  ReactionEmoji,
  State,
} from './types';

export const REACTION_CHOICES: ReactionEmoji[] = ['👍', '❤️', '✅'];

export function isReactionEmoji(value: string): value is ReactionEmoji {
  return REACTION_CHOICES.includes(value as ReactionEmoji);
}

export function toggleReaction(
  reactions: MessageReaction[] | undefined,
  emoji: ReactionEmoji,
  by: Message['from'],
  at = new Date().toISOString(),
): MessageReaction[] {
  const current = reactions ?? [];
  const hit = current.find((row) => row.emoji === emoji && row.by === by);
  if (hit) return current.filter((row) => row !== hit);
  return [...current, { emoji, by, at }];
}

export function markThreadSeen(
  messages: Message[],
  threadId: string,
  viewer: Message['from'],
  at = new Date().toISOString(),
): Message[] {
  let changed = false;
  const next = messages.map((message) => {
    if (message.threadId !== threadId || message.from === viewer || message.seenAt) return message;
    changed = true;
    return { ...message, seenAt: at, seenBy: viewer };
  });
  return changed ? next : messages;
}

export function receiptWord(message: Message, viewer: Message['from']): string {
  if (message.from !== viewer) return '';
  if (message.seenAt) return 'Seen';
  return '';
}

export function houseRuleDraft(message: Message): { title: string; body: string; category: CategoryId } {
  const body = (message.media?.transcript || message.body || message.card?.body || '').trim();
  const first = body.split(/[.!\n]/)[0]?.trim() || 'House rule';
  const title = first.length > 48 ? `${first.slice(0, 45)}…` : first;
  const category: CategoryId = /wipe|espresso|rule|always|never|please/i.test(body) ? 'do_not_touch' : 'general';
  return { title, body: body || message.body, category };
}

export type HouseRuleShare = 'thread' | 'all' | 'only_me';

export function saveMessageAsHouseRule(state: State, messageId: string, share: HouseRuleShare = 'thread'): { state: State; itemId: string } | null {
  const message = state.messages.find((row) => row.id === messageId);
  if (!message || message.savedAsKbItemId) return null;
  const thread = state.threads.find((row) => row.id === message.threadId);
  const draft = houseRuleDraft(message);
  const helper = thread ? state.providers.find((row) => row.id === thread.spId) : undefined;
  const item: KbItem = {
    id: uid('kb'),
    title: draft.title,
    body: draft.body,
    category: draft.category,
    audienceMode: 'override',
    audience: share === 'all' ? ['all'] : share === 'only_me' ? [] : helper ? [helper.kind] : [],
    providerIds: share === 'all' ? ['all'] : share === 'only_me' ? [] : thread?.spId ? [thread.spId] : [],
    images: message.media?.photoSrc ? [{ id: uid('img'), src: message.media.photoSrc, caption: draft.title }] : [],
    createdAt: new Date().toISOString(),
    source: thread ? { messageId, threadId: thread.id, spId: thread.spId } : undefined,
  };
  return {
    itemId: item.id,
    state: {
      ...state,
      items: [item, ...state.items],
      messages: state.messages.map((row) => (row.id === messageId ? { ...row, savedAsKbItemId: item.id } : row)),
    },
  };
}

export function cardLabel(kind: CardKind): string {
  if (kind === 'visit_summary') return 'Visit summary';
  if (kind === 'restock_alert') return 'Running low';
  if (kind === 'issue_alert') return 'Issue';
  return 'Reimbursement';
}

export function richPreview(message: Message): string {
  if (message.kind === 'voice') return message.media?.transcript || 'Voice memo';
  if (message.kind === 'photo') return message.media?.markup ? 'Marked-up photo' : 'Photo';
  if (message.kind === 'card' && message.card) return message.card.title;
  return message.body;
}

export function withMedia(message: Message, media: MessageMedia, kind: Message['kind']): Message {
  return { ...message, kind, media };
}

export function withCard(message: Message, card: MessageCard): Message {
  return { ...message, kind: 'card', card, body: message.body || card.title };
}
