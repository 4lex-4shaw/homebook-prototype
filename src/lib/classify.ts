import {
  allowedAudienceForGroup,
  groupWhy,
  noteGroupForCategory,
} from './noteCategories';
import {
  type Audience,
  type CategoryId,
  audienceLabel,
  categoryMeta,
  joinKinds,
} from './types';

export interface KeywordHit {
  id: string;
  topic: string;
  sample: string;
  audience: Audience[];
}

export interface Classification {
  audience: Audience[];
  why: string;
  signals: string[];
}

interface KeywordRule {
  id: string;
  re: RegExp;
  audience: Audience[];
  topic: string;
}

const KEYWORDS: KeywordRule[] = [
  {
    id: 'access',
    re: /\b(door codes?|lockbox|doorman|buzzer|spare key|building code)\b/i,
    audience: ['all'],
    topic: 'how to get in',
  },
  {
    id: 'wifi',
    re: /\b(wi-?fi|ssid|network password)\b/i,
    audience: ['all'],
    topic: 'the Wi-Fi',
  },
  {
    id: 'dog',
    re: /\b(dog|leash|harness|kibble|puppy|miso|pet|apoquel)\b/i,
    audience: ['dog_walker', 'pet_sitter'],
    topic: 'the dog',
  },
  {
    id: 'feed',
    re: /\b(feed|feeding|kibble)\b/i,
    audience: ['dog_walker', 'pet_sitter'],
    topic: 'feeding',
  },
  {
    id: 'laundry',
    re: /\b(laundry|detergent|dryer|washing machine|hamper|tumble)\b/i,
    audience: ['cleaner'],
    topic: 'laundry',
  },
  {
    id: 'clean',
    re: /\b(vacuum|mop|dust|scrub|cleaning|trash|recycling|dishwasher)\b/i,
    audience: ['cleaner'],
    topic: 'cleaning',
  },
  {
    id: 'plant',
    re: /\b(plant|fiddle|succulent)\b/i,
    audience: ['cleaner'],
    topic: 'the plants',
  },
  {
    id: 'piano',
    re: /\b(piano|metronome|sheet music|scales|bach|chopin)\b/i,
    audience: ['piano_teacher'],
    topic: 'the piano',
  },
  {
    id: 'plumb',
    re: /\b(plumb\w*|faucet|drain|leak|pipe)\b/i,
    audience: ['plumber'],
    topic: 'plumbing',
  },
  {
    id: 'handy',
    re: /\b(handyman|drill|picture hook)\b/i,
    audience: ['handyman'],
    topic: 'a repair',
  },
  {
    id: 'baby',
    re: /\b(babysit\w*|toddler|crib|bedtime)\b/i,
    audience: ['babysitter'],
    topic: 'childcare',
  },
];

const UNIVERSAL = new Set<CategoryId>();

function audienceForCategory(category: CategoryId): Audience[] {
  return allowedAudienceForGroup(noteGroupForCategory(category));
}

const CATEGORY_WHY: Record<CategoryId, string> = {
  apartment_access: groupWhy('rooms_large_items'),
  wifi: groupWhy('rooms_large_items'),
  emergency: groupWhy('rooms_large_items'),
  do_not_touch: groupWhy('rooms_large_items'),
  pets: groupWhy('pets'),
  laundry: groupWhy('rooms_large_items'),
  kitchen: groupWhy('rooms_large_items'),
  plants: groupWhy('rooms_large_items'),
  supplies: groupWhy('rooms_large_items'),
  piano: groupWhy('rooms_large_items'),
  family: groupWhy('family'),
  furniture: groupWhy('rooms_large_items'),
  rooms_large_items: groupWhy('rooms_large_items'),
  general: groupWhy('rooms_large_items'),
  tasks: groupWhy('tasks'),
};

export function keywordHits(text: string): KeywordHit[] {
  const hits: KeywordHit[] = [];
  for (const rule of KEYWORDS) {
    const match = text.match(rule.re);
    if (!match) continue;
    hits.push({
      id: rule.id,
      topic: rule.topic,
      sample: match[0],
      audience: rule.audience,
    });
  }
  return hits;
}

function specific(hits: KeywordHit[]): KeywordHit[] {
  return hits.filter((hit) => !hit.audience.includes('all'));
}

/**
 * Guess which service-provider kinds should receive a note.
 * Category is the main signal. Keywords explain the guess and, on a
 * general note, can narrow it. Universal categories (access, Wi-Fi,
 * emergency, do-not-touch) stay with everyone even if the wording
 * mentions a dog or a vacuum.
 */
export function classify(category: CategoryId, text: string): Classification {
  const hits = keywordHits(text);
  const extra = specific(hits);
  const signals = [
    `Category · ${categoryMeta(category).label}`,
    ...hits.map((hit) => `Keyword · “${hit.sample}” → ${hit.topic}`),
  ];

  if (UNIVERSAL.has(category)) {
    const aside = extra.length
      ? ` It mentions ${extra.map((hit) => hit.topic).join(' and ')}, and that still doesn’t narrow who needs it.`
      : '';
    return { audience: ['all'], why: `${CATEGORY_WHY[category]}${aside}`, signals };
  }

  const audience = audienceForCategory(category);
  const pulled = extra.filter((hit) => hit.audience.some((kind) => kind !== 'all' && !audience.includes(kind)));
  let why = CATEGORY_WHY[category];
  if (pulled.length) {
    why += ` The word “${pulled[0].sample}” shows up, and it still doesn’t add ${joinKinds(pulled[0].audience)} because the category is ${categoryMeta(category).label.toLowerCase()}.`;
  }

  return { audience, why, signals };
}

export function guessCategory(text: string): CategoryId {
  const rules: [RegExp, CategoryId][] = [
    [/\b(door code|lockbox|doorman|buzzer|spare key)\b/i, 'apartment_access'],
    [/\b(wi-?fi|ssid)\b/i, 'wifi'],
    [/\b(emergency|hospital|super)\b/i, 'emergency'],
    [/\b(piano|scales|bach|chopin|metronome)\b/i, 'piano'],
    [/\b(couch|sofa|bed|mattress|dresser|furniture)\b/i, 'furniture'],
    [/\b(babysit\w*|toddler|crib|bedtime|nanny)\b/i, 'family'],
    [/\b(leash|harness|kibble|dog|miso|puppy|apoquel|feed|feeding)\b/i, 'pets'],
    [/\b(laundry|detergent|dryer|hamper|tumble)\b/i, 'laundry'],
    [/\b(espresso|dishwasher|kitchen|compost)\b/i, 'kitchen'],
    [/\b(plant|fiddle|succulent)\b/i, 'plants'],
    [/\b(vacuum|caddy|closet|supplies)\b/i, 'supplies'],
    [/\b(don't touch|do not touch|off limits)\b/i, 'do_not_touch'],
    [/\b(faucet|drain|leak|plumber)\b/i, 'general'],
  ];
  for (const [re, category] of rules) {
    if (re.test(text)) return category;
  }
  return 'general';
}

export function titleFromInstruction(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= 72) return clean;
  const slice = clean.slice(0, 72);
  const cut = slice.lastIndexOf(' ');
  return `${(cut > 40 ? slice.slice(0, cut) : slice).replace(/[.,;:]$/, '')}…`;
}

export function describeAudience(audience: Audience[]): string {
  return audienceLabel(audience);
}
