import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { sessionUserId } from '../lib/account';
import { useHousehold } from '../lib/householdContext';
import {
  noteOwnerSetupRetryFailure,
  ownerSetupPathExempt,
  refreshOwnerSetupPending,
  shouldHoldOwnerSetup,
} from '../lib/ownerSetup';
import { clearEndedSavedProviderInvite } from '../lib/pendingProviderInviteCheck';
import { rememberSignupRole } from '../lib/signupRole';
import { supabase } from '../lib/supabaseClient';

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
    let retryTimer = 0;
    let channelChain = Promise.resolve();

    const enqueueChannel = (work: () => Promise<void>) => {
      channelChain = channelChain.then(work, work);
      return channelChain;
    };

    const apply = async () => {
      const userId = await sessionUserId();
      if (stop || !userId) return;
      await clearEndedSavedProviderInvite();
      let pending = false;
      try {
        pending = await refreshOwnerSetupPending();
      } catch {
        if (!stop) {
          window.clearTimeout(retryTimer);
          retryTimer = window.setTimeout(() => { void apply(); }, noteOwnerSetupRetryFailure());
        }
        return;
      }
      if (stop) return;
      if (!shouldHoldOwnerSetup({ pending, mode: modeRef.current, demo: demoRef.current })) return;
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

    const watchUser = (userId: string) => {
      const switched = enqueueChannel(async () => {
        if (stop) return;
        if (userId === watchedUserId && channel) return;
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
      });
      void switched.then(() => {
        if (!stop) void apply();
      });
      return switched;
    };

    void sessionUserId().then((userId) => {
      void watchUser(userId ?? '');
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;
      const nextId = session?.user.id ?? '';
      if (!nextId || nextId !== watchedUserId) {
        void dropChannel();
        watchedUserId = '';
      }
      void watchUser(nextId);
    });
    return () => {
      stop = true;
      window.clearTimeout(retryTimer);
      void dropChannel();
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    void (async () => {
      const userId = await sessionUserId();
      if (!userId) return;
      let pending = false;
      try {
        pending = await refreshOwnerSetupPending();
      } catch {
        return;
      }
      if (!shouldHoldOwnerSetup({ pending, mode, demo })) return;
      rememberSignupRole('owner');
      if (mode === 'home') closeHome();
      if (!ownerSetupPathExempt(location.pathname) && location.pathname !== '/') {
        navigate('/', { replace: true });
      }
    })();
  }, [closeHome, demo, location.pathname, mode, navigate]);

  return null;
}
