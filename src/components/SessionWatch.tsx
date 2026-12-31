import { useEffect, useRef } from 'react';
import { leftoverSignedInDeviceState, goToSignInAfterLogout, handleRemoteSignOut } from '../lib/sessionCleanup';
import { readMode } from '../lib/householdCache';
import { supabase } from '../lib/supabaseClient';

async function sessionPresent(): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    return Boolean(data.session?.user?.id);
  } catch {
    return false;
  }
}

async function dropRevokedSession(): Promise<void> {
  if (readMode() === 'demo') return;
  await handleRemoteSignOut();
  goToSignInAfterLogout();
}

/** When Auth drops the session, clear this device and return to sign-in. */
export function SessionWatch() {
  const hadSession = useRef(false);

  useEffect(() => {
    let stop = false;

    const reconcile = async () => {
      const signedIn = await sessionPresent();
      if (stop) return;
      if (signedIn) {
        hadSession.current = true;
        return;
      }
      if (hadSession.current || leftoverSignedInDeviceState()) {
        hadSession.current = false;
        await dropRevokedSession();
      }
    };

    void reconcile();

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') {
        if (session?.user?.id) hadSession.current = true;
        return;
      }
      if (event === 'SIGNED_OUT' || !session) {
        if (readMode() === 'demo') return;
        if (!hadSession.current && !leftoverSignedInDeviceState()) return;
        hadSession.current = false;
        void dropRevokedSession();
      }
    });

    const onVisible = () => {
      if (document.visibilityState === 'visible') void reconcile();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      stop = true;
      data.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return null;
}
