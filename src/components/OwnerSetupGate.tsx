import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { sessionUserId } from '../lib/account';
import { useHousehold } from '../lib/householdContext';
import {
  ownerSetupPathExempt,
  refreshOwnerSetupPending,
  shouldRouteToOwnerHomeCreation,
} from '../lib/ownerSetup';
import { clearPendingProviderInvite, readPendingProviderInvite } from '../lib/pendingProviderInvite';
import { providerInviteSessionHasEnded } from '../lib/providerInviteSessionRemote';
import { rememberSignupRole } from '../lib/signupRole';
import { supabase } from '../lib/supabaseClient';

async function clearEndedSavedProviderInvite(): Promise<void> {
  const token = readPendingProviderInvite();
  if (!token) return;
  if (await providerInviteSessionHasEnded(token).catch(() => false)) {
    clearPendingProviderInvite();
  }
}

/** Keep every signed-in device on owner home creation while owner_setup_pending is set. */
export function OwnerSetupGate() {
  const { mode, demo, closeHome } = useHousehold();
  const navigate = useNavigate();
  const location = useLocation();
  const modeRef = useRef(mode);
  const demoRef = useRef(demo);
  const pathRef = useRef(location.pathname);
  const closeHomeRef = useRef(closeHome);
  const navigateRef = useRef(navigate);
  modeRef.current = mode;
  demoRef.current = demo;
  pathRef.current = location.pathname;
  closeHomeRef.current = closeHome;
  navigateRef.current = navigate;

  useEffect(() => {
    let stop = false;
    let watchedUserId = '';
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const apply = async () => {
      const userId = await sessionUserId();
      if (stop || !userId) return;
      await clearEndedSavedProviderInvite();
      let pending = false;
      try {
        pending = await refreshOwnerSetupPending();
      } catch {
        if (!stop) window.setTimeout(() => { void apply(); }, 1600);
        return;
      }
      if (stop) return;
      if (!shouldRouteToOwnerHomeCreation({
        pending,
        mode: modeRef.current,
        demo: demoRef.current,
        pathname: pathRef.current,
      })) return;
      rememberSignupRole('owner');
      if (modeRef.current === 'home') closeHomeRef.current();
      if (!ownerSetupPathExempt(pathRef.current) && pathRef.current !== '/') {
        navigateRef.current('/', { replace: true });
      }
    };

    const dropChannel = async () => {
      if (!channel) return;
      const current = channel;
      channel = null;
      await supabase.removeChannel(current);
    };

    const watchUser = async (userId: string) => {
      if (stop) return;
      if (userId === watchedUserId && channel) {
        await apply();
        return;
      }
      await dropChannel();
      watchedUserId = userId;
      if (!userId) return;
      channel = supabase
        .channel(`owner-setup-${userId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'household', table: 'owner_setup_pending', filter: `user_id=eq.${userId}` },
          () => {
            void apply();
          },
        )
        .subscribe();
      await apply();
    };

    void sessionUserId().then((userId) => {
      void watchUser(userId ?? '');
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;
      void watchUser(session?.user.id ?? '');
    });
    return () => {
      stop = true;
      void dropChannel();
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    void (async () => {
      const userId = await sessionUserId();
      if (!userId) return;
      await clearEndedSavedProviderInvite();
      let pending = false;
      try {
        pending = await refreshOwnerSetupPending();
      } catch {
        return;
      }
      if (!shouldRouteToOwnerHomeCreation({ pending, mode, demo, pathname: location.pathname })) return;
      rememberSignupRole('owner');
      if (mode === 'home') closeHome();
      if (!ownerSetupPathExempt(location.pathname) && location.pathname !== '/') {
        navigate('/', { replace: true });
      }
    })();
  }, [closeHome, demo, location.pathname, mode, navigate]);

  return null;
}
