import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listAccountHomes, sessionSignedIn, type AccountHome } from '../lib/account';
import { readMeta } from '../lib/householdCache';
import { useHousehold } from '../lib/householdContext';
import { HOMES_CHANGED_EVENT } from '../lib/removeHome';
import { homesForSide, rememberRoleHome } from '../lib/roleView';

export interface DemoProperty {
  id: string;
  name: string;
  address: string;
  providers: Array<{
    id: string;
    name: string;
    trade: string;
    emoji: string;
    tone: 'sage' | 'warn' | 'blue' | 'muted';
    next: string;
    status: string;
    onSite?: boolean;
  }>;
  rooms: Array<{ id: string; label: string; blurb: string; trade: string }>;
}

export const DEMO_PROPERTIES: DemoProperty[] = [
  {
    id: 'demo-chelsea',
    name: 'Chelsea · Apt 4B',
    address: '412 West 22nd Street',
    providers: [],
    rooms: [],
  },
  {
    id: 'demo-hudson',
    name: 'Hudson Valley Cabin',
    address: '84 River Road, Hudson, NY',
    providers: [
      { id: 'sp-carlos', name: 'Carlos Diaz', trade: 'Caretaker', emoji: '🧑🏻‍🔧', tone: 'sage', next: 'Next Sat · 10:00 AM–12:00 PM', status: 'Scheduled' },
      { id: 'sp-elena', name: 'Elena Novak', trade: 'Landscaping', emoji: '👩🏼‍🌾', tone: 'blue', next: 'Next Tue · 8:30 AM–11:00 AM', status: 'Scheduled' },
    ],
    rooms: [
      { id: 'boiler', label: 'Utility & Boiler', blurb: 'Well pump, winter shutoff valves', trade: 'Handyman' },
      { id: 'deck', label: 'Deck & Firepit', blurb: 'Propane line & cover storage', trade: 'Landscaping' },
    ],
  },
];

export function HeroHomeSwitcher({
  demo,
  currentTitle,
  currentAddress,
  demoPropertyId = 'demo-chelsea',
  onSelectDemoProperty,
}: {
  demo: boolean;
  currentTitle: string;
  currentAddress?: string;
  demoPropertyId?: string;
  onSelectDemoProperty?: (id: string) => void;
}) {
  const { openAccountHome, epoch } = useHousehold();
  const navigate = useNavigate();
  const [homes, setHomes] = useState<AccountHome[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [homesError, setHomesError] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const meta = demo ? null : readMeta();

  useEffect(() => {
    if (demo) {
      setHomes([]);
      return;
    }
    let stop = false;
    const load = () => {
      void sessionSignedIn().then(async (signedIn) => {
        if (!signedIn || stop) return;
        try {
          const rows = await listAccountHomes({ fresh: true });
          if (!stop) {
            setHomes(rows);
            setHomesError('');
          }
        } catch (caught) {
          if (!stop) setHomesError(caught instanceof Error ? caught.message : 'Could not load the homes on this account. Try again.');
        }
      });
    };
    load();
    window.addEventListener(HOMES_CHANGED_EVENT, load);
    return () => {
      stop = true;
      window.removeEventListener(HOMES_CHANGED_EVENT, load);
    };
  }, [demo, epoch]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const ownerHomes = useMemo(() => {
    const list = homesForSide(homes, 'owner');
    const seen = new Set<string>();
    return list.filter((home) => {
      if (seen.has(home.id)) return false;
      seen.add(home.id);
      return true;
    });
  }, [homes]);

  const hasMultiple = demo ? DEMO_PROPERTIES.length > 1 && Boolean(onSelectDemoProperty) : ownerHomes.length > 1;
  const activeDemo = demo ? (DEMO_PROPERTIES.find((row) => row.id === demoPropertyId) ?? DEMO_PROPERTIES[0]) : null;
  const displayTitle = demo && activeDemo ? activeDemo.name : currentTitle;
  const displayAddress = demo && activeDemo ? activeDemo.address : currentAddress;

  const chooseLiveHome = async (home: AccountHome) => {
    if (busy) return;
    setOpen(false);
    if (home.id === meta?.homeId) return;
    setBusy(true);
    try {
      await openAccountHome(home);
      rememberRoleHome('owner', home.id);
      navigate('/');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={wrapRef} className="hero-home-wrap">
      {homesError ? (
        <p className="notice" role="alert" data-testid="homes-list-retry">
          {homesError}{' '}
          <button type="button" className="btn btn-small" onClick={() => { setHomesError(''); window.dispatchEvent(new Event(HOMES_CHANGED_EVENT)); }}>Try again</button>
        </p>
      ) : null}
      <h1 className="page-title" style={{ margin: 0 }}>
        {hasMultiple ? (
          <button
            type="button"
            className="hero-home-trigger"
            data-testid="hero-home-switcher"
            aria-haspopup="listbox"
            aria-expanded={open}
            disabled={busy}
            onClick={() => setOpen((value) => !value)}
          >
            <span>{displayTitle}</span>
            <span className="hero-home-caret" aria-hidden="true">▾</span>
          </button>
        ) : (
          displayTitle
        )}
      </h1>
      {displayAddress ? (
        <p className="lede" style={{ margin: '2px 0 0', fontSize: 14 }}>
          {displayAddress}
        </p>
      ) : null}
      {open && hasMultiple ? (
        <div className="hero-home-menu" role="listbox" aria-label="Switch property" data-testid="hero-home-menu">
          {demo ? (
            DEMO_PROPERTIES.map((prop) => {
              const selected = prop.id === demoPropertyId;
              return (
                <button
                  key={prop.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`hero-home-option${selected ? ' on' : ''}`}
                  onClick={() => {
                    onSelectDemoProperty?.(prop.id);
                    setOpen(false);
                  }}
                >
                  <span>
                    <strong>{prop.name}</strong>
                    <span className="hero-home-option-sub">{prop.address}</span>
                  </span>
                  {selected ? <span aria-hidden="true">✓</span> : null}
                </button>
              );
            })
          ) : (
            ownerHomes.map((home) => {
              const selected = home.id === meta?.homeId;
              return (
                <button
                  key={home.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`hero-home-option${selected ? ' on' : ''}`}
                  disabled={busy}
                  onClick={() => void chooseLiveHome(home)}
                >
                  <span>
                    <strong>{home.name}</strong>
                    {home.address && home.address !== home.name ? (
                      <span className="hero-home-option-sub">{home.address}</span>
                    ) : null}
                  </span>
                  {selected ? <span aria-hidden="true">✓</span> : null}
                </button>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
