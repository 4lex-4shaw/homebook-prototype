import { useEffect } from 'react';
import {
  deviceIsOffline,
  emailLinkExchangeInFlight,
  goToSignInAfterLogout,
  handleRemoteSignOut,
  isDefinitiveAuthFailure,
  isNetworkAuthFailure,
  shouldAutoClearRevokedSession,
  type AuthFailureInfo,
} from '../lib/sessionCleanup';
import { readMode } from '../lib/householdCache';
import { installSignOutFetchGuard } from '../lib/signOutFlag';
import { sessionAccountPhone } from '../lib/signupPhone';
import { supabase } from '../lib/supabaseClient';

function asAuthFailure(error: unknown): AuthFailureInfo | null {
  if (!error || typeof error !== 'object') {
    return error instanceof Error ? { name: error.name, message: error.message } : null;
  }
  return error as AuthFailureInfo;
}

async function dropRevokedSession(): Promise<void> {
  if (readMode() === 'demo' || deviceIsOffline() || emailLinkExchangeInFlight()) return;
  await handleRemoteSignOut();
  goToSignInAfterLogout();
}

async function inspectSession(): Promise<'signed-in' | 'keep' | 'revoked'> {
  if (deviceIsOffline() || emailLinkExchangeInFlight()) return 'keep';
  try {
    const { data, error } = await supabase.auth.getSession();
    if (data.session?.user?.id) return 'signed-in';
    if (error && isNetworkAuthFailure(asAuthFailure(error))) return 'keep';
    if (error && isDefinitiveAuthFailure(asAuthFailure(error))) return 'revoked';
    return shouldAutoClearRevokedSession() ? 'revoked' : 'keep';
  } catch (caught) {
    const failure = asAuthFailure(caught);
    if (deviceIsOffline() || isNetworkAuthFailure(failure)) return 'keep';
    if (isDefinitiveAuthFailure(failure)) return 'revoked';
    return 'keep';
  }
}

/** When Auth drops the session for a real revoke, clear this device and return to sign-in. */
export function SessionWatch() {
  useEffect(() => {
    installSignOutFetchGuard();
    let stop = false;

    const reconcile = async () => {
      const status = await inspectSession();
      if (stop || status !== 'revoked') return;
      await dropRevokedSession();
    };

    void reconcile();
    void sessionAccountPhone().catch(() => undefined);

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (deviceIsOffline() || readMode() === 'demo') return;
      if (event === 'SIGNED_OUT') {
        void dropRevokedSession();
        return;
      }
      if (session?.user?.id) {
        void sessionAccountPhone().catch(() => undefined);
        return;
      }
      if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') {
        void reconcile();
      }
    });

    const onVisible = () => {
      if (document.visibilityState === 'visible') void reconcile();
    };
    const onOnline = () => {
      void reconcile();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);

    return () => {
      stop = true;
      data.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  return null;
}
