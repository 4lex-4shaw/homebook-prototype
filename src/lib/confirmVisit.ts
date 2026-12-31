import { applyEventRequestDecision } from './eventRequest';
import { generateHouseholdKey } from './household';
import { confirmationText, indefiniteArticle, isIos, smsHref } from './sms';
import { supabase } from './supabaseClient';
import { parseInviteProfile, type InviteProfile } from './inviteProfile';
import { kindLabel, type Provider, type State } from './types';

export interface YesRequest {
  token: string;
  summary: string;
  href: string;
  link: string;
  message: string;
}

export function yesLink(token: string, pageUrl: string): string {
  const base = pageUrl.endsWith('/') ? pageUrl : `${pageUrl}/`;
  return `${base}#/yes/${token}`;
}

/** Prepare a confirmation link. Nothing is texted. A phone number only builds an optional Messages draft. */
export function askForYes(input: {
  provider?: Provider;
  appointment?: string;
  when: string;
  place?: string;
  pageUrl?: string;
  requestText?: string;
}): { ok: true } & YesRequest | { ok: false; reason: string } {
  const phone = input.provider?.phone?.trim() ?? '';
  const appointment =
    input.appointment?.trim() || input.provider?.service?.trim() || (input.provider ? kindLabel(input.provider.kind) : 'service');
  const token = generateHouseholdKey();
  const page =
    input.pageUrl ||
    (typeof window === 'undefined' ? 'https://4lex-4shaw.github.io/homebook-prototype/' : `${window.location.origin}${import.meta.env.BASE_URL || '/'}`);
  const link = yesLink(token, page);
  const place = input.place?.trim() || 'your home';
  const who = input.provider?.name?.trim() || 'there';
  const summary = `${who} · ${appointment} · ${input.when} · ${place}`;
  const readable = `Hi ${who}, tap the link below to confirm ${indefiniteArticle(appointment)} ${appointment} appointment for ${input.when} at ${place}.\n${link}`;
  const requestText = input.requestText?.trim();
  const smsBody = requestText ? `${requestText}\n${link}` : confirmationText({ name: who, appointment, when: input.when, place, yesUrl: link });
  const href = phone ? smsHref(phone, smsBody, isIos()) : '';
  return { ok: true, token, summary, href, link, message: requestText ? smsBody : `${summary}\n${readable}` };
}

export function applyYes(state: State, token: string, at = new Date().toISOString()): State {
  let changed = false;
  const confirmedIds: string[] = [];
  const visits = state.visits.map((visit) => {
    if (visit.confirmToken !== token || visit.status !== 'awaiting') return visit;
    if (visit.eventStatus === 'rejected') return visit;
    changed = true;
    confirmedIds.push(visit.id);
    return {
      ...visit,
      status: 'scheduled' as const,
      confirmStatus: 'yes' as const,
      updatedAt: at,
    };
  });
  const appointments = state.appointments.map((row) => {
    if (row.confirmToken !== token || row.confirmStatus !== 'awaiting') return row;
    changed = true;
    return { ...row, confirmStatus: 'yes' as const, updatedAt: at };
  });
  let next = changed ? { ...state, visits, appointments } : state;
  for (const visitId of confirmedIds) {
    const visit = next.visits.find((row) => row.id === visitId);
    if (visit?.eventStatus === 'pending') next = applyEventRequestDecision(next, visitId, 'confirmed', at);
  }
  return next;
}

export interface ConfirmationPreview {
  status: 'pending' | 'yes' | 'no' | 'canceled';
  summary: string;
  profile: InviteProfile | null;
}

export async function confirmationCreate(
  key: string,
  token: string,
  visitId: string,
  summary: string,
  profile?: InviteProfile,
): Promise<void> {
  const { error } = await supabase.rpc('confirmation_create', {
    p_key: key,
    p_token: token,
    p_visit_id: visitId,
    p_summary: summary,
    p_profile: profile ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function confirmationPreview(token: string): Promise<ConfirmationPreview | null> {
  const { data, error } = await supabase.rpc('confirmation_preview', { p_token: token });
  if (error) throw new Error(error.message);
  return readConfirmation(data);
}

function readConfirmation(data: unknown): ConfirmationPreview | null {
  if (!data || typeof data !== 'object') return null;
  const row = data as { status?: string; summary?: string; profile?: unknown };
  if (row.status !== 'pending' && row.status !== 'yes' && row.status !== 'no' && row.status !== 'canceled') return null;
  if (!row.summary) return null;
  return { status: row.status, summary: row.summary, profile: parseInviteProfile(row.profile) };
}

export interface JoinedHome {
  role: 'customer' | 'provider';
  id: string;
  name: string;
  address: string;
  phone: string | null;
  sp_id: string | null;
}

export async function joinConfirmedHome(token: string): Promise<JoinedHome> {
  const { data, error } = await supabase.rpc('join_confirmed_home', { p_token: token });
  if (error) throw new Error(error.message);
  const row = data as Partial<JoinedHome> & { status?: string } | null;
  if (row?.status === 'add_email_required') throw new Error('add_email_required');
  if (!row?.id || (row.role !== 'customer' && row.role !== 'provider')) throw new Error('Could not open that home.');
  return {
    role: row.role,
    id: row.id,
    name: row.name ?? '',
    address: row.address ?? '',
    phone: row.phone ?? null,
    sp_id: row.sp_id ?? null,
  };
}

export async function confirmationYes(token: string): Promise<ConfirmationPreview | null> {
  const { data, error } = await supabase.rpc('confirmation_yes', { p_token: token });
  if (error) throw new Error(error.message);
  return readConfirmation(data);
}

export async function confirmationRevoke(visitId: string): Promise<void> {
  const { readMeta } = await import('./householdCache');
  const meta = readMeta();
  if (!meta) return;
  const { error } = await supabase.rpc('confirmation_revoke', {
    p_key: meta.key || '',
    p_visit_id: visitId,
    p_home_id: meta.homeId,
  });
  if (error && !/could not find|schema cache|does not exist/i.test(error.message)) {
    throw new Error(error.message);
  }
}

export const CONFIRM_STATUS_RETRY_COPY = 'Could not check visit confirmations. Try again.';
const CONFIRM_STATUS_BACKOFF_START_MS = 15_000;
const CONFIRM_STATUS_BACKOFF_MAX_MS = 5 * 60_000;
const confirmStatusFailures = new Map<string, { at: number; waitMs: number; tries: number; error: Error }>();

export function resetConfirmStatusFailures(): void {
  confirmStatusFailures.clear();
}

export function confirmStatusWaitMs(tries: number): number {
  return Math.min(CONFIRM_STATUS_BACKOFF_MAX_MS, CONFIRM_STATUS_BACKOFF_START_MS * 2 ** Math.max(0, tries - 1));
}

export function confirmationStatusErrorCopy(message: string): string {
  if (/too many requests|too many attempts/i.test(message)) {
    return 'Too many confirmation checks. Wait a bit and try again.';
  }
  return CONFIRM_STATUS_RETRY_COPY;
}

export async function confirmationStatus(key: string, token: string): Promise<'pending' | 'yes' | 'no' | 'canceled' | 'missing'> {
  const failure = confirmStatusFailures.get(token);
  if (failure && Date.now() - failure.at < failure.waitMs) {
    throw failure.error;
  }
  const { data, error } = await supabase.rpc('confirmation_status', { p_key: key, p_token: token });
  if (error) {
    const tries = (failure?.tries ?? 0) + 1;
    const wrapped = new Error(error.message);
    confirmStatusFailures.set(token, { at: Date.now(), waitMs: confirmStatusWaitMs(tries), tries, error: wrapped });
    throw wrapped;
  }
  confirmStatusFailures.delete(token);
  if (data === 'yes' || data === 'no' || data === 'pending' || data === 'canceled' || data === 'missing') return data;
  return 'missing';
}

export async function settleConfirmations(key: string, state: State): Promise<{ state: State; error: string }> {
  const waiting = [
    ...state.visits.filter((visit) => visit.status === 'awaiting' && visit.confirmToken && visit.confirmSummary),
    ...state.appointments.filter((row) => row.confirmStatus === 'awaiting' && row.confirmToken && row.confirmSummary),
  ];
  let next = state;
  let error = '';
  for (const item of waiting) {
    const token = item.confirmToken!;
    const summary = item.confirmSummary!;
    try {
      let status = await confirmationStatus(key, token);
      if (status === 'canceled' || status === 'no') continue;
      if (status === 'missing') {
        await confirmationCreate(key, token, item.id, summary, item.confirmProfile);
        status = 'pending';
      }
      if (status === 'yes') next = applyYes(next, token);
    } catch (caught) {
      error = caught instanceof Error ? caught.message : CONFIRM_STATUS_RETRY_COPY;
    }
  }
  return { state: next, error };
}
