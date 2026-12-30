import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { sessionUserId } from '../lib/account';
import { watchHomeTables } from '../lib/homeRealtime';
import { useHousehold } from '../lib/householdContext';
import { refreshOwnerSetupPending, shouldRouteToOwnerHomeCreation } from '../lib/ownerSetup';
import { rememberSignupRole } from '../lib/signupRole';
import { supabase } from '../lib/supabaseClient';

/** Keep every signed-in device on owner home creation while owner_setup_pending is set. */
export function OwnerSetupGate() {
  const { mode, demo, closeHome } = useHousehold();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    let stop = false;
    let unsubscribe = () => {};

    const apply = async () => {
      const userId = await sessionUserId();
      if (stop || !userId) return;
      const pending = await refreshOwnerSetupPending();
      if (stop) return;
      if (!shouldRouteToOwnerHomeCreation({ pending, mode, demo })) return;
      rememberSignupRole('owner');
      if (mode === 'home') closeHome();
      if (!location.pathname.startsWith('/invite')) {
        navigate('/', { replace: true });
      }
    };

    const watch = async () => {
      unsubscribe();
      const userId = await sessionUserId();
      if (stop || !userId) return;
      unsubscribe = watchHomeTables(
        `owner-setup-${userId}`,
        [{ table: 'owner_setup_pending', filter: `user_id=eq.${userId}` }],
        () => {
          void apply();
        },
      ).unsubscribe;
      await apply();
    };

    void watch();
    const { data } = supabase.auth.onAuthStateChange(() => {
      void watch();
    });
    return () => {
      stop = true;
      unsubscribe();
      data.subscription.unsubscribe();
    };
  }, [closeHome, demo, location.pathname, mode, navigate]);

  return null;
}
