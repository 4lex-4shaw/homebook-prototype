import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHeader, useToast } from '../components/ui';
import { PayHandoff } from '../components/PayHandoff';
import { HomePhotoAdd } from '../components/HomePhotoAdd';
import { useHousehold } from '../lib/householdContext';
import { useStore } from '../lib/store';
import { invoiceTotal, DEFAULT_NOTIFY_PREFS, type HouseholdMember, type NotifyMode } from '../lib/v3State';
import { money } from '../lib/time';
import { isListedProvider, tradeFromKind, tradeLabel } from '../lib/providers';
import { CATEGORIES, kindLabel } from '../lib/types';
import { tradeSeesCategory } from '../lib/v3State';
import { openAppFeedback } from '../lib/feedbackOpen';
import { MY_HOME_PATH, OPEN_MY_HOME_LABEL } from '../lib/myHome';
import { instructionsFor } from '../lib/homeNotes';
import { messagePath } from '../lib/inbox';
import { telHref } from '../lib/providers';

export function ScanInvitePage() {
  const [code, setCode] = useState('');
  const navigate = useNavigate();
  return (
    <div className="onboard">
      <div className="onboard-card stack-lg">
        <div className="hb-card-forest" style={{ minHeight: 280, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
          <div>
            <p className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Scanning Invite QR</p>
            <div style={{ width: 166, height: 166, border: '3px solid #22C55E', borderRadius: 20, margin: '16px auto' }} />
            <p>Align the Homebook QR code inside the frame</p>
          </div>
        </div>
        <label className="field">
          <span className="field-label">Or type invite code or link</span>
          <input value={code} onChange={(event) => setCode(event.target.value)} placeholder="HB-4B92-MA or invite link" />
        </label>
        <button
          className="btn"
          type="button"
          onClick={() => {
            const token = code.trim().split('/').pop() || '';
            navigate(token ? `/invite/${token}` : '/invite');
          }}
        >
          Open invite
        </button>
        <Link className="btn btn-ghost" to="/">Close</Link>
      </div>
    </div>
  );
}

export function InviteHubPage() {
  const { state } = useStore();
  const { name, demo } = useHousehold();
  const [params, setParams] = useSearchParams();
  const role = params.get('role') === 'coowner' ? 'coowner' : params.get('role') === 'pass' ? 'pass' : 'provider';
  const listed = state.providers.filter(isListedProvider);
  const [spId, setSpId] = useState(listed[0]?.id ?? '');
  const provider = listed.find((row) => row.id === spId) ?? listed[0];
  const packet = provider ? instructionsFor(state.items, provider) : [];
  return (
    <div className="stack-lg">
      <PageHeader kicker="Invite" title={`Invite to ${demo ? 'Chelsea Apt 4B' : name || 'your home'}`} lede="Choose who is joining your household" back={{ to: '/people', label: 'People' }} />
      <div className="hb-seg" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
        <button type="button" className={`hb-seg-item${role === 'provider' ? ' on' : ''}`} onClick={() => setParams({ role: 'provider' })}>Provider</button>
        <button type="button" className={`hb-seg-item${role === 'coowner' ? ' on' : ''}`} onClick={() => setParams({ role: 'coowner' })}>Co-owner</button>
        <button type="button" className={`hb-seg-item${role === 'pass' ? ' on' : ''}`} onClick={() => setParams({ role: 'pass' })}>1-Time Pass</button>
      </div>
      {role === 'provider' ? (
        <>
          <label className="field">
            <span className="field-label">Service Provider</span>
            <select value={provider?.id ?? ''} onChange={(event) => setSpId(event.target.value)}>
              {listed.map((row) => <option key={row.id} value={row.id}>{tradeLabel(row.trade ?? tradeFromKind(row.kind))} · {row.name}</option>)}
            </select>
          </label>
          <div className="hb-card-sage stack">
            <strong>Auto-Gated Homebook Preview</strong>
            <p style={{ margin: 0 }}>{provider ? `${provider.name} sees ${packet.length} notes for this trade.` : 'Add a provider first.'}</p>
            <p className="muted" style={{ margin: 0 }}>Door codes unlock only 30m before scheduled visits.</p>
          </div>
          <Link className="btn" to="/invite-qr">Show QR Code (In-Person)</Link>
          <Link className="btn btn-ghost" to="/people?invite=1">Send via SMS / WhatsApp / Email</Link>
        </>
      ) : null}
      {role === 'coowner' ? (
        <>
          <div className="card stack">
            <strong>Co-owner Permissions</strong>
            <div className="split"><span>Edit Homebook & 1-time notes</span><span className="hb-toggle" /></div>
            <div className="split"><span>Add / remove service providers</span><span className="hb-toggle" /></div>
            <div className="split"><span>Schedule & pay invoices</span><span className="hb-toggle" /></div>
            <div className="split muted"><span>Delete / transfer home (Owner only)</span><span className="hb-toggle off" /></div>
          </div>
          <Link className="btn" to="/people?tab=coowners">Generate Co-owner QR & Link</Link>
        </>
      ) : null}
      {role === 'pass' ? (
        <div className="card stack">
          <p className="muted">A 1-time vendor pass opens a timed packet without adding a permanent provider.</p>
          <Link className="btn" to={MY_HOME_PATH}>Open Homebook access</Link>
        </div>
      ) : null}
    </div>
  );
}

export function InviteQrPage() {
  const { demo, name } = useHousehold();
  return (
    <div className="stack-lg">
      <PageHeader kicker="Invite" title="Scan to Join Homebook" lede={`${demo ? 'Chelsea Apt 4B' : name || 'Home'} · share this code in person`} back={{ to: '/invite-hub', label: 'Invite' }} />
      <div className="card stack" style={{ textAlign: 'center' }}>
        <div className="hb-card-forest" style={{ padding: 24 }}>QR</div>
        <strong>Invite for this home</strong>
        <p className="muted">Scan with the phone camera or Homebook to connect an existing or new account.</p>
        <span className="hb-pill">CODE: HB-HOME</span>
      </div>
      <div className="cluster">
        <Link className="btn btn-ghost" to="/people?invite=1">SMS</Link>
        <Link className="btn btn-ghost" to="/people?invite=1">Share</Link>
        <Link className="btn btn-ghost" to="/people?invite=1">Copy</Link>
      </div>
    </div>
  );
}

export function ProfilePage() {
  const { state, replaceState } = useStore();
  const { demo, name, phone } = useHousehold();
  const profile = state.ownerProfile;
  const members = state.householdMembers ?? [];
  return (
    <div className="stack-lg">
      <PageHeader kicker="Profile" title="My Profile" lede={`${demo ? 'Homeowner · Chelsea Apt 4B' : 'Homeowner'}`} back={{ to: '/settings', label: 'Settings' }} />
      <div className="card person">
        <div className="avatar lg" style={{ background: '#165B33' }}>{(profile?.name || 'A').slice(0, 1)}</div>
        <div>
          <strong>{profile?.name || 'Homeowner'}</strong>
          <div className="muted">{profile?.phone || phone || 'Add a phone'} · {profile?.email || 'Account email'}</div>
          <span className="hb-pill">Primary Owner</span>
        </div>
      </div>
      <Link to="/home-profile" className="card card-link split">
        <div>
          <strong>{profile?.nickname || name || 'Home'}</strong>
          <div className="muted">{profile?.homePhoto ? 'Home photo set' : 'Add a home photo'}</div>
        </div>
        <span style={{ color: '#165B33', fontWeight: 700 }}>Edit ›</span>
      </Link>
      <Link to="/household" className="hb-card-sage card-link split">
        <div>
          <strong>Household Members ({members.length})</strong>
          <div>{members.map((row) => row.kind === 'child' && row.age ? `${row.name.split(' ')[0]} (${row.age})` : row.name.split(' ')[0]).join(' · ') || 'Add kids and pets'}</div>
        </div>
        <span style={{ color: '#165B33', fontWeight: 800 }}>Open ›</span>
      </Link>
      <Link to="/wallet" className="card card-link split">
        <div>
          <strong>Payment Methods</strong>
          <div className="muted">Venmo {profile?.venmo ? `@${profile.venmo}` : 'not set'} · Zelle {profile?.zelle || 'not set'}</div>
        </div>
        <span style={{ color: '#165B33', fontWeight: 700 }}>Wallet ›</span>
      </Link>
      <button type="button" className="btn btn-ghost" onClick={() => replaceState({ ...state, ownerProfile: { ...(profile ?? { name: '', phone: '', email: '', venmo: '', zelle: '', nickname: '', entryNote: '' }), updatedAt: new Date().toISOString() } })}>
        Save profile
      </button>
    </div>
  );
}

export function HouseholdPage() {
  const { state, replaceState } = useStore();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<HouseholdMember['kind']>('child');
  const members = state.householdMembers ?? [];
  const kids = members.filter((row) => row.kind !== 'pet');
  const pets = members.filter((row) => row.kind === 'pet');
  return (
    <div className="stack-lg">
      <PageHeader kicker="Profile" title="Household Members" lede="Kids, family, and pets with photos" back={{ to: '/profile', label: 'Profile' }} />
      <p className="kicker">Children & family</p>
      <div className="card stack">
        {kids.map((row) => (
          <div key={row.id} className="split">
            <div>
              <strong>{row.name}{row.age ? ` · Age ${row.age}` : ''}</strong>
              <div className="muted">{row.detail}</div>
            </div>
            <Link className="hb-pill" to={`/photo?member=${row.id}`}>Edit</Link>
          </div>
        ))}
      </div>
      <p className="kicker">Pets</p>
      {pets.map((row) => (
        <div key={row.id} className="hb-card-sage split">
          <div>
            <strong>{row.name}</strong>
            <div>{row.detail}</div>
          </div>
          <Link className="hb-pill" to={MY_HOME_PATH}>Notes ›</Link>
        </div>
      ))}
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          const row: HouseholdMember = { id: `mem-${Date.now()}`, kind, name: name.trim(), detail: '', updatedAt: new Date().toISOString() };
          replaceState({ ...state, householdMembers: [...members, row] });
          setName('');
        }}
      >
        <label className="field">
          <span className="field-label">Name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Type</span>
          <select value={kind} onChange={(event) => setKind(event.target.value as HouseholdMember['kind'])}>
            <option value="child">Child</option>
            <option value="family">Family member</option>
            <option value="pet">Pet</option>
          </select>
        </label>
        <button className="btn btn-soft" type="submit">+ Add Child, Family Member, or Pet</button>
      </form>
    </div>
  );
}

export function HomeProfilePage() {
  const { state, replaceState, saveRooms } = useStore();
  const { name, address, phone, setProfile } = useHousehold();
  const profile = state.ownerProfile;
  const [nickname, setNickname] = useState(profile?.nickname || name);
  const [entry, setEntry] = useState(profile?.entryNote || '');
  const toast = useToast();
  return (
    <div className="stack-lg">
      <PageHeader kicker="Home" title="Home Profile" lede={`${nickname || 'Primary Home'}`} back={{ to: '/profile', label: 'Profile' }} />
      <div className="hb-card-forest">
        <div className="split">
          <span className="hb-pill" style={{ background: 'rgba(255,255,255,0.2)', color: '#fff' }}>Property Photo</span>
        </div>
        <strong>{address || 'Add the home address'}</strong>
        <div className="muted">Shown to invited providers</div>
      </div>
      <HomePhotoAdd
        rooms={state.rooms ?? []}
        homeState={state}
        onSaved={(saved) => saveRooms(saved.rooms)}
      />
      <label className="field">
        <span className="field-label">Home Nickname</span>
        <input value={nickname} onChange={(event) => setNickname(event.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Building / Parking Note</span>
        <input value={entry} onChange={(event) => setEntry(event.target.value)} />
      </label>
      <Link className="card card-link split" to="/people?tab=coowners">
        <div>
          <strong>Co-owners</strong>
          <div className="muted">Manage who shares this home</div>
        </div>
        <span className="hb-pill">Manage ›</span>
      </Link>
      <button
        className="btn"
        type="button"
        onClick={() => {
          replaceState({
            ...state,
            ownerProfile: {
              ...(profile ?? { name: '', phone: '', email: '', venmo: '', zelle: '', nickname: '', entryNote: '' }),
              nickname,
              entryNote: entry,
              updatedAt: new Date().toISOString(),
            },
          });
          setProfile(nickname, address, phone);
          toast('Home profile saved');
        }}
      >
        Save
      </button>
    </div>
  );
}

export function PhotoPickerPage() {
  const [params] = useSearchParams();
  const memberId = params.get('member') ?? '';
  const { state, replaceState } = useStore();
  const member = (state.householdMembers ?? []).find((row) => row.id === memberId);
  return (
    <div className="stack-lg">
      <PageHeader kicker="Photo" title="Update Photo" lede={member ? `${member.name}` : 'Home, person, or pet'} back={{ to: '/household', label: 'Household' }} />
      <div className="hb-card-sage" style={{ minHeight: 180, display: 'grid', placeItems: 'center' }}>
        <div className="avatar lg" style={{ width: 110, height: 110, background: '#fff', color: '#165B33', border: '3px solid #165B33' }}>📷</div>
      </div>
      <div className="card">
        <strong>Photos supported for:</strong>
        <div className="cluster" style={{ marginTop: 8 }}>
          <span className="hb-pill">Homes</span>
          <span className="hb-pill">Owners</span>
          <span className="hb-pill">Providers</span>
          <span className="hb-pill">Kids</span>
          <span className="hb-pill">Pets</span>
        </div>
      </div>
      <HomePhotoAdd rooms={state.rooms ?? []} homeState={state} onSaved={() => undefined} addLabel="Camera" />
      <button
        className="btn"
        type="button"
        onClick={() => {
          if (!member) return;
          replaceState({
            ...state,
            householdMembers: (state.householdMembers ?? []).map((row) => row.id === member.id ? { ...row, photo: 'saved', updatedAt: new Date().toISOString() } : row),
          });
        }}
      >
        Save Photo
      </button>
    </div>
  );
}

export function VisibilityPage() {
  const trades = ['cleaner', 'dog_walker', 'piano_teacher'] as const;
  return (
    <div className="stack-lg">
      <PageHeader kicker="Homebook" title="Provider Visibility Matrix" lede="Permanent rules carry over to future providers" back={{ to: MY_HOME_PATH, label: 'Homebook' }} />
      <div className="hb-card-sage">Notes tagged by trade automatically transfer to any new provider you invite in that trade.</div>
      <div className="card stack">
        <div className="split faint"><span>Category</span><span>Cleaner</span><span>Walker</span><span>Tutor</span></div>
        {CATEGORIES.map((category) => (
          <div key={category.id} className="split">
            <strong>{category.label}</strong>
            {trades.map((trade) => (
              <span key={trade} style={{ color: tradeSeesCategory(trade, category.id) ? '#165B33' : '#B5B2A8', fontWeight: 700 }}>
                {tradeSeesCategory(trade, category.id) ? 'Yes' : '—'}
              </span>
            ))}
          </div>
        ))}
      </div>
      <Link className="btn btn-soft" to="/packet/dog_walker">Preview Exact Packet as Dog Walker</Link>
    </div>
  );
}

export function WalletPage() {
  const { state } = useStore();
  const { demo } = useHousehold();
  const invoices = (state.invoices ?? []).filter((row) => row.status === 'sent' || row.status === 'draft');
  const spend = (state.invoices ?? []).filter((row) => row.status === 'paid' || row.status === 'confirmed' || row.status === 'sent').reduce((sum, row) => sum + invoiceTotal(row), 0);
  const profile = state.ownerProfile;
  return (
    <div className="stack-lg">
      <div className="home-topbar">
        <div className="person">
          <span className="home-mark" aria-hidden>⌂</span>
          <div>
            <strong>{demo ? 'Chelsea Apt 4B' : 'Home'}</strong>
            <div className="faint">Owner</div>
          </div>
        </div>
      </div>
      <PageHeader kicker="Wallet" title="Wallet" lede="Venmo and Zelle handles, plus invoices to pay." />
      <div className="hb-card-forest">
        <div className="split"><span>TRACKED SPEND</span><span className="hb-pill" style={{ background: '#fff', color: '#0E3B23' }}>0% Fee</span></div>
        <div style={{ fontSize: 28, fontWeight: 800 }}>{money(spend)}</div>
        <div className="muted">My Methods: Venmo {profile?.venmo ? `@${profile.venmo}` : '—'} · Zelle {profile?.zelle || '—'}</div>
      </div>
      <p className="kicker">Invoices to pay ({invoices.length})</p>
      {invoices.map((invoice) => {
        const provider = state.providers.find((row) => row.id === invoice.spId);
        return (
          <Link key={invoice.id} to={`/invoice/${invoice.id}`} className="card card-link split">
            <div>
              <strong>{provider?.name ?? 'Provider'} · {invoice.lines.filter((line) => line.kind === 'session').length} visits</strong>
              <div className="muted">{invoice.status === 'draft' ? 'Held in draft' : 'Ready to pay'}</div>
            </div>
            <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Pay {money(invoiceTotal(invoice))}</span>
          </Link>
        );
      })}
      <Link to="/profile" className="card card-link split">
        <div>
          <strong>Saved Payment Handles</strong>
          <div className="muted">Venmo & Zelle preferences</div>
        </div>
        <span style={{ color: '#165B33', fontWeight: 700 }}>Edit ›</span>
      </Link>
    </div>
  );
}

export function ClockOutInvoicePage() {
  const { state, replaceState } = useStore();
  const invoice = (state.invoices ?? []).find((row) => row.spId === state.activeSpId) ?? (state.invoices ?? [])[0];
  return (
    <div className="stack-lg">
      <div className="hb-card-forest" style={{ textAlign: 'center' }}>
        <span className="hb-pill" style={{ background: '#22C55E', color: '#0E3B23' }}>Clocked Out</span>
        <strong>Visit complete</strong>
      </div>
      <Link className="btn" to="/invoice-draft">+ Add to Draft Invoice (Hold)</Link>
      <Link className="btn btn-ghost" to={invoice ? `/invoice/${invoice.id}` : '/sp/payments'}>Send Single-Visit Invoice Now</Link>
      <button className="btn btn-soft" type="button" onClick={() => replaceState({ ...state })}>Keep session on this phone</button>
    </div>
  );
}

export function DraftInvoicePage() {
  const { state } = useStore();
  const invoice = (state.invoices ?? [])[0];
  if (!invoice) return <PageHeader title="No draft invoice" />;
  return (
    <div className="stack-lg">
      <PageHeader kicker="Invoice" title={`Draft Invoice #${invoice.id}`} lede="Held in Draft (Not sent)" />
      <div className="card stack">
        {invoice.lines.filter((line) => line.kind === 'session').map((line) => (
          <div key={line.id} className="split"><span>{line.label}</span><strong>{money(line.amount)}</strong></div>
        ))}
      </div>
      <Link className="hb-card-sage card-link split" to="/receipt-scan"><strong>Reimbursable Receipts</strong><span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Scan</span></Link>
      <div className="split"><strong>Draft Subtotal</strong><strong>{money(invoiceTotal(invoice))}</strong></div>
      <Link className="btn" to="/invoice-push">Push Invoice</Link>
    </div>
  );
}

export function ReceiptScanPage() {
  return (
    <div className="stack-lg">
      <div className="hb-card-forest">
        <div className="split"><span>Cancel</span><span className="hb-pill">Receipt OCR Active</span></div>
        <div className="card" style={{ marginTop: 12 }}>
          <strong>TRADER JOE'S #542</strong>
          <div className="split"><span>DISHWASHER PODS</span><strong>$8.99</strong></div>
          <div className="split"><span>MICROFIBER CLOTHS</span><strong>$5.49</strong></div>
          <div className="split"><span>TOTAL DETECTED</span><strong>$15.76</strong></div>
        </div>
      </div>
      <Link className="btn" to="/invoice-draft">Ingest $15.76 into Draft Invoice</Link>
    </div>
  );
}

export function PayoutGatePage() {
  const { state, replaceState } = useStore();
  const provider = state.providers.find((row) => row.id === state.activeSpId);
  const [venmo, setVenmo] = useState(provider?.venmo ?? '');
  const [zelle, setZelle] = useState(provider?.zelle ?? '');
  return (
    <div className="stack-lg">
      <PageHeader title="Add How You Get Paid" lede="Required before pushing an invoice" />
      <div className="card" style={{ background: '#FFFBEB', borderColor: '#F59E0B' }}>Add at least one payout handle so the homeowner can pay in 1 tap.</div>
      <label className="field"><span className="field-label">Venmo Handle</span><input value={venmo} onChange={(e) => setVenmo(e.target.value)} /></label>
      <label className="field"><span className="field-label">Zelle Email or Phone (Optional)</span><input value={zelle} onChange={(e) => setZelle(e.target.value)} /></label>
      <button className="btn" type="button" onClick={() => {
        if (!provider) return;
        replaceState({ ...state, providers: state.providers.map((row) => row.id === provider.id ? { ...row, venmo, zelle } : row) });
      }}>Save Payout Info & Review Invoice</button>
    </div>
  );
}

export function PushInvoicePage() {
  const { state, replaceState } = useStore();
  const invoice = (state.invoices ?? [])[0];
  if (!invoice) return <PageHeader title="No invoice" />;
  return (
    <div className="stack-lg">
      <PageHeader title="Ready to Push Invoice" lede={`Invoice #${invoice.id}`} />
      <div className="card stack">
        <div className="split"><span>Total Due</span><strong>{money(invoiceTotal(invoice))}</strong></div>
      </div>
      <button className="btn" type="button" onClick={() => replaceState({ ...state, invoices: (state.invoices ?? []).map((row) => row.id === invoice.id ? { ...row, status: 'sent', updatedAt: new Date().toISOString() } : row) })}>
        Push Invoice to Homeowner
      </button>
    </div>
  );
}

export function CancelFeePage() {
  return (
    <div className="stack-lg">
      <PageHeader title="Visit Cancelled" lede="Choose whether to waive the fee or bill a cancellation charge" />
      <div className="hb-card-sage stack">
        <strong>Bill a Cancellation Fee?</strong>
        <div className="cluster">
          <span className="hb-pill hb-pill-muted">$25</span>
          <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>$45 (1 hr)</span>
        </div>
        <Link className="btn" to="/invoice-push">Bill $45 Cancellation Fee Invoice</Link>
      </div>
      <Link className="btn btn-ghost" to="/sp">Waive Fee (Cancel Free)</Link>
    </div>
  );
}

export function InvoicePage() {
  const { id = '' } = useParams();
  const { state, replaceState } = useStore();
  const invoice = (state.invoices ?? []).find((row) => row.id === id);
  const provider = state.providers.find((row) => row.id === invoice?.spId);
  const [pay, setPay] = useState(false);
  if (!invoice || !provider) return <PageHeader title="Invoice not found" />;
  const total = invoiceTotal(invoice);
  if (invoice.status === 'paid' || invoice.status === 'confirmed') {
    return (
      <div className="stack-lg">
        <div className="hb-card-forest" style={{ textAlign: 'center' }}>
          <div className="splash-mark">✓</div>
          <strong>Invoice Paid & Confirmed</strong>
          <div style={{ fontSize: 28, fontWeight: 800 }}>{money(total)}</div>
        </div>
        <div className="card stack">
          <div className="split"><span className="muted">Invoice</span><strong>{invoice.id}</strong></div>
          <div className="split"><span className="muted">Covered</span><span>{invoice.lines.length} lines</span></div>
        </div>
        <Link className="btn btn-soft" to="/wallet">Back to Wallet</Link>
      </div>
    );
  }
  return (
    <div className="stack-lg">
      <PageHeader kicker="Invoice" title={`Invoice from ${provider.name}`} lede={`${invoice.id} · ${invoice.lines.length} lines`} back={{ to: '/wallet', label: 'Wallet' }} />
      <div className="card stack">
        {invoice.lines.map((line) => (
          <div key={line.id} className="split"><span>{line.label}</span><strong>{money(line.amount)}</strong></div>
        ))}
        <div className="split"><strong>Total Due</strong><strong style={{ color: '#165B33' }}>{money(total)}</strong></div>
      </div>
      <button className="btn" type="button" onClick={() => setPay(true)}>Pay {money(total)} via Venmo</button>
      {pay ? (
        <PayHandoff
          handles={{ venmo: provider.venmo, zelle: provider.zelle, appleCash: provider.appleCash ?? '' }}
          amount={total}
          memo={`Homebook ${invoice.id}`}
          spId={provider.id}
        />
      ) : null}
      <button
        className="btn btn-soft"
        type="button"
        onClick={() => replaceState({
          ...state,
          invoices: (state.invoices ?? []).map((row) => row.id === invoice.id ? { ...row, status: 'paid', paidBy: 'Owner', paidMethod: 'venmo', updatedAt: new Date().toISOString() } : row),
        })}
      >
        I Sent Payment
      </button>
    </div>
  );
}

export function NotifySettingsPage() {
  const { state, replaceState } = useStore();
  const prefs = state.notifyPrefs ?? DEFAULT_NOTIFY_PREFS;
  const rows: Array<[string, string]> = [
    ['invoice', 'Invoice Ready to Pay'],
    ['cancel', 'Cancel / Reschedule Request'],
    ['clock', 'Provider Clock-In / Out'],
    ['receipt', '1-Time Note Read Receipt'],
    ['suggestion', 'SP Homebook Suggestions'],
    ['door', 'Door Code Accessed'],
  ];
  const cycle = (mode: NotifyMode): NotifyMode => (mode === 'immediate' ? 'digest' : mode === 'digest' ? 'off' : 'immediate');
  return (
    <div className="stack-lg">
      <PageHeader kicker="Settings" title="Notification Settings" lede="Choose Immediate vs. Daily Summary" back={{ to: '/settings', label: 'Settings' }} />
      <div className="hb-card-sage split">
        <div>
          <strong>Daily Summary Delivery</strong>
          <div>Bundles non-urgent alerts into 1 recap</div>
        </div>
        <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>{prefs.digestHour}:00</span>
      </div>
      <div className="card stack">
        {rows.map(([id, label]) => (
          <div key={id} className="split">
            <span>{label}</span>
            <button
              type="button"
              className="hb-pill"
              onClick={() => replaceState({
                ...state,
                notifyPrefs: {
                  ...prefs,
                  events: { ...prefs.events, [id]: cycle(prefs.events[id] ?? 'digest') },
                  updatedAt: new Date().toISOString(),
                },
              })}
            >
              {prefs.events[id] === 'immediate' ? 'Immediate' : prefs.events[id] === 'off' ? 'Off' : 'Daily 6pm'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ReferralsPage() {
  const { state } = useStore();
  const referrals = state.referrals;
  const toast = useToast();
  return (
    <div className="stack-lg">
      <PageHeader kicker="Settings" title="Refer & Earn" lede="Share Homebook with friends or clients" back={{ to: '/settings', label: 'Settings' }} />
      <div className="hb-card-forest" style={{ textAlign: 'center' }}>
        <strong>Give 1 Month Free, Get $25 Reward</strong>
        <div className="splash-mark" style={{ marginTop: 12 }}>H</div>
        <div className="hb-pill" style={{ background: '#fff', color: '#0E3B23', marginTop: 8 }}>{referrals?.code ?? 'HOMEBOOK'}</div>
      </div>
      <div className="cluster">
        <button className="btn" type="button" onClick={() => { void navigator.clipboard?.writeText(referrals?.code ?? 'HOMEBOOK'); toast('Referral link copied'); }}>Share Link</button>
        <button className="btn btn-soft" type="button" onClick={() => { void navigator.clipboard?.writeText(referrals?.code ?? 'HOMEBOOK'); toast('Code copied'); }}>Copy Code</button>
      </div>
      <div className="card stack">
        <strong>Your Referrals</strong>
        {(referrals?.joined ?? []).map((row) => (
          <div key={row.name} className="split"><span>{row.name}</span><span className={`hb-pill${row.status === 'pending' ? ' hb-pill-warn' : ''}`}>{row.status === 'joined' ? 'Joined' : 'Pending 1st job'}</span></div>
        ))}
      </div>
    </div>
  );
}

export function ProviderProfileSelfPage() {
  const { state } = useStore();
  const provider = state.providers.find((row) => row.id === state.activeSpId);
  if (!provider) return <PageHeader title="Provider Profile" />;
  return (
    <div className="stack-lg">
      <PageHeader kicker="Provider" title="Provider Profile" lede="Visible to homes that invite you" />
      <div className="card person">
        <div className="avatar lg" style={{ background: '#165B33' }}>{provider.name.slice(0, 1)}</div>
        <div>
          <strong>{provider.name}</strong>
          <div style={{ color: '#165B33', fontWeight: 600 }}>{kindLabel(provider.kind)} · {money(provider.rate)}/hr</div>
        </div>
      </div>
      <div className="card stack">
        <div className="split"><span>Phone</span><strong>{provider.phone || 'Add phone'}</strong></div>
        <div className="split"><span>Venmo Handle</span><strong>{provider.venmo || 'Add Venmo'}</strong></div>
        <div className="split"><span>Zelle Email / Phone</span><strong>{provider.zelle || 'Optional'}</strong></div>
      </div>
      <div className="hb-card-sage split">
        <div>
          <strong>Live Calendar Rescheduling</strong>
          <div>{provider.bookable ? 'On: Clients see my open slots' : 'Off: Reschedule in chat'}</div>
        </div>
        <span className={`hb-toggle${provider.bookable ? '' : ' off'}`} />
      </div>
    </div>
  );
}

export function RemoveProviderPage() {
  const { spId = '' } = useParams();
  const { state, removeProvider } = useStore();
  const navigate = useNavigate();
  const provider = state.providers.find((row) => row.id === spId);
  if (!provider) return <PageHeader title="Provider not found" />;
  return (
    <div className="stack-lg">
      <PageHeader kicker="People" title={`Remove ${provider.name}?`} lede="Security & continuity summary" back={{ to: `/providers/${provider.id}/edit`, label: 'Edit' }} />
      <div className="card stack" style={{ borderColor: '#FCA5A5', background: '#FEF2F2' }}>
        <strong style={{ color: '#991B1B' }}>Immediate Access Revocation</strong>
        <p style={{ margin: 0 }}>Door codes, Wi-Fi, and Homebook notes vanish from this provider’s phone immediately.</p>
      </div>
      <div className="hb-card-sage stack">
        <strong>What Stays Safe in Your Homebook</strong>
        <p style={{ margin: 0 }}>Trade notes stay ready for the next hire. Past invoices and chat stay archived.</p>
      </div>
      <button className="btn btn-danger" type="button" onClick={() => { removeProvider(provider.id); navigate('/people'); }}>
        Revoke Access & Remove
      </button>
      <Link className="btn btn-ghost" to={`/providers/${provider.id}`}>Keep Active</Link>
    </div>
  );
}

export function SettingsHubExtras() {
  return (
    <>
      <Link to="/referrals" className="hb-card-sage card-link split">
        <div><strong>Refer & Earn</strong><div>Share QR code</div></div>
        <span style={{ color: '#165B33', fontWeight: 800 }}>Open ›</span>
      </Link>
      <div className="card stack">
        <Link to="/profile" className="split" style={{ textDecoration: 'none', color: 'inherit' }}><span>Profile & Household Members</span><span>›</span></Link>
        <Link to="/notify-settings" className="split" style={{ textDecoration: 'none', color: 'inherit' }}><span>Notifications (Digest & Immediate)</span><span>›</span></Link>
        <Link to="/house/print" className="split" style={{ textDecoration: 'none', color: 'inherit' }}><span>Print / Export Homebook PDF</span><span>›</span></Link>
      </div>
      <button type="button" className="card split" onClick={() => openAppFeedback()}>
        <div><strong>Send Feedback to Homebook</strong><div className="muted">Bug, voice idea, or screen context</div></div>
        <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Open</span>
      </button>
      <Link className="btn" to={MY_HOME_PATH} data-testid="open-my-home">{OPEN_MY_HOME_LABEL}</Link>
    </>
  );
}

export function useInvoiceDraftHint() {
  const { state } = useStore();
  return useMemo(() => (state.invoices ?? []).filter((row) => row.status === 'draft'), [state.invoices]);
}

export function ProviderHubActions({ spId }: { spId: string }) {
  const { state } = useStore();
  const provider = state.providers.find((row) => row.id === spId);
  if (!provider) return null;
  return (
    <div className="stack">
      <div className="hb-card-forest split">
        <div>
          <div style={{ fontSize: 20, fontWeight: 800 }}>{money(provider.rate)} / hr</div>
          <div className="muted">Venmo {provider.venmo || '—'} · {provider.bookable ? 'Cal Synced' : 'Chat'}</div>
        </div>
      </div>
      <div className="quick-actions">
        <Link className="btn" to={messagePath(provider.id, state.threads)}>Chat</Link>
        <Link className="btn btn-soft" to={provider.bookable ? `/book/${provider.id}` : messagePath(provider.id, state.threads)}>Schedule</Link>
        {provider.phone ? <a className="btn btn-ghost" href={telHref(provider.phone)}>Call</a> : <span className="btn btn-ghost">Call</span>}
      </div>
    </div>
  );
}
