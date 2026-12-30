export const SP_KINDS = [
  { id: 'house_manager', label: 'House manager', plural: 'house managers' },
  { id: 'cleaner', label: 'Cleaner', plural: 'cleaners' },
  { id: 'dog_walker', label: 'Dog walker', plural: 'dog walkers' },
  { id: 'pet_sitter', label: 'Pet sitter', plural: 'pet sitters' },
  { id: 'babysitter', label: 'Babysitter', plural: 'babysitters' },
  { id: 'teacher', label: 'Teacher', plural: 'teachers' },
  { id: 'piano_teacher', label: 'Piano teacher', plural: 'piano teachers' },
  { id: 'music_teacher', label: 'Music teacher', plural: 'music teachers' },
  { id: 'tutor', label: 'Tutor', plural: 'tutors' },
  { id: 'language_tutor', label: 'Language tutor', plural: 'language tutors' },
  { id: 'nurse', label: 'Nurse', plural: 'nurses' },
  { id: 'plumber', label: 'Plumber', plural: 'plumbers' },
  { id: 'electrician', label: 'Electrician', plural: 'electricians' },
  { id: 'hvac', label: 'HVAC', plural: 'HVAC techs' },
  { id: 'handyman', label: 'Handyman', plural: 'handymen' },
  { id: 'other', label: 'Other', plural: 'other providers' },
] as const;

export const TRADES = [
  { id: 'house_manager', label: 'House manager' },
  { id: 'cleaner', label: 'Cleaner' },
  { id: 'dog_walker', label: 'Dog walker' },
  { id: 'pet_sitter', label: 'Pet sitter' },
  { id: 'babysitter', label: 'Babysitter' },
  { id: 'teacher', label: 'Teacher' },
  { id: 'piano_teacher', label: 'Piano teacher' },
  { id: 'music_teacher', label: 'Music teacher' },
  { id: 'tutor', label: 'Tutor' },
  { id: 'language_tutor', label: 'Language tutor' },
  { id: 'nurse', label: 'Nurse' },
  { id: 'plumber', label: 'Plumber' },
  { id: 'electrician', label: 'Electrician' },
  { id: 'hvac', label: 'HVAC' },
  { id: 'handyman', label: 'Handyman' },
  { id: 'other', label: 'Other' },
] as const;

export type TradeId = (typeof TRADES)[number]['id'];
export type PreferredContact = 'phone' | 'email' | 'text';

export type SpKind = (typeof SP_KINDS)[number]['id'];
export type Audience = SpKind | 'all';

export const CATEGORIES = [
  { id: 'apartment_access', label: 'Apartment access', blurb: 'Door, keys, doorman' },
  { id: 'pets', label: 'Pets', blurb: 'Miso, walks, feeding' },
  { id: 'laundry', label: 'Laundry', blurb: 'Wash and fold' },
  { id: 'kitchen', label: 'Kitchen', blurb: 'Dishes and espresso' },
  { id: 'plants', label: 'Plants', blurb: 'Watering' },
  { id: 'do_not_touch', label: 'Do-not-touch', blurb: 'Off limits and house rules' },
  { id: 'supplies', label: 'Supplies location', blurb: 'Where things live' },
  { id: 'wifi', label: 'Wi-Fi', blurb: 'Network' },
  { id: 'emergency', label: 'Emergency contacts', blurb: 'Who to call' },
  { id: 'piano', label: 'Piano', blurb: 'The instrument and lessons' },
  { id: 'family', label: 'Family', blurb: 'Kids and family at home' },
  { id: 'furniture', label: 'Furniture', blurb: 'Couch, bed, and other items' },
  { id: 'rooms_large_items', label: 'Rooms/Large Items', blurb: 'Rooms, furniture, and household items' },
  { id: 'tasks', label: 'Tasks', blurb: 'Assigned to one provider' },
  { id: 'general', label: 'General', blurb: 'The rest of the house' },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]['id'];

/** Categories a plain note can be filed under. A task also needs a provider, so it starts from the task form. */
export const NOTE_CATEGORIES = CATEGORIES.filter((category) => category.id !== 'tasks');

export type Persona = 'customer' | 'provider';
export type VisitStatus = 'awaiting' | 'scheduled' | 'completed' | 'cancelled';
export type PaymentStatus = 'unpaid' | 'requested' | 'paid';
export type MessageKind = 'text' | 'voice' | 'photo' | 'card';
export type ReactionEmoji = '👍' | '❤️' | '✅';
export type CardKind = 'visit_summary' | 'restock_alert' | 'issue_alert' | 'reimbursement';
/** `restock` remains so saved household payloads still hydrate. New flags use `issue`. */
export type IssueKind = 'restock' | 'issue';
export type IssueUrgency = 'soon' | 'today' | 'urgent';
/** `ordered` and `restocked` remain so saved household payloads still hydrate. */
export type IssueStatus = 'open' | 'ordered' | 'restocked' | 'resolved';
export type ReimburseStatus = 'submitted' | 'approved' | 'paid' | 'declined';
export type PayMethod = 'venmo' | 'zelle' | 'apple_cash';
export type ProposalKind = 'booking' | 'reschedule' | 'event_request';
export type ProposalStatus = 'pending' | 'proposed' | 'accepted' | 'declined' | 'canceled' | 'superseded';
export type EventRequestStatus = 'pending' | 'confirmed' | 'rejected';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Client {
  id: string;
  name: string;
  shortName: string;
  address: string;
  neighborhood: string;
  cityLine: string;
  lat: number;
  lng: number;
  phone: string;
  accessNote: string;
  fullKnowledgeBase: boolean;
}

export interface SlotTemplate {
  days: number[];
  start: string;
  end: string;
}

export interface Provider {
  id: string;
  name: string;
  kind: SpKind;
  /** Extra provider types tagged by an owner or co-owner. `kind` stays the primary type. */
  kinds?: SpKind[];
  service: string;
  bio: string;
  rate: number;
  durationMin: number;
  venmo: string;
  zelle: string;
  phone: string;
  active: boolean;
  bookable: boolean;
  color: string;
  slotTemplates: SlotTemplate[];
  trade?: TradeId;
  company?: string;
  email?: string;
  website?: string;
  serviceArea?: string;
  preferredContact?: PreferredContact;
  notes?: string;
  language?: string;
  photo?: string;
  appleCash?: string;
  invitedAt?: string;
  /** Set when the homeowner removes them. The row stays so the old thread can still be read. */
  removedAt?: string;
  /** Set when the provider leaves this home. Owners no longer see them on this home's lists. */
  leftAt?: string;
  /** Server pull overlay: this provider is kept for history names and hidden from live lists. */
  directoryHidden?: boolean;
  /** Server stamp from the latest re-add or departure clear. Clients must not invent this. */
  readdedAt?: string;
  updatedAt?: string;
  /** Linked provider-account user when phone or email matched an existing account. */
  accountUserId?: string;
  /** Server stamp: matched account still needs a confirmed email before joining. */
  pendingEmailVerification?: boolean;
}

export type InviteRole = 'cleaner' | 'customer';

export interface InviteProfile {
  role: InviteRole;
  name: string;
  company: string;
  trade: string;
  phone: string;
  email: string;
  website: string;
  serviceArea: string;
  preferredContact: PreferredContact;
  notes: string;
  homeName: string;
  address: string;
  invitedBy: string;
}

export type AppointmentRecurrence = 'none' | 'weekly' | 'biweekly' | 'monthly';
export type VisitRecurrence = AppointmentRecurrence;
export type VisitKind = 'booking' | 'recurring' | 'adhoc';

/** One weekly time inside a unified recurrence. Weekday matches Date.getDay() (0 = Sunday). */
export interface RecurrenceSlot {
  id: string;
  weekday: number;
  startTime: string;
  endTime: string;
}

/** A change that applies to one occurrence of a series, not the rest of the series. */
export interface OccurrenceException {
  date: string;
  slotId: string;
  cancelled?: boolean;
  start?: string;
  end?: string;
  spId?: string;
}

export interface Appointment {
  id: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  providerId: string;
  location: string;
  notes: string;
  recurrence: AppointmentRecurrence;
  recurrenceSlots?: RecurrenceSlot[];
  createdAt: string;
  confirmToken?: string;
  confirmSummary?: string;
  confirmProfile?: InviteProfile;
  confirmStatus?: 'awaiting' | 'yes';
  updatedAt?: string;
  /** Local only. The server refused this booking because the provider does not have access. */
  accessRefused?: boolean;
  /** Local only. Payload fingerprint of the refused booking. A later edit re-sends the record. */
  accessRefusedKey?: string;
}

export interface KbImage {
  id: string;
  src: string;
  caption: string;
}

export interface KbSource {
  messageId: string;
  threadId: string;
  spId: string;
}

export interface KbContribution {
  spId: string;
  proposalId: string;
}

export interface KbItem {
  id: string;
  title: string;
  body: string;
  category: CategoryId;
  /** Required first layer: Rooms/Large Items, Family, Pets, or Tasks. */
  noteGroup?: 'rooms_large_items' | 'family' | 'pets' | 'tasks';
  /** Optional second layer the owner types, such as Kitchen or Miso. */
  detail?: string;
  /** Room this note was filed under, when it was added from a room. */
  roomId?: string;
  /** Family member or pet this note was filed under. */
  memberId?: string;
  audienceMode: 'auto' | 'override';
  audience: Audience[];
  providerIds?: string[];
  images: KbImage[];
  createdAt: string;
  source?: KbSource;
  contributedBy?: KbContribution;
  /** Tasks only. The one provider it is assigned to. Empty once that provider has left the home. */
  taskSpId?: string;
  /** Tasks only. That provider's type when the task was assigned, so it survives their removal. */
  taskSpKind?: SpKind;
  /** Tasks only. Moves forward with every assignment. The server ignores an assignment older than the stored one. */
  taskAssignedAt?: string;
  /** Tasks only. The last provider it was assigned to before it moved under their type. */
  taskPastSpId?: string;
  /** Tasks only. */
  taskDoneAt?: string;
  updatedAt?: string;
}

export type KbProposalStatus = 'pending' | 'changes_requested' | 'declined' | 'approved';

export interface KbProposalEvent {
  id: string;
  at: string;
  action: 'submitted' | 'revised' | 'approved' | 'changes_requested' | 'declined';
  actor: 'provider' | 'homeowner';
  note: string;
  title: string;
  body: string;
  category: CategoryId;
  topic: string;
}

export interface KbProposal {
  id: string;
  spId: string;
  clientId: string;
  status: KbProposalStatus;
  title: string;
  body: string;
  category: CategoryId;
  topic: string;
  createdAt: string;
  history: KbProposalEvent[];
  publishedItemId?: string;
}

export interface TimeSlot {
  start: string;
  end: string;
}

export interface Proposal {
  kind: ProposalKind;
  status: ProposalStatus;
  visitId?: string;
  slots: TimeSlot[];
  chosen?: number;
}

export interface MessageReaction {
  emoji: ReactionEmoji;
  by: 'customer' | 'provider';
  at: string;
}

export interface MessageCard {
  kind: CardKind;
  title: string;
  body: string;
  visitId?: string;
  issueId?: string;
  reimbursementId?: string;
  amount?: number;
}

export interface MessageMedia {
  mediaId: string;
  mediaPath?: string;
  mimeType: string;
  photoSrc?: string;
  markup?: boolean;
  durationSec?: number;
  waveform?: number[];
  transcript?: string;
}

export interface Message {
  id: string;
  threadId: string;
  from: 'customer' | 'provider';
  authorUserId?: string;
  authorName?: string;
  body: string;
  createdAt: string;
  savedAsKbItemId?: string;
  proposal?: Proposal;
  /** True until post_home_message accepts the row. Absent on messages that are not synced. False once the server has the row. */
  pending?: boolean;
  /** Why a home-mode message is still only on this device. */
  sendError?: string;
  kind?: MessageKind;
  media?: MessageMedia;
  reactions?: MessageReaction[];
  seenAt?: string;
  seenBy?: 'customer' | 'provider';
  /** True when the signed-in viewer has a server read receipt for this message. */
  readByMe?: boolean;
  card?: MessageCard;
}

export interface Thread {
  id: string;
  spId: string;
  clientId: string;
}

export interface Feedback {
  rating: number;
  comment: string;
  themes: string[];
  createdAt: string;
}

export interface Visit {
  id: string;
  spId: string;
  clientId: string;
  start: string;
  end: string;
  status: VisitStatus;
  paymentStatus: PaymentStatus;
  amount: number;
  feedback?: Feedback;
  confirmToken?: string;
  confirmSummary?: string;
  confirmProfile?: InviteProfile;
  confirmStatus?: 'awaiting' | 'yes' | 'no';
  eventStatus?: EventRequestStatus;
  title?: string;
  location?: string;
  notes?: string;
  recurrence?: VisitRecurrence;
  /** Multiple weekly times that belong to this one series. */
  recurrenceSlots?: RecurrenceSlot[];
  /** Local calendar date the series starts on (YYYY-MM-DD). */
  scheduleDate?: string;
  /** Browser timezone offset at save, used when expanding the series. */
  tzOffsetMinutes?: number;
  /** IANA time zone at save, used when labeling each occurrence. */
  timezone?: string;
  /** Per-occurrence edits and cancellations for this series. */
  occurrenceExceptions?: OccurrenceException[];
  kind?: VisitKind;
  createdAt?: string;
  updatedAt?: string;
  checkedInAt?: string;
  checkedOutAt?: string;
  checklist?: VisitTask[];
  leaveChecklist?: VisitTask[];
  proof?: VisitProof[];
  /** Local only. The time request did not save, so this visit is not on the home yet. */
  requestFailed?: boolean;
  /** Local only. The server refused this booking because the provider does not have access. */
  accessRefused?: boolean;
  /** Local only. Payload fingerprint of the refused booking. A later edit re-sends the record. */
  accessRefusedKey?: string;
  /** Local only. Last visit the server accepted, used when a later refused edit is cancelled. */
  accessAccepted?: Visit;
}

export interface VisitTask {
  id: string;
  label: string;
  done: boolean;
  photoSrc?: string;
  mediaId?: string;
}

export interface VisitProof {
  id: string;
  taskId?: string;
  mediaId: string;
  photoSrc?: string;
  caption: string;
  createdAt: string;
}

export interface HouseIssue {
  id: string;
  kind: IssueKind;
  title: string;
  room: string;
  urgency: IssueUrgency;
  status: IssueStatus;
  spId: string;
  visitId?: string;
  photoSrc?: string;
  mediaId?: string;
  note: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Reimbursement {
  id: string;
  spId: string;
  amount: number;
  note: string;
  receiptSrc?: string;
  mediaId?: string;
  status: ReimburseStatus;
  createdAt: string;
  reviewedAt?: string;
  paidAt?: string;
}

export interface PayRecord {
  id: string;
  spId: string;
  visitId?: string;
  reimbursementId?: string;
  amount: number;
  method?: PayMethod;
  memo: string;
  status: PaymentStatus;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  persona: Persona;
  spId?: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  href: string;
}

export interface SentPacket {
  id: string;
  kind: SpKind;
  recipientName: string;
  note: string;
  itemIds: string[];
  createdAt: string;
}

export interface State {
  version: number;
  persona: Persona;
  activeSpId: string;
  items: KbItem[];
  threads: Thread[];
  messages: Message[];
  visits: Visit[];
  notifications: AppNotification[];
  sentPackets: SentPacket[];
  dismissedOffers: string[];
  voiceNotes: VoiceFeedback[];
  kbProposals: KbProposal[];
  providers: Provider[];
  /** Legacy rows. Load migrates these into `visits` and then clears the list. */
  appointments: Appointment[];
  issues: HouseIssue[];
  reimbursements: Reimbursement[];
  payRecords: PayRecord[];
  /** Room photos, pins, and clips. Synced as household.records notes with recordType room. */
  rooms?: import('./rooms').RoomGuide[];
  /** Shutoffs and emergency contacts. Synced as household.records notes with recordType emergency. */
  emergency?: import('./emergency').EmergencyRecord[];
  householdMembers?: import('./v3State').HouseholdMember[];
  oneTimeNotes?: import('./v3State').OneTimeNote[];
  invoices?: import('./v3State').HomeInvoice[];
  notifyPrefs?: import('./v3State').NotifyPrefs;
  ownerProfile?: import('./v3State').OwnerProfile;
  referrals?: import('./v3State').ReferralState;
}

export interface VoiceFeedback {
  id: string;
  kind: 'voice';
  spId: string;
  visitId?: string;
  createdAt: string;
  transcript: string;
  rating?: number;
  category?: CategoryId;
  audioId: string;
  mimeType: string;
  durationSec?: number;
  source: 'recording' | 'upload';
  updatedAt?: string;
}

export const THEME_SUGGESTIONS = [
  'Missed under the bed',
  'Great with plants',
  'Careful in the kitchen',
  'Left the place as asked',
  'Miso came back happy',
  'Forgot the evening pill',
  'Used the harness',
  'Felt rushed',
  'Fed the wrong amount',
  'Patient with the Bach',
  'Ran long',
];

export function kindMeta(id: SpKind) {
  return SP_KINDS.find((k) => k.id === id)!;
}

export function kindLabel(id: Audience): string {
  if (id === 'all') return 'All providers';
  return kindMeta(id).label;
}

export function audienceLabel(audience: Audience[]): string {
  if (audience.length === 0 || audience.includes('all')) return 'All providers';
  return audience.map((id) => kindLabel(id)).join(' · ');
}

export function categoryMeta(id: CategoryId) {
  return CATEGORIES.find((c) => c.id === id) ?? CATEGORIES.find((c) => c.id === 'general') ?? CATEGORIES[0];
}

export function joinKinds(audience: Audience[]): string {
  const labels = audience.filter((id) => id !== 'all').map((id) => kindLabel(id).toLowerCase());
  if (labels.length === 0) return 'every provider';
  if (labels.length === 1) return `the ${labels[0]}`;
  if (labels.length === 2) return `the ${labels[0]} and the ${labels[1]}`;
  return `the ${labels.slice(0, -1).join(', ')}, and the ${labels[labels.length - 1]}`;
}
