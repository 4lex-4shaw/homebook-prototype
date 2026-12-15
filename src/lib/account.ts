import { AUTH_REDIRECT, supabase } from './supabaseClient';

export interface AccountHome {
  id: string;
  name: string;
  address: string;
  phone?: string | null;
  role: 'customer' | 'provider';
  recovery_key: string;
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
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: { emailRedirectTo: AUTH_REDIRECT },
  });
  if (error) throw new Error(error.message);
  if (!data.session) return 'Check your email to confirm the account, then sign in.';
  return '';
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

export async function acceptInvites(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return;
  await supabase.rpc('accept_invites');
}

export async function claimHome(key: string): Promise<void> {
  const { error } = await supabase.rpc('claim_home', { p_key: key });
  if (error) throw new Error(error.message);
}
