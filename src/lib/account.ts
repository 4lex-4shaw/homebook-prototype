import { friendlyHomeError } from './household';
import { AUTH_REDIRECT, supabase } from './supabaseClient';

export const MIN_PASSWORD_LENGTH = 8;

export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  return null;
}

export interface AccountHome {
  id: string;
  name: string;
  address: string;
  phone?: string | null;
  role: 'customer' | 'provider';
  sp_id?: string | null;
  recovery_key: string | null;
}

export async function sessionEmail(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.email ?? null;
}

export async function signInAccount(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(error.message);
}

export async function signUpAccount(email: string, password: string): Promise<string> {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: { emailRedirectTo: AUTH_REDIRECT },
  });
  if (error) throw new Error(error.message);
  if (!data.session) return 'Check your email to confirm the account, then sign in.';
  return '';
}

export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: `${AUTH_REDIRECT}?next=reset`,
  });
  if (error) throw new Error(error.message);
}

export async function updatePassword(password: string): Promise<void> {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(error.message);
}

export async function signOutAccount(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error(error.message);
}

export async function listAccountHomes(): Promise<AccountHome[]> {
  const { data, error } = await supabase.rpc('my_homes');
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as AccountHome[]) : [];
}

export interface AcceptedInvite {
  home_id: string;
  sp_id: string | null;
}

export function pickInvitedProviderHome<T extends { id: string; role: string; sp_id?: string | null }>(
  homes: T[],
  accepted: AcceptedInvite[],
): T | undefined {
  const wanted = new Set(accepted.filter((row) => row.sp_id).map((row) => row.home_id));
  const providers = homes.filter((home) => home.role === 'provider' && home.sp_id);
  return providers.find((home) => wanted.has(home.id)) ?? providers[0];
}

export async function acceptInvites(): Promise<AcceptedInvite[]> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return [];
  const result = await supabase.rpc('accept_invites');
  if (result.error || !Array.isArray(result.data)) return [];
  return result.data as AcceptedInvite[];
}

export async function claimHome(key: string): Promise<void> {
  const { error } = await supabase.rpc('claim_home', { p_key: key });
  if (error) throw new Error(friendlyHomeError(error.message));
}
