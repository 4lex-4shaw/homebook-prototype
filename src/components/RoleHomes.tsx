import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { forgetAccountHomesCache, listAccountHomes, sessionSignedIn, type AccountHome } from '../lib/account';
import { useHousehold } from '../lib/householdContext';
import { HOMES_CHANGED_EVENT } from '../lib/removeHome';
import { accountHomeKey, homesForSide, type RoleSide } from '../lib/roleView';

/** Homes already on this account for the side being viewed. Shown while no home is open on that side. */
export function RoleHomes({ side }: { side: RoleSide }) {
  const { openAccountHome } = useHousehold();
  const navigate = useNavigate();
  const [homes, setHomes] = useState<AccountHome[]>([]);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        if (!(await sessionSignedIn())) return;
        const rows = await listAccountHomes();
        if (stop) return;
        setHomes(homesForSide(rows, side));
        setError('');
      } catch {
        if (!stop) setError('Could not load the homes on this account.');
      }
    };
    void load();
    window.addEventListener(HOMES_CHANGED_EVENT, load);
    return () => {
      stop = true;
      window.removeEventListener(HOMES_CHANGED_EVENT, load);
    };
  }, [side, attempt]);

  if (!homes.length && !error) return null;
  return (
    <section className="card stack" data-testid="role-homes">
      <h2 style={{ margin: 0 }}>{side === 'provider' ? 'Your provider homes' : 'Your homes'}</h2>
      {homes.map((home) => (
        <button
          key={accountHomeKey(home)}
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            void openAccountHome(home)
              .then(() => navigate(side === 'provider' ? '/sp' : '/'))
              .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : `Could not open ${home.name}.`));
          }}
        >
          {home.name}
        </button>
      ))}
      {error ? (
        <>
          <p className="notice" style={{ margin: 0 }}>{error}</p>
          <button
            type="button"
            className="btn btn-soft"
            onClick={() => {
              forgetAccountHomesCache();
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </button>
        </>
      ) : null}
    </section>
  );
}
