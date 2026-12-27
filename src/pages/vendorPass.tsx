import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { InviteContactField } from '../components/InviteContactField';
import { ShareActions } from '../components/ShareActions';
import { PhotoImg } from '../components/PhotoImg';
import { PageHeader, useToast } from '../components/ui';
import { useHousehold } from '../lib/householdContext';
import { inviteContactProblem, type InviteChannel } from '../lib/inviteContact';
import { createLiveVendorPass, listLiveVendorPasses, openLiveVendorPass, revokeLiveVendorPass } from '../lib/inviteRemote';
import { homeIdFilter, watchHomeTables } from '../lib/homeRealtime';
import { readMeta } from '../lib/householdCache';
import { randomToken } from '../lib/magicInvite';
import { useStore } from '../lib/store';
import {
  findVendorPass,
  makeVendorPass,
  mergeListedVendorPasses,
  passUrl,
  passWindowProblem,
  publicPassView,
  readVendorPasses,
  revokeVendorPass,
  saveVendorPass,
  type VendorPass,
} from '../lib/vendorPass';

export function VendorPassPublicPage() {
  const { token = '' } = useParams();
  const local = findVendorPass(token);
  const [pass, setPass] = useState<VendorPass | null>(token.startsWith('demo-') ? local : null);
  const [loading, setLoading] = useState(Boolean(token) && !token.startsWith('demo-'));

  useEffect(() => {
    if (!token || token.startsWith('demo-')) {
      setPass(findVendorPass(token));
      setLoading(false);
      return;
    }
    let stop = false;
    setLoading(!findVendorPass(token));
    void openLiveVendorPass(token)
      .then((remote) => {
        if (!stop) setPass(remote);
      })
      .catch(() => {
        if (!stop) setPass(findVendorPass(token));
      })
      .finally(() => {
        if (!stop) setLoading(false);
      });
    return () => {
      stop = true;
    };
  }, [token]);

  if (loading) {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="vendor-pass-loading">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">Opening pass</h1>
          <p className="lede">Checking this guest pass with the home.</p>
        </div>
      </div>
    );
  }

  const view = publicPassView(pass);
  if (view.status !== 'active') {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="vendor-pass-expired">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">This pass has ended</h1>
          <p className="lede">The time window closed, or the home turned the pass off. Ask them for a new one if you still need to get in.</p>
          <Link className="btn btn-ghost" to="/">Back to Homebook</Link>
        </div>
      </div>
    );
  }
  const active = view.pass;
  return (
    <div className="onboard">
      <div className="onboard-card stack-lg" data-testid="vendor-pass-active">
        <header className="stack">
          <p className="kicker">Guest pass</p>
          <h1 className="page-title">{active.vendorName}</h1>
          <p className="lede">{active.homeName} · {active.purpose}</p>
        </header>
        <section className="card stack">
          <h2 style={{ margin: 0 }}>How to get in</h2>
          {active.entryNotes.map((note) => (
            <article key={note.id}>
              <strong>{note.title}</strong>
              <p className="muted" style={{ margin: '6px 0 0' }}>{note.body}</p>
            </article>
          ))}
        </section>
        {active.taskNote ? (
          <section className="card stack">
            <h2 style={{ margin: 0 }}>{active.taskNote.title}</h2>
            <p style={{ margin: 0 }}>{active.taskNote.body}</p>
            {active.taskNote.photo ? <PhotoImg src={active.taskNote.photo} alt="" /> : null}
          </section>
        ) : null}
        <Link className="btn btn-ghost" to="/">Back to Homebook</Link>
      </div>
    </div>
  );
}

export function VendorPassManager() {
  const { state } = useStore();
  const { name, demo } = useHousehold();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [passes, setPasses] = useState<VendorPass[]>(() => readVendorPasses());
  const [vendorName, setVendorName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [channel, setChannel] = useState<InviteChannel>('email');
  const [contact, setContact] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [entryId, setEntryId] = useState('');
  const [taskId, setTaskId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<{ pass: VendorPass; contact: string } | null>(null);
  const entryNotes = useMemo(() => state.items.filter((item) => item.category === 'apartment_access' || item.category === 'wifi'), [state.items]);

  useEffect(() => {
    if (demo) return;
    let stop = false;
    const refresh = () => {
      void listLiveVendorPasses()
        .then((listed) => {
          if (!stop) setPasses(mergeListedVendorPasses(listed));
        })
        .catch(() => undefined);
    };
    refresh();
    const homeId = readMeta()?.homeId ?? '';
    const handle = homeId
      ? watchHomeTables(`vendor-passes-${homeId}`, [{ table: 'vendor_passes', filter: homeIdFilter(homeId) }], refresh)
      : { unsubscribe: () => undefined };
    return () => {
      stop = true;
      handle.unsubscribe();
    };
  }, [demo]);

  return (
    <section className="card stack" data-testid="vendor-pass-manager">
      <div className="split">
        <div>
          <p className="kicker">Guest pass</p>
          <h2 style={{ margin: 0 }}>Vendor web pass</h2>
        </div>
        <button type="button" className="btn btn-small" onClick={() => setOpen((value) => !value)}>
          {open ? 'Close' : 'New pass'}
        </button>
      </div>
      <p className="muted" style={{ margin: 0 }}>A time window for a plumber or guest. They see only the notes you pick. No app needed.</p>
      {open ? (
        <form
          className="stack"
          noValidate
          onKeyDown={onFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();
            const problem = passWindowProblem(startsAt, endsAt);
            if (problem) {
              setError(problem);
              return;
            }
            if (!vendorName.trim()) {
              setError('Add their name.');
              return;
            }
            if (contact.trim()) {
              const contactProblem = inviteContactProblem(channel, contact);
              if (contactProblem) {
                setError(contactProblem);
                return;
              }
            }
            const entry = state.items.find((item) => item.id === entryId);
            const task = state.items.find((item) => item.id === taskId);
            const draft = {
              homeName: name || 'Home',
              vendorName,
              purpose,
              startsAt: new Date(startsAt).toISOString(),
              endsAt: new Date(endsAt).toISOString(),
              entryNotes: entry ? [{ id: entry.id, title: entry.title, body: entry.body }] : [],
              taskNote: task ? { id: task.id, title: task.title, body: task.body, photo: task.images[0]?.src } : null,
            };
            setBusy(true);
            setError('');
            const done = (pass: VendorPass) => {
              setPasses(readVendorPasses());
              setOpen(false);
              setShare({ pass, contact: contact.trim() });
              toast(`Pass ready: ${passUrl(pass.token)}`);
            };
            if (demo) {
              done(saveVendorPass(makeVendorPass({ token: randomToken(), ...draft })));
              setBusy(false);
              return;
            }
            void createLiveVendorPass(draft)
              .then((live) => done(live.pass))
              .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The pass could not be saved.'))
              .finally(() => setBusy(false));
          }}
        >
          <label className="field">
            <span className="field-label">Guest name</span>
            <input value={vendorName} onChange={(event) => setVendorName(event.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Why they are coming</span>
            <input value={purpose} onChange={(event) => setPurpose(event.target.value)} placeholder="Kitchen sink" />
          </label>
          <InviteContactField
            channel={channel}
            value={contact}
            optional
            onChannel={(next) => {
              setChannel(next);
              setContact('');
              setError('');
            }}
            onValue={setContact}
          />
          <label className="field">
            <span className="field-label">Starts</span>
            <input type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Ends</span>
            <input type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Entry note</span>
            <select value={entryId} onChange={(event) => setEntryId(event.target.value)}>
              <option value="">Choose a note</option>
              {entryNotes.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Task note</span>
            <select value={taskId} onChange={(event) => setTaskId(event.target.value)}>
              <option value="">Choose a note</option>
              {state.items.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          {error ? <p className="notice">{error}</p> : null}
          <FormActions label={busy ? 'Saving…' : 'Create pass'} disabled={busy} />
        </form>
      ) : null}
      {share ? (
        <div className="stack" data-testid="vendor-pass-share">
          {demo ? <p className="notice">Demo pass stays on this phone. Sign in to save a live pass that opens on another device.</p> : <p className="notice">Pass saved. Send the link by text or email.</p>}
          <p className="muted invite-url-text" data-testid="invite-url-text">{passUrl(share.pass.token)}</p>
          <ShareActions
            contact={share.contact}
            subject="Homebook guest pass"
            text={`${share.pass.vendorName}, here is a time-boxed Homebook pass for ${share.pass.homeName}.`}
            url={passUrl(share.pass.token)}
          />
        </div>
      ) : null}
      {passes.map((pass) => {
        const view = publicPassView(pass);
        return (
          <div key={pass.token} className="split">
            <div>
              <strong>{pass.vendorName}</strong>
              <div className="muted">{view.status === 'active' ? 'Open now' : 'Ended'}</div>
            </div>
            <div className="cluster">
              {pass.token ? <Link className="btn btn-small btn-ghost" to={`/pass/${pass.token}`}>Open</Link> : null}
              {!pass.revokedAt ? (
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => {
                    if (demo) {
                      revokeVendorPass(pass.token);
                      setPasses(readVendorPasses());
                      toast('Pass turned off');
                      return;
                    }
                    void revokeLiveVendorPass({ id: pass.id, token: pass.token })
                      .then(() => {
                        if (pass.token) revokeVendorPass(pass.token);
                        else if (pass.id) {
                          saveVendorPass({ ...pass, revokedAt: new Date().toISOString() });
                        }
                        setPasses(readVendorPasses());
                        toast('Pass turned off');
                      })
                      .catch((caught: unknown) => {
                        toast(caught instanceof Error ? caught.message : 'The pass could not be turned off.');
                      });
                  }}
                >
                  Revoke
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
      {demo ? (
        <div className="cluster">
          <Link className="btn btn-ghost" to="/pass/demo-plumber-active">Sample pass</Link>
          <Link className="btn btn-ghost" to="/pass/demo-plumber-expired">Ended pass</Link>
        </div>
      ) : null}
    </section>
  );
}

export function VendorPassOwnerPage() {
  return (
    <div className="stack-lg">
      <PageHeader kicker="My home" title="Guest passes" lede="Time-boxed links for a plumber, guest, or vendor." back={{ to: '/house', label: 'My home' }} />
      <VendorPassManager />
    </div>
  );
}
