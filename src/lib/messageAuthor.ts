import type { Message } from './types';

export const OWNER_AUTHOR_FALLBACK = 'Owner';
export const CO_OWNER_AUTHOR_FALLBACK = 'Owner';
export const PROVIDER_AUTHOR_FALLBACK = 'Provider';

/** Drop emails and email prefixes so chat never shows an address. */
export function publicAuthorName(value: string | undefined, fallback: string): string {
  const name = (value ?? '').replace(/\s+/g, ' ').trim();
  if (!name || name.includes('@')) return fallback;
  if (/^[a-z0-9._+-]{6,}$/i.test(name) && /\d/.test(name) && !/\s/.test(name)) return fallback;
  return name;
}

export function messageAuthorLabel(input: {
  message: Pick<Message, 'from' | 'authorUserId' | 'authorName'>;
  viewerUserId?: string;
  persona: 'customer' | 'provider';
  demo: boolean;
  providerFirst: string;
}): string {
  if ((input.message.authorName ?? '').trim() === 'Homebook') return 'Homebook';
  const fallback = input.message.from === 'provider'
    ? (input.providerFirst || PROVIDER_AUTHOR_FALLBACK)
    : input.demo
      ? 'Alex'
      : OWNER_AUTHOR_FALLBACK;
  return publicAuthorName(input.message.authorName, fallback);
}
