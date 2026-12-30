import type { PostalAddress } from './address';
import { friendlyHomeError } from './household';
import { emailOk } from './providers';
import { supabase } from './supabaseClient';

export type JoinStatus = 'pending' | 'approved' | 'denied' | 'cancelled' | 'already_member' | 'already_pending';

export interface OwnJoinRequest {
  id: string;
  status: string;
  note: string;
  address: string;
  created_at: string;
  decided_at: string | null;
}

export interface OwnerJoinRequest {
  id: string;
  status: string;
  note: string;
  created_at: string;
  email: string;
}

export const ADDRESS_OWNED_COPY = 'Someone already manages this address.';
export const HOME_CLAIMED_COPY = 'This home now belongs to an account. Sign in to that account or request to join.';

export function startHomeStep(input: { signedIn: boolean; existsOwned: boolean }): 'local' | 'request' | 'create' {
  if (!input.signedIn) return 'local';
  if (input.existsOwned) return 'request';
  return 'create';
}

export function shouldListJoinRequests(input: {
  signedIn: boolean;
  role?: string;
  homeId: string | null;
  /** False for an approved member who is not the owner. */
  isOwner?: boolean;
  /** When set, the call waits until this home is still in the account list. */
  ownedHomeIds?: string[];
}): boolean {
  if (!input.signedIn || !input.homeId || input.role === 'provider') return false;
  if (input.isOwner === false && input.role !== 'co_owner') return false;
  if (input.ownedHomeIds && !input.ownedHomeIds.includes(input.homeId)) return false;
  return true;
}

export function quietJoinError(message: string): boolean {
  const text = message.toLowerCase();
  return text.includes('not allowed') || text.includes('only the home owner') || text.includes('sign in first') || text.includes('sign in, then try again');
}

export function ownRequestLine(row: { status: string; note?: string; address?: string }): string {
  return [row.address?.trim(), row.status, row.note?.trim()].filter(Boolean).join(' · ');
}

export const TRANSFER_REFUSED_COPY = 'That transfer could not be completed.';
export const TRANSFER_EMAIL_COPY = 'That email doesn’t look right.';
export const TRANSFER_SELF_COPY = 'You already own this home.';
export const RECIPIENT_IS_PROVIDER_COPY = 'That person is already a provider for this home. Choose another account so their provider access stays.';

export const TRANSFER_REQUESTED_COPY = 'Transfer requested. They can accept it from Your homes. You keep this home until they do.';

export function transferProblem(email: string, selfEmail = ''): string | null {
  const value = email.trim();
  if (!value || !emailOk(value)) return TRANSFER_EMAIL_COPY;
  if (selfEmail.trim() && value.toLowerCase() === selfEmail.trim().toLowerCase()) return TRANSFER_SELF_COPY;
  return null;
}

export function transferErrorMessage(message: string): string {
  const text = message.toLowerCase();
  if (text.includes('recipient_is_provider')) return RECIPIENT_IS_PROVIDER_COPY;
  if (text.includes('already_owner') || text.includes('already own')) return TRANSFER_SELF_COPY;
  if (
    text.includes('invalid email')
    || text.includes('23514')
    || text.includes('failing row')
    || text.includes('check constraint')
  ) {
    return TRANSFER_EMAIL_COPY;
  }
  if (text.includes('acceptance_required')) return 'That transfer needs the other person to accept it. The home stays with you until then.';
  if (text.includes('not allowed') || text.includes('account not found') || text.includes('only the home owner')) return TRANSFER_REFUSED_COPY;
  return friendlyHomeError(message);
}

export interface TransferOffer {
  id: string;
  home_id: string;
  home_name?: string;
  email: string;
  created_at: string;
}

export interface HomeMember {
  user_id: string;
  email: string;
  is_owner: boolean;
  created_at: string;
}

function readOffers(data: unknown): TransferOffer[] {
  if (!Array.isArray(data)) return [];
  return data.filter((row): row is TransferOffer => Boolean(row) && typeof row === 'object' && typeof (row as TransferOffer).id === 'string');
}

export function joinRequestSentence(status: string): string {
  if (status === 'pending' || status === 'already_pending' || status === 'received') {
    return 'Request sent. If someone already manages this address, they can approve it. Homebook did not tell you whether they do.';
  }
  if (status === 'already_member') return 'You already have this home on your account.';
  if (status === 'approved') return 'Approved. Open the home from your account.';
  if (status === 'denied') return 'Denied.';
  return 'The request was saved.';
}

function parts(address: PostalAddress) {
  return {
    p_line1: address.line1,
    p_line2: address.line2,
    p_city: address.city,
    p_state: address.state,
    p_zip: address.zip,
  };
}

export async function findHomeByAddress(address: PostalAddress): Promise<boolean> {
  const { data, error } = await supabase.rpc('find_home_by_address', parts(address));
  if (error) throw new Error(friendlyHomeError(error.message));
  return Boolean(data && typeof data === 'object' && (data as { exists_owned?: boolean }).exists_owned);
}

export const JOIN_EMAIL_REQUIRED_COPY = 'This person needs to add and verify an email before they can join';

export async function requestJoinHome(address: PostalAddress, note: string): Promise<string> {
  const { data, error } = await supabase.rpc('request_join_home', { ...parts(address), p_note: note });
  if (error) throw new Error(friendlyHomeError(error.message));
  const status = data && typeof data === 'object' && 'status' in data ? String((data as { status: string }).status) : 'pending';
  if (status === 'add_email_required') throw new Error('Add and verify an email address.');
  return joinRequestSentence(status);
}

export async function myJoinRequests(): Promise<OwnJoinRequest[]> {
  const { data, error } = await supabase.rpc('my_join_requests');
  if (error) throw new Error(friendlyHomeError(error.message));
  return Array.isArray(data) ? (data as OwnJoinRequest[]) : [];
}

export async function listJoinRequests(homeId: string): Promise<OwnerJoinRequest[]> {
  const { data, error } = await supabase.rpc('list_join_requests', { p_home_id: homeId });
  if (error) {
    if (quietJoinError(error.message)) return [];
    throw new Error(friendlyHomeError(error.message));
  }
  return Array.isArray(data) ? (data as OwnerJoinRequest[]) : [];
}

export async function approveJoinRequest(id: string): Promise<void> {
  const { error } = await supabase.rpc('approve_join_request', { p_id: id });
  if (error) {
    if (error.message.includes(JOIN_EMAIL_REQUIRED_COPY)) throw new Error(JOIN_EMAIL_REQUIRED_COPY);
    throw new Error(friendlyHomeError(error.message));
  }
}

export async function denyJoinRequest(id: string): Promise<void> {
  const { error } = await supabase.rpc('deny_join_request', { p_id: id });
  if (error) throw new Error(friendlyHomeError(error.message));
}

export async function transferHome(homeId: string, email: string, selfEmail = ''): Promise<string> {
  const problem = transferProblem(email, selfEmail);
  if (problem) throw new Error(problem);
  const { error } = await supabase.rpc('request_home_transfer', {
    p_home_id: homeId,
    p_email: email.trim(),
  });
  if (error) throw new Error(transferErrorMessage(error.message));
  return TRANSFER_REQUESTED_COPY;
}

export async function listHomeMembers(homeId: string): Promise<HomeMember[]> {
  const { data, error } = await supabase.rpc('list_home_members', { p_home_id: homeId });
  if (error) {
    if (quietJoinError(error.message)) return [];
    throw new Error(friendlyHomeError(error.message));
  }
  return Array.isArray(data) ? (data as HomeMember[]) : [];
}

export async function removeHomeMember(homeId: string, userId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_home_member', { p_home_id: homeId, p_user_id: userId });
  if (error) throw new Error(friendlyHomeError(error.message));
}

export async function myTransferOffers(): Promise<TransferOffer[]> {
  const { data, error } = await supabase.rpc('my_transfer_offers');
  if (error) throw new Error(transferErrorMessage(error.message));
  return readOffers(data);
}

export async function myOutgoingTransfers(homeId: string): Promise<TransferOffer[]> {
  const { data, error } = await supabase.rpc('my_outgoing_transfers', { p_home_id: homeId });
  if (error) throw new Error(transferErrorMessage(error.message));
  return readOffers(data);
}

export async function acceptHomeTransfer(id: string): Promise<void> {
  const { error } = await supabase.rpc('accept_home_transfer', { p_id: id });
  if (error) throw new Error(transferErrorMessage(error.message));
}

export async function cancelHomeTransfer(id: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_home_transfer', { p_id: id });
  if (error) throw new Error(transferErrorMessage(error.message));
}
