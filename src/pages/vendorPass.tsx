import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { PageHeader, useToast } from '../components/ui';
import { useHousehold } from '../lib/householdContext';
import { randomToken } from '../lib/magicInvite';
import { useStore } from '../lib/store';
import {
  findVendorPass,
  makeVendorPass,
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
  const view = publicPassView(findVendorPass(token));
  if (view.status !== 'active') {
    return (
      <div className="onboard">
        <div className="onboard-card card stack" data-testid="vendor-pass-expired">
          <p className="kicker">Homebook</p>
          <h1 className="page-title">This pass has ended</h1>
          <p className="lede">The time window closed, or the home turned the pass off. Ask them for a new one if you still need to get in.</p>
        </div>
      </div>
    );
  }
  const pass = view.pass;
  return (
    <div className="onboard">
      <div className="onboard-card stack-lg" data-testid="vendor-pass-active">
        <header className="stack">
          <p className="kicker">Guest pass</p>
          <h1 className="page-title">{pass.vendorName}</h1>
          <p className="lede">{pass.homeName} · {pass.purpose}</p>
        </header>
        <section className="card stack">
          <h2 style={{ margin: 0 }}>How to get in</h2>
          {pass.entryNotes.map((note) => (
            <article key={note.id}>
              <strong>{note.title}</strong>
              <p className="muted" style={{ margin: '6px 0 0' }}>{note.body}</p>
            </article>
          ))}
        </section>
        {pass.taskNote ? (
          <section className="card stack">
            <h2 style={{ margin: 0 }}>{pass.taskNote.title}</h2>
            <p style={{ margin: 0 }}>{pass.taskNote.body}</p>
            {pass.taskNote.photo ? <img src={pass.taskNote.photo} alt="" /> : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}

export function VendorPassManager() {
  const { state } = useStore();
  const { name } = useHousehold();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [passes, setPasses] = useState<VendorPass[]>(() => readVendorPasses());
  const [vendorName, setVendorName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [entryId, setEntryId] = useState('');
  const [taskId, setTaskId] = useState('');
  const [error, setError] = useState('');
  const entryNotes = useMemo(() => state.items.filter((item) => item.category === 'apartment_access' || item.category === 'wifi'), [state.items]);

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
            const entry = state.items.find((item) => item.id === entryId);
            const task = state.items.find((item) => item.id === taskId);
            const pass = saveVendorPass(makeVendorPass({
              token: randomToken(),
              homeName: name || 'Home',
              vendorName,
              purpose,
              startsAt: new Date(startsAt).toISOString(),
              endsAt: new Date(endsAt).toISOString(),
              entryNotes: entry ? [{ id: entry.id, title: entry.title, body: entry.body }] : [],
              taskNote: task ? { id: task.id, title: task.title, body: task.body, photo: task.images[0]?.src } : null,
            }));
            setPasses(readVendorPasses());
            setOpen(false);
            setError('');
            toast(`Pass ready: ${passUrl(pass.token)}`);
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
          <FormActions label="Create pass" />
        </form>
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
              <Link className="btn btn-small btn-ghost" to={`/pass/${pass.token}`}>Open</Link>
              {!pass.revokedAt ? (
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => {
                    revokeVendorPass(pass.token);
                    setPasses(readVendorPasses());
                    toast('Pass turned off');
                  }}
                >
                  Revoke
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
      <div className="cluster">
        <Link className="btn btn-ghost" to="/pass/demo-plumber-active">Sample pass</Link>
        <Link className="btn btn-ghost" to="/pass/demo-plumber-expired">Ended pass</Link>
      </div>
    </section>
  );
}

export function VendorPassOwnerPage() {
  return (
    <div className="stack-lg">
      <PageHeader kicker="House" title="Guest passes" lede="Time-boxed links for a plumber, guest, or vendor." back={{ to: '/house', label: 'House' }} />
      <VendorPassManager />
    </div>
  );
}
