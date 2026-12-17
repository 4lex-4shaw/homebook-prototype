import {
  decisionRow,
  flushOutbox,
  formatPostgrestError,
  queueLegacyTickets,
  sendTicket,
  type LegacyTicket,
  type InsertClient,
  type OutboxItem,
  type TicketInsert,
} from './feedbackSync';
import { CLOSED_TICKET_STATUSES, type ReviewerDecision, type TicketStatus } from './ticketPipeline';
import { supabase } from './supabaseClient';

const OUTBOX_KEY = 'homebook.feedbackOutbox.v1';
const NAME_KEY = 'homebook.testerName';
const MIGRATED_KEY = 'homebook.feedbackMigratedIds';

export interface RemoteTicket {
  id: string;
  created_at: string;
  title: string;
  body: string;
  type: 'bug' | 'idea' | 'confusing' | 'other';
  severity: 'low' | 'medium' | 'high' | null;
  flow: string;
  step: string;
  screen: string;
  route: string;
  role: string;
  tester_name: string | null;
  context: Record<string, unknown> | null;
  app_version: string | null;
  status: TicketStatus;
}

export interface RemoteEvent {
  id: string;
  ticket_id: string;
  created_at: string;
  decision: TicketStatus;
  note: string | null;
  reviewer_email: string | null;
}

export interface TicketBuild {
  id: number;
  ticket_id: string;
  branch: string;
  pr_url: string | null;
  preview_url: string | null;
  before_screenshot_url: string | null;
  after_screenshot_url: string | null;
  summary: string | null;
  created_at: string;
}

const client: InsertClient = {
  async insert(table, row) {
    // Do not chain .select(). Anonymous visitors can insert a ticket, and they cannot read one back.
    // Asking PostgREST to return the row fails the whole submit with permission denied.
    const { error } = await supabase.from(table).insert(row);
    return { error: error ? { message: formatPostgrestError(error) } : null };
  },
};

export function readOutbox(): OutboxItem[] {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    const parsed = raw ? (JSON.parse(raw) as OutboxItem[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeOutbox(items: OutboxItem[]) {
  localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
}

export function readTesterName(): string {
  return localStorage.getItem(NAME_KEY) ?? '';
}

export function writeTesterName(name: string) {
  localStorage.setItem(NAME_KEY, name.slice(0, 100));
}

export async function submitToSupabase(row: TicketInsert): Promise<{ status: 'sent' | 'queued'; error?: string }> {
  const current = readOutbox();
  const result = await sendTicket(client, row, current);
  if (result.status === 'queued') writeOutbox(result.outbox);
  return { status: result.status, error: result.error };
}

export async function retryOutbox(): Promise<{ sent: number; left: number; error?: string }> {
  const current = readOutbox();
  if (!current.length) return { sent: 0, left: 0 };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { sent: 0, left: current.length, error: 'Offline' };
  }
  const flushed = await flushOutbox(client, current);
  writeOutbox(flushed.outbox);
  return {
    sent: flushed.sent,
    left: flushed.outbox.length,
    error: flushed.outbox[0]?.lastError,
  };
}

export async function reviewerStatus(): Promise<{ signedIn: boolean; email: string | null; reviewer: boolean; error?: string }> {
  const { data, error } = await supabase.auth.getSession();
  if (error) return { signedIn: false, email: null, reviewer: false, error: error.message };
  const email = data.session?.user.email ?? null;
  if (!email) return { signedIn: false, email: null, reviewer: false };
  const check = await supabase.rpc('is_reviewer');
  if (check.error) return { signedIn: true, email, reviewer: false, error: check.error.message };
  return { signedIn: true, email, reviewer: check.data === true };
}

const TICKET_LIST = 'id,created_at,title,body,type,severity,flow,step,screen,route,role,tester_name,app_version,status';
const EVENT_LIST = 'id,ticket_id,created_at,decision,note,reviewer_email';

export async function loadReviewQueue(options?: { context?: boolean }): Promise<{ tickets: RemoteTicket[]; events: RemoteEvent[]; error?: string }> {
  const columns = options?.context ? `${TICKET_LIST},context` : TICKET_LIST;
  const [tickets, events] = await Promise.all([
    supabase.from('ticket_status').select(columns).order('created_at', { ascending: false }),
    supabase.from('ticket_events').select(EVENT_LIST).order('created_at', { ascending: true }),
  ]);
  if (tickets.error) return { tickets: [], events: [], error: tickets.error.message };
  if (events.error) return { tickets: (tickets.data ?? []) as unknown as RemoteTicket[], events: [], error: events.error.message };
  return {
    tickets: (tickets.data ?? []) as unknown as RemoteTicket[],
    events: (events.data ?? []) as unknown as RemoteEvent[],
  };
}

export interface TicketAccess {
  /** all: reviewer sees every ticket. own: signed-in author. none: signed out, so there is no count to show. */
  scope: 'all' | 'own' | 'none';
  /** Open tickets inside that scope. Row security decides which rows exist; this does not filter by hand. */
  count: number;
}

/** Open-ticket count for the signed-in scope. Does not download ticket bodies. */
export async function countOpenTickets(): Promise<TicketAccess> {
  const who = await reviewerStatus();
  if (!who.signedIn) return { scope: 'none', count: 0 };
  const result = await supabase
    .from('ticket_status')
    .select('id', { count: 'exact', head: true })
    .not('status', 'in', `(${CLOSED_TICKET_STATUSES.map((status) => `"${status}"`).join(',')})`);
  if (result.error) return { scope: who.reviewer ? 'all' : 'own', count: 0 };
  return { scope: who.reviewer ? 'all' : 'own', count: result.count ?? 0 };
}

export async function submitDecision(ticketId: string, decision: ReviewerDecision, note: string): Promise<string | null> {
  const row = decisionRow(ticketId, decision, note);
  const result = await client.insert('ticket_events', row);
  return result.error?.message ?? null;
}

export async function loadTicketBuilds(): Promise<{ builds: TicketBuild[]; error?: string }> {
  const builds = await supabase.from('ticket_builds').select('*').order('created_at', { ascending: false });
  if (builds.error) return { builds: [], error: builds.error.message };
  return { builds: (builds.data ?? []) as TicketBuild[] };
}

export function latestBuild(builds: TicketBuild[], ticketId: string): TicketBuild | null {
  return builds.find((build) => build.ticket_id === ticketId) ?? null;
}

export function eventsFor(events: RemoteEvent[], ticketId: string): RemoteEvent[] {
  return events.filter((event) => event.ticket_id === ticketId);
}

const LOCAL_KEY = 'homebook.appFeedback.v1';

interface LocalTicket {
  id: string;
  title: string;
  description: string;
  type: TicketInsert['type'];
  severity?: TicketInsert['severity'];
  createdAt: string;
  context: TicketInsert['context'] & {
    flow?: string;
    step?: string;
    screen?: string;
    route?: string;
    role?: string;
    appVersion?: string;
    commit?: string;
    activeSpId?: string;
    entityIds?: Record<string, string>;
    viewport?: string;
    device?: string;
    overlay?: string | null;
    routeFlow?: string;
    routeStep?: string;
    routeScreen?: string;
  };
}

export function localTicketsToUpload(): { id: string; row: TicketInsert }[] {
  let parsed: LocalTicket[] = [];
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    parsed = raw ? (JSON.parse(raw) as LocalTicket[]) : [];
  } catch {
    parsed = [];
  }
  const migrated = new Set(JSON.parse(localStorage.getItem(MIGRATED_KEY) || '[]') as string[]);
  return parsed
    .filter((ticket) => ticket?.description && !migrated.has(ticket.id))
    .map((ticket) => ({
      id: ticket.id,
      row: {
        id: crypto.randomUUID(),
        created_at: ticket.createdAt || new Date().toISOString(),
        title: (ticket.title || ticket.description).slice(0, 200),
        body: ticket.description.slice(0, 5000),
        type: ticket.type,
        severity: ticket.severity ?? null,
        flow: String(ticket.context?.flow || 'unknown').slice(0, 200),
        step: String(ticket.context?.step || 'unknown').slice(0, 200),
        screen: String(ticket.context?.screen || 'unknown').slice(0, 200),
        route: String(ticket.context?.route || '/').slice(0, 500),
        role: String(ticket.context?.role || 'customer'),
        tester_name: 'Local browser',
        context: ticket.context ?? {},
        app_version: String(ticket.context?.appVersion || 'local').slice(0, 40),
      },
    }));
}

let migrationRun: Promise<{ sent: number; queued: number }> | null = null;

export function migrateLocalTickets(): Promise<{ sent: number; queued: number }> {
  if (!migrationRun) {
    migrationRun = runLegacyMigration().finally(() => {
      migrationRun = null;
    });
  }
  return migrationRun;
}

async function runLegacyMigration(): Promise<{ sent: number; queued: number }> {
  let parsed: LegacyTicket[] = [];
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    parsed = raw ? (JSON.parse(raw) as LegacyTicket[]) : [];
  } catch {
    parsed = [];
  }
  const migrated = JSON.parse(localStorage.getItem(MIGRATED_KEY) || '[]') as string[];
  const queued = queueLegacyTickets(readOutbox(), migrated, parsed, readTesterName());
  if (!queued.added) return { sent: 0, queued: 0 };
  writeOutbox(queued.outbox);
  localStorage.setItem(MIGRATED_KEY, JSON.stringify(queued.migratedIds));
  const addedIds = new Set(queued.outbox.slice(-queued.added).map((item) => item.id));
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { sent: 0, queued: queued.added };
  }
  const flushed = await flushOutbox(client, readOutbox());
  writeOutbox(flushed.outbox);
  const left = new Set(flushed.outbox.map((item) => item.id));
  let sent = 0;
  let stillQueued = 0;
  for (const id of addedIds) {
    if (left.has(id)) stillQueued += 1;
    else sent += 1;
  }
  return { sent, queued: stillQueued };
}

export async function uploadLocalTickets(): Promise<{ uploaded: number; failed: number; error?: string }> {
  const result = await migrateLocalTickets();
  return {
    uploaded: result.sent,
    failed: result.queued,
    error: result.queued ? 'Queued, will send' : undefined,
  };
}
