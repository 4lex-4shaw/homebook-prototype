import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHeader, useToast } from '../components/ui';
import { HomeTopBar, PhotoAvatar, ScreenHeader } from '../components/V3Header';
import { PayHandoff } from '../components/PayHandoff';
import { useHousehold } from '../lib/householdContext';
import { useStore } from '../lib/store';
import { invoiceTotal, DEFAULT_NOTIFY_PREFS, type HouseholdMember, type NotifyMode } from '../lib/v3State';
import { money } from '../lib/time';
import { isListedProvider, tradeFromKind, tradeLabel } from '../lib/providers';
import { CATEGORIES, kindLabel } from '../lib/types';
import { tradeSeesCategory } from '../lib/v3State';
import { openAppFeedback } from '../lib/feedbackOpen';
import { MY_HOME_PATH } from '../lib/myHome';
import { instructionsFor } from '../lib/homeNotes';
import { messagePath } from '../lib/inbox';
import { telHref } from '../lib/providers';

export function ScanInvitePage() {
  const code = 'HB-4B92-MA';
  const navigate = useNavigate();
  return (
    <div className="scan-invite">
      <div className="scan-panel">
        <div className="scan-top">
          <Link to="/" className="scan-close">✕ Close</Link>
          <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Scanning Invite QR</span>
          <span aria-hidden>⚡</span>
        </div>
        <div className="scan-frame">
          <span className="scan-line" aria-hidden />
          <span>Chelsea Apt 4B detected</span>
        </div>
        <div className="scan-bottom">
          <p className="scan-hint">Align the Homebook QR code inside the frame</p>
          <button
            className="scan-code"
            type="button"
            onClick={() => {
              const token = code.trim().split('/').pop() || '';
              navigate(token === 'HB-4B92-MA' ? '/invite/demo-helper-maria' : token ? `/invite/${token}` : '/invite');
            }}
          >
            Or type code: {code || 'HB-4B92-MA'}
          </button>
        </div>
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
    <div className="stack-lg v3-flow-page">
      <ScreenHeader
        title={role === 'coowner' ? 'Invite a Co-owner' : `Invite to ${demo ? 'Chelsea Apt 4B' : name || 'your home'}`}
        sub={role === 'coowner' ? 'Share day-to-day management' : 'Choose who is joining your household'}
        backTo={role === 'coowner' ? '/invite-hub' : '/people'}
      />
      <div className="hb-seg" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
        <button type="button" className={`hb-seg-item${role === 'provider' ? ' on' : ''}`} onClick={() => setParams({ role: 'provider' })}>Provider</button>
        <button type="button" className={`hb-seg-item${role === 'coowner' ? ' on' : ''}`} onClick={() => setParams({ role: 'coowner' })}>Co-owner</button>
        <button type="button" className={`hb-seg-item${role === 'pass' ? ' on' : ''}`} onClick={() => setParams({ role: 'pass' })}>1-Time Pass</button>
      </div>
      {role === 'provider' ? (
        <>
          <label className="field">
            <span className="field-label">Service Provider Type</span>
            <select value={provider?.id ?? ''} onChange={(event) => setSpId(event.target.value)}>
              {listed.map((row) => <option key={row.id} value={row.id}>{tradeLabel(row.trade ?? tradeFromKind(row.kind))} · {row.name}</option>)}
            </select>
          </label>
          <div className="hb-card-sage stack">
            <strong>Auto-Gated Homebook Preview</strong>
            <p style={{ margin: 0 }}>{demo && provider?.id === 'sp-maria' ? 'Maria sees 9 notes: 5 Universal (Door, Wi-Fi, Rules) + 4 Cleaner-only (Laundry, Kitchen, Supplies).' : provider ? `${provider.name} sees ${packet.length} notes for this trade.` : 'Add a provider first.'}</p>
            <p className="invite-lock" style={{ margin: 0 }}>{demo && provider?.id === 'sp-maria' ? '🔒 Door codes unlock only 30m before scheduled visits.' : '🔒 Door codes unlock only 30m before scheduled visits.'}</p>
          </div>
          <div className="card split">
            <div>
              <strong>Rate & Invoicing</strong>
              <div className="muted">{provider ? `${money(demo && provider.id === 'sp-maria' ? 45 : provider.rate)}/hr · Venmo/Zelle invoice` : 'Add a provider first'}</div>
            </div>
            {provider ? <Link className="hb-pill" to={`/providers/${provider.id}/edit`}>Edit</Link> : null}
          </div>
          <div className="v3-bottom-cta">
            <Link className="btn btn-block" to="/invite-qr">⊞ Show QR Code (In-Person)</Link>
            <Link className="btn btn-ghost btn-block" to="/people?invite=1">Send via SMS / WhatsApp / Email</Link>
          </div>
        </>
      ) : null}
      {role === 'coowner' ? (
        <>
          <label className="field">
            <span className="field-label">Co-owner Name</span>
            <input defaultValue={demo ? 'Sarah Chen (Partner)' : ''} placeholder="Partner name" />
          </label>
          <div className="card stack">
            <strong>Co-owner Permissions</strong>
            <div className="split"><span>Edit Homebook & 1-time notes</span><span className="hb-toggle" /></div>
            <div className="split"><span>Add / remove service providers</span><span className="hb-toggle" /></div>
            <div className="split"><span>Schedule & pay invoices</span><span className="hb-toggle" /></div>
            <div className="split muted"><span>Delete / transfer home (Owner only)</span><span className="hb-toggle off" /></div>
          </div>
          <div className="v3-bottom-cta">
            <Link className="btn btn-block" to="/invite-qr?role=coowner">⊞ Generate Co-owner QR & Link</Link>
          </div>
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
  const [qr, setQr] = useState('');
  const code = demo ? 'HB-4B92-MA' : 'HB-HOME';
  useEffect(() => {
    void import('qrcode').then((QRCode) => QRCode.toDataURL(`${window.location.origin}${window.location.pathname}#/invite`, { width: 180, margin: 1 })).then(setQr).catch(() => undefined);
  }, []);
  return (
    <div className="stack-lg v3-flow-page">
      <ScreenHeader title="Scan to Join Homebook" sub={`${demo ? 'Chelsea Apt 4B' : name || 'Home'} · Expires in 15:00`} backTo="/invite-hub" right={<span className="hb-pill">Cleaner</span>} />
      <div className="card stack qr-card">
        <div className="qr-wrap">
          {qr ? <img src={qr} alt="Invite QR" width={168} height={168} /> : <div className="skeleton" style={{ width: 168, height: 168 }} />}
          <span className="qr-mark" aria-hidden>H</span>
        </div>
        <strong>{demo ? 'Invite for Maria Alvarez' : 'Invite for this home'}</strong>
        <p className="muted">Scan with the phone camera or Homebook app to connect to an existing or new account.</p>
        <span className="hb-pill hb-mono">CODE: {code}</span>
      </div>
      <div className="qr-actions">
        <Link className="btn btn-ghost" to="/people?invite=1">💬 SMS</Link>
        <Link className="btn btn-ghost" to="/people?invite=1">↗ Share</Link>
        <Link className="btn btn-ghost" to="/people?invite=1">⧉ Copy</Link>
      </div>
      <div className="card reverse-qr">
        <strong>SP Reverse-QR:</strong> Service Providers can also show their own <em>Provider QR</em> so a homeowner scans to add them instantly.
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
    <div className="stack-lg v3-flow-page">
      <ScreenHeader title="My Profile" sub={`${demo ? 'Homeowner · Chelsea Apt 4B' : 'Homeowner'}`} backTo="/settings" right={<span className="hb-pill">Edit</span>} />
      <div className="card person profile-hero">
        <PhotoAvatar name={profile?.name || 'Alex Chen'} src={profile?.photo || (demo ? `${import.meta.env.BASE_URL}avatars/alex.svg` : undefined)} emoji={demo ? '🧑🏻' : undefined} size={52} camera />
        <div>
          <strong className="profile-name">{profile?.name || 'Homeowner'}</strong>
          <div className="muted">{profile?.phone || phone || 'Add a phone'} · {profile?.email || 'Account email'}</div>
          <span className="hb-pill">Primary Owner</span>
        </div>
      </div>
      <Link to="/home-profile" className="card card-link split profile-row">
        <div className="person">
          <span className="home-thumb" aria-hidden>🏠</span>
          <div>
            <strong>{profile?.nickname || name || 'Home'}</strong>
            <div className="muted home-meta">{demo ? '412 W 22nd St · Home photo set ✓' : profile?.homePhoto ? 'Home photo set ✓' : 'Add a home photo'}</div>
          </div>
        </div>
        <span className="row-action">Edit ›</span>
      </Link>
      <Link to="/household" className="hb-card-sage card-link split profile-row household-row">
        <div>
          <strong>👨‍👩‍👧‍👦 Household Members ({demo ? members.length + 1 : members.length})</strong>
          <div className="member-summary">{demo ? 'Sarah (Co-owner) · Leo (7) · Maya (4) · Miso 🐕' : [ ...members.map((row) => row.kind === 'child' && row.age ? `${row.name.split(' ')[0]} (${row.age})` : row.name.split(' ')[0])].filter(Boolean).join(' · ') || 'Add kids and pets'}</div>
        </div>
        <span className="row-action strong">Open ›</span>
      </Link>
      <Link to="/wallet" className="card card-link split profile-row">
        <div>
          <strong>Payment Methods</strong>
          <div className="muted">{demo ? 'Venmo @alexchen · Zelle linked' : `Venmo ${profile?.venmo ? `@${profile.venmo}` : 'not set'} · Zelle ${profile?.zelle ? 'linked' : 'not set'}`}</div>
        </div>
        <span className="row-action">Wallet ›</span>
      </Link>
      {demo ? null : (
        <button type="button" className="btn btn-ghost" onClick={() => replaceState({ ...state, ownerProfile: { ...(profile ?? { name: '', phone: '', email: '', venmo: '', zelle: '', nickname: '', entryNote: '' }), updatedAt: new Date().toISOString() } })}>
          Save profile
        </button>
      )}
    </div>
  );
}

export function HouseholdPage() {
  const { state, replaceState } = useStore();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<HouseholdMember['kind']>('child');
  const members = state.householdMembers ?? [];
  const kids = members.filter((row) => row.kind !== 'pet');
  const pets = members.filter((row) => row.kind === 'pet');
  const kidEmoji = (row: HouseholdMember) => row.id === 'mem-maya' || row.name.startsWith('Maya') ? '👧🏻' : '👦🏻';
  return (
    <div className="stack-lg v3-flow-page">
      <ScreenHeader title="Household Members" sub="Profile › Household Members" backTo="/profile" right={<button type="button" className="hb-pill hb-pill-on" onClick={() => setAdding(true)}>+ Add</button>} />
      <p className="section-kicker">CHILDREN & FAMILY</p>
      <div className="card stack member-card">
        {kids.map((row, index) => (
          <div key={row.id} className={`split member-line${index ? ' lined' : ''}`}>
            <div className="person">
              <PhotoAvatar name={row.name} tone={row.name.startsWith('Maya') ? 'pink' : 'warn'} src={row.photo || (row.name.startsWith('Maya') ? `${import.meta.env.BASE_URL}avatars/maya.svg` : row.name.startsWith('Leo') ? `${import.meta.env.BASE_URL}avatars/leo.svg` : undefined)} emoji={kidEmoji(row)} size={40} />
              <div>
                <strong>{row.name}{row.age ? ` · Age ${row.age}` : ''}</strong>
                <div className="muted">{row.detail}</div>
              </div>
            </div>
            <Link className="hb-pill" to={`/photo?member=${row.id}`}>📷 Edit</Link>
          </div>
        ))}
      </div>
      <p className="section-kicker">PETS</p>
      {pets.map((row) => (
        <div key={row.id} className="hb-card-sage split member-line">
          <div className="person">
            <PhotoAvatar name={row.name} tone="plain" src={row.photo || `${import.meta.env.BASE_URL}avatars/miso.svg`} emoji="🐕" size={40} />
            <div>
              <strong>{row.name} · Shiba Inu (3 yrs)</strong>
              <div>Green harness · Evening allergy pill</div>
            </div>
          </div>
          <Link className="pet-notes" to="/house?room=pets"><span>4</span><span>Notes</span></Link>
        </div>
      ))}
      {adding ? (
        <form className="card stack" onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          replaceState({ ...state, householdMembers: [...members, { id: `mem-${Date.now()}`, kind, name: name.trim(), detail: '', updatedAt: new Date().toISOString() }] });
          setName('');
          setAdding(false);
        }}>
          <label className="field"><span className="field-label">Name</span><input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="field"><span className="field-label">Type</span>
            <select value={kind} onChange={(event) => setKind(event.target.value as HouseholdMember['kind'])}>
              <option value="child">Child</option>
              <option value="family">Family member</option>
              <option value="pet">Pet</option>
            </select>
          </label>
          <button className="btn" type="submit">Save member</button>
        </form>
      ) : null}
      <div className="v3-bottom-cta">
        <button className="btn btn-soft btn-block" type="button" onClick={() => setAdding(true)}>+ Add Child, Family Member, or Pet</button>
      </div>
    </div>
  );
}

export function HomeProfilePage() {
  const { state, replaceState } = useStore();
  const { name, address, phone, setProfile, demo } = useHousehold();
  const profile = state.ownerProfile;
  const [nickname, setNickname] = useState(profile?.nickname || name);
  const [entry, setEntry] = useState(profile?.entryNote || '');
  const toast = useToast();
  return (
    <div className="stack-lg v3-flow-page">
      <ScreenHeader title="Home Profile" sub={`${nickname || 'Chelsea Apt 4B'} · Primary Home`} backTo="/profile" right={<button type="button" className="hb-pill hb-pill-on" onClick={() => {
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
      }}>Save</button>} />
      <div className="hb-card-forest home-photo-card">
        <div className="split">
          <span className="hb-pill" style={{ background: 'rgba(255,255,255,0.2)', color: '#fff' }}>Property Photo</span>
          <Link className="hb-pill" to="/photo" style={{ background: '#fff', color: '#0E3B23' }}>📷 Change</Link>
        </div>
        <div>
          <strong>{demo ? '412 West 22nd Street, Apt 4B' : address || 'Add the home address'}</strong>
          <div className="muted">{demo ? 'Chelsea, NY · Shown to invited providers' : 'Shown to invited providers'}</div>
        </div>
      </div>
      <label className="field">
        <span className="field-label">Home Nickname</span>
        <input value={nickname} onChange={(event) => setNickname(event.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Building / Parking Note</span>
        <input value={entry} onChange={(event) => setEntry(event.target.value)} />
      </label>
      <Link className="card card-link split profile-row" to="/people?tab=coowners">
        <div>
          <strong>Co-owners</strong>
          <div className="muted">Sarah Chen (Partner)</div>
        </div>
        <span className="hb-pill">Manage ›</span>
      </Link>
    </div>
  );
}

export function PhotoPickerPage() {
  const [params] = useSearchParams();
  const memberId = params.get('member') ?? '';
  const { state, replaceState } = useStore();
  const member = (state.householdMembers ?? []).find((row) => row.id === memberId);
  return (
    <div className="stack-lg v3-flow-page">
      <ScreenHeader title="Update Photo" sub={member ? `${member.name} · Household Pet` : 'Miso · Household Pet'} backTo="/household" />
      <div className="photo-crop-stage">
        <div className="photo-crop-circle" aria-label="Miso">🐕</div>
        <span className="hb-pill hb-pill-dark crop-hint">Pinch to crop circle</span>
      </div>
      <div className="card">
        <strong>Photos supported for:</strong>
        <div className="cluster" style={{ marginTop: 8 }}>
          <span className="hb-pill">🏠 Homes</span>
          <span className="hb-pill">🧑🏻 Owners</span>
          <span className="hb-pill">👩🏽 Providers</span>
          <span className="hb-pill">👦🏻 Kids</span>
          <span className="hb-pill">🐕 Pets</span>
        </div>
      </div>
      <div className="v3-bottom-cta photo-actions">
        <label className="btn btn-ghost">
          📷 Camera
          <input type="file" accept="image/*" hidden />
        </label>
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
          Save Photo ✓
        </button>
      </div>
    </div>
  );
}

export function VisibilityPage() {
  const { demo } = useHousehold();
  const trades = ['cleaner', 'dog_walker', 'piano_teacher'] as const;
  const demoRows = [
    ['🔑 Entry & Wi-Fi', '⏱ Visit', '⏱ Visit', '⏱ Visit'],
    ['⚠️ House Rules', '✓ All', '✓ All', '✓ All'],
    ['🧹 Kitchen & Laundry', '✓ Yes', '—', '—'],
    ['🐕 Pets (Miso)', '—', '✓ Yes', '—'],
    ['👦🏻 Kids & Piano', '—', '—', '✓ Yes'],
    ['🚨 Emergency', '✓ All', '✓ All', '✓ All'],
  ];
  return (
    <div className="stack-lg visibility-matrix">
      <ScreenHeader title="Provider Visibility Matrix" sub="Permanent rules carry over to future SPs" backTo={MY_HOME_PATH} />
      <div className="hb-card-sage">{demo ? <><strong>Smart Default Gating:</strong> Notes tagged by trade automatically transfer to any new provider you invite in that trade.</> : 'Notes tagged by trade automatically transfer to any new provider you invite in that trade.'}</div>
      <div className="card stack visibility-grid">
        <div className="visibility-row visibility-head"><span>Category</span><span>Cleaner</span><span>Walker</span><span>Tutor</span></div>
        {demo ? demoRows.map((row) => (
          <div key={row[0]} className="visibility-row">
            <strong>{row[0]}</strong>
            {row.slice(1).map((cell, index) => (
              <span key={`${row[0]}-${index}`} style={{ color: cell === '—' ? '#B5B2A8' : cell.includes('Visit') ? '#92400E' : '#165B33', fontWeight: 700 }}>{cell}</span>
            ))}
          </div>
        )) : CATEGORIES.map((category) => (
          <div key={category.id} className="visibility-row">
            <strong>{category.label}</strong>
            {trades.map((trade) => (
              <span key={trade} style={{ color: tradeSeesCategory(trade, category.id) ? '#165B33' : '#B5B2A8', fontWeight: 700 }}>
                {tradeSeesCategory(trade, category.id) ? '✓ Yes' : '—'}
              </span>
            ))}
          </div>
        ))}
      </div>
      <Link className="btn btn-soft" to="/packet/dog_walker">Preview Exact Packet as Dog Walker →</Link>
    </div>
  );
}

export function WalletPage() {
  const { state } = useStore();
  const { demo } = useHousehold();
  const invoices = (state.invoices ?? []).filter((row) => row.status === 'sent' || row.status === 'draft');
  const spend = demo ? 1142.01 : (state.invoices ?? []).filter((row) => row.status === 'paid' || row.status === 'confirmed' || row.status === 'sent').reduce((sum, row) => sum + invoiceTotal(row), 0);
  const profile = state.ownerProfile;
  return (
    <div className="stack-lg">
      <HomeTopBar />
      <h1 className="page-title">Wallet</h1>
      <div className="hb-card-forest">
        <div className="split"><span>TRACKED SPEND</span><span className="hb-pill" style={{ background: '#fff', color: '#0E3B23' }}>0% Fee</span></div>
        <div style={{ fontSize: 28, fontWeight: 800 }}>{money(spend)}</div>
        <div className="muted">My Methods: Venmo {profile?.venmo ? `@${profile.venmo}` : '—'} · Zelle {profile?.zelle || '—'}</div>
      </div>
      <p className="kicker">Invoices to pay ({demo ? invoices.length + 1 : invoices.length})</p>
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
      {demo ? (
        <div className="card split">
          <div>
            <strong>Lena Petrov · Cancel Fee</strong>
            <div className="muted">Late cancel · Zelle ready</div>
          </div>
          <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Pay $45</span>
        </div>
      ) : null}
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
        <span className="hb-pill" style={{ background: '#22C55E', color: '#0E3B23' }}>Clocked Out ✓</span>
        <strong>Chelsea Apt 4B Complete</strong>
        <div className="muted">09:02 AM → 11:47 AM · 2h 45m · $45/hr</div>
      </div>
      <div className="card split">
        <div>
          <strong>Session Labor Calculated</strong>
          <div className="muted">2.75 hrs verified by Clock In/Out</div>
        </div>
        <strong style={{ color: '#165B33' }}>$123.75</strong>
      </div>
      <div className="hb-card-sage stack">
        <strong>Open Draft for Chelsea Apt 4B</strong>
        <p className="muted" style={{ margin: 0 }}>Already holding 2 earlier visits ($247.50). Add today’s visit and push 1 combined invoice later!</p>
        <Link className="btn" to="/invoice-draft">+ Add to Draft Invoice (Hold)</Link>
      </div>
      <Link className="btn btn-ghost" to={invoice ? `/invoice/${invoice.id}` : '/sp/payments'}>Send Single-Visit Invoice Now ($123.75)</Link>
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
      <ScreenHeader title={`Draft Invoice #${invoice.id}`} sub="Chelsea Apt 4B · Held in Draft (Not sent)" backTo="/sp/payments" right={<span className="hb-pill hb-pill-warn">DRAFT</span>} />
      <div className="card stack">
        <p className="kicker">ACCUMULATED SESSIONS ({invoice.lines.filter((line) => line.kind === 'session').length} VISITS)</p>
        {invoice.lines.filter((line) => line.kind === 'session').map((line) => (
          <div key={line.id} className="split"><span>{line.label}</span><strong>{money(line.amount)}</strong></div>
        ))}
      </div>
      <Link className="hb-card-sage card-link split" to="/receipt-scan">
        <span><strong>Reimbursable Receipts</strong><div className="muted">Ingest supply receipts into this draft</div></span>
        <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Scan</span>
      </Link>
      <div className="card split"><strong>Draft Subtotal ({invoice.lines.filter((line) => line.kind === 'session').length} visits)</strong><strong style={{ color: '#165B33' }}>{money(invoice.lines.filter((line) => line.kind === 'session').reduce((sum, line) => sum + line.amount, 0))}</strong></div>
      <div className="cluster">
        <Link className="btn btn-ghost" to="/sp/payments">Keep in Draft</Link>
        <Link className="btn" to="/invoice-push">Push Invoice →</Link>
      </div>
    </div>
  );
}

export function ReceiptScanPage() {
  return (
    <div className="receipt-scan">
      <div className="split">
        <Link to="/invoice-draft" className="hb-pill">Cancel</Link>
        <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Receipt OCR Active</span>
        <span className="hb-pill">Gallery</span>
      </div>
      <div className="receipt-frame">
        <strong>TRADER JOE'S #542</strong>
        <div>12/22/2026 · 08:41 AM</div>
        <div className="split"><span>DISHWASHER PODS</span><strong>$8.99</strong></div>
        <div className="split"><span>MICROFIBER CLOTHS</span><strong>$5.49</strong></div>
        <div className="split"><span>TAX</span><strong>$1.28</strong></div>
        <div className="split"><span>TOTAL DETECTED</span><strong>$15.76</strong></div>
      </div>
      <p className="receipt-extracted">✓ Extracted $15.76 · Ready to add to Draft #HB-2048</p>
      <Link className="btn" to="/invoice-draft">Ingest $15.76 into Draft Invoice</Link>
    </div>
  );
}

export function PayoutGatePage() {
  const { state, replaceState } = useStore();
  const provider = state.providers.find((row) => row.id === state.activeSpId);
  const { demo } = useHousehold();
  const [venmo, setVenmo] = useState(demo ? 'maria-clean' : provider?.venmo ?? '');
  const [zelle, setZelle] = useState(demo ? 'maria@cleanpro.co' : provider?.zelle ?? '');
  return (
    <div className="stack-lg">
      <ScreenHeader title="Add How You Get Paid" sub="Required before pushing an invoice" backTo="/invoice-draft" right={<span className="hb-pill hb-pill-warn">Missing</span>} />
      <div className="card" style={{ background: '#FFFBEB', borderColor: '#F59E0B' }}>{demo ? 'No Venmo or Zelle on your profile yet. Add at least one below so Alex can pay your $387.01 invoice in 1 tap.' : 'Add at least one payout handle so the homeowner can pay in 1 tap.'}</div>
      <label className="field"><span className="field-label">Venmo Handle</span><span className="split"><input value={venmo} onChange={(e) => setVenmo(e.target.value)} />{demo && venmo ? <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>✓ Valid</span> : null}</span></label>
      <label className="field"><span className="field-label">Zelle Email or Phone (Optional)</span><input value={zelle} onChange={(e) => setZelle(e.target.value)} /></label>
      {demo ? <div className="hb-card-sage">✓ We’ll also save this to your Provider Profile for all future invoices.</div> : null}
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
      <ScreenHeader title="Ready to Push Invoice" sub={`Invoice #${invoice.id} · Chelsea Apt 4B`} backTo="/invoice-draft" />
      <div className="card stack">
        <div className="split"><span>3 Cleaning Visits (8.25 hrs · $45)</span><strong>$371.25</strong></div>
        <div className="split"><span>Trader Joe’s Receipt (Photo ✓)</span><strong>$15.76</strong></div>
        <div className="split"><strong>Total Due</strong><strong style={{ color: '#165B33' }}>{money(invoiceTotal(invoice))}</strong></div>
      </div>
      <div className="card split">
        <div>
          <strong>Payment Destination</strong>
          <div className="muted">Venmo: @{invoice.venmo || 'maria-clean'}</div>
        </div>
        <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Ready ✓</span>
      </div>
      <p className="muted">Alex & Sarah will get an immediate notification to pay via Venmo or Zelle.</p>
      <button className="btn" type="button" onClick={() => replaceState({ ...state, invoices: (state.invoices ?? []).map((row) => row.id === invoice.id ? { ...row, status: 'sent', updatedAt: new Date().toISOString() } : row) })}>
        Push Invoice ({money(invoiceTotal(invoice))}) to Homeowner
      </button>
    </div>
  );
}

export function CancelFeePage() {
  const fees = [
    { id: '25', label: '$25', bill: '$25' },
    { id: '45', label: '$45 (1 hr)', bill: '$45' },
    { id: 'half', label: '50% ($67.50)', bill: '$67.50' },
    { id: 'custom', label: 'Custom', bill: '$45' },
  ] as const;
  const [feeId, setFeeId] = useState<(typeof fees)[number]['id']>('45');
  const selected = fees.find((fee) => fee.id === feeId) ?? fees[1];
  return (
    <div className="flow08-page">
      <ScreenHeader title="Visit Cancelled by Alex" sub="Chelsea Apt 4B · Thu Dec 24 (9:00 AM)" backTo="/sp" right={<span className="hb-pill hb-pill-dark">Provider</span>} />
      <div className="card flow08-cancel-note">
        <strong>Cancelled with 14h notice</strong>
        <p>Alex’s note: “We caught a cold and want to keep you safe — sorry for the late notice!”</p>
      </div>
      <div className="hb-card-sage flow08-sage-strong">
        <strong className="flow08-forest-title">Bill a Cancellation Fee?</strong>
        <p className="flow08-copy">Choose whether to waive the fee or add a cancellation charge to an invoice:</p>
        <div className="flow08-fee-row">
          {fees.map((fee) => (
            <button
              key={fee.id}
              type="button"
              className={`hb-pill${fee.id === feeId ? ' flow08-pill-on' : ' hb-pill-muted'}`}
              onClick={() => setFeeId(fee.id)}
            >
              {fee.label}
            </button>
          ))}
        </div>
        <Link className="btn flow08-bill-btn" to="/invoice-push">Bill {selected.bill} Cancellation Fee Invoice →</Link>
      </div>
      <div className="v3-bottom-cta flow08-cta">
        <Link className="btn btn-ghost flow08-outline-btn" to="/sp">Waive Fee (Cancel Free)</Link>
        <Link className="btn btn-soft flow08-soft-btn" to="/messages/thread-maria">💬 Offer Alex a New Time</Link>
      </div>
    </div>
  );
}

export function PayInvoicePage() {
  const { id = '' } = useParams();
  const { state, replaceState } = useStore();
  const navigate = useNavigate();
  const invoice = (state.invoices ?? []).find((row) => row.id === id);
  const provider = state.providers.find((row) => row.id === invoice?.spId);
  if (!invoice || !provider) return <PageHeader title="Invoice not found" />;
  const total = invoiceTotal(invoice);
  return (
    <div className="stack-lg">
      <ScreenHeader title={`Pay ${provider.name}`} sub={`Invoice #${invoice.id} · 3 visits + receipt`} backTo={`/invoice/${invoice.id}`} />
      <div className="card" style={{ textAlign: 'center' }}>
        <div className="kicker">AMOUNT DUE</div>
        <div style={{ fontSize: 32, fontWeight: 800, color: '#165B33' }}>{money(total)}</div>
        <div className="muted">Memo: Homebook_{invoice.id} · 3 visits + 1 receipt</div>
      </div>
      <div className="card stack">
        <div className="split"><strong>Venmo</strong><span>@{invoice.venmo || 'maria-clean'}</span></div>
        <button className="btn" type="button" onClick={() => replaceState({ ...state, invoices: (state.invoices ?? []).map((row) => row.id === invoice.id ? { ...row, status: 'paid' } : row) })}>
          Open Venmo Pre-Filled ({money(total)})
        </button>
      </div>
      <div className="card stack">
        <div className="split"><strong>Zelle</strong><span>{invoice.zelle || 'maria@cleanpro.co'}</span></div>
        <button className="btn btn-ghost" type="button" onClick={() => { void navigator.clipboard?.writeText(invoice.zelle || 'maria@cleanpro.co'); }}>
          Copy Zelle & Amount ({money(total)})
        </button>
      </div>
      <button className="btn btn-soft" type="button" onClick={() => {
        replaceState({ ...state, invoices: (state.invoices ?? []).map((row) => row.id === invoice.id ? { ...row, status: 'paid' } : row) });
        navigate(`/invoice/${invoice.id}/paid`);
      }}>
        ✓ I Sent Payment (Notify Maria & Sarah)
      </button>
    </div>
  );
}

export function PaidInvoicePage() {
  const { id = '' } = useParams();
  const { state } = useStore();
  const invoice = (state.invoices ?? []).find((row) => row.id === id);
  const total = invoice ? invoiceTotal(invoice) : 387.01;
  return (
    <div className="stack-lg">
      <div className="hb-card-forest" style={{ textAlign: 'center' }}>
        <div className="splash-mark">✓</div>
        <strong>Invoice Paid & Confirmed</strong>
        <div style={{ fontSize: 28, fontWeight: 800 }}>{money(total)}</div>
        <div className="muted">Paid by Alex via Venmo · Confirmed by Maria</div>
      </div>
      <div className="card stack">
        <div className="split"><span className="muted">Invoice</span><strong>#{invoice?.id ?? id}</strong></div>
        <div className="split"><span className="muted">Covered</span><span>3 visits (Dec 10, 17, 22) + TJ rcpt</span></div>
        <div className="split"><span className="muted">Shared With</span><span>Alex, Sarah (Co-owner) & Maria</span></div>
      </div>
      <button className="btn btn-soft" type="button">Download PDF Summary</button>
      <Link className="btn btn-ghost" to="/wallet">Back to Wallet</Link>
    </div>
  );
}

export function InvoicePage() {
  const { id = '' } = useParams();
  const { state } = useStore();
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
      <ScreenHeader title={`Invoice from ${provider.name}`} sub={`${invoice.id} · ${invoice.lines.length} lines`} backTo="/wallet" right={<span className="hb-pill hb-pill-warn">Due</span>} />
      <div className="card stack">
        {invoice.lines.map((line) => (
          <div key={line.id} className="split"><span>{line.label}</span><strong>{money(line.amount)}</strong></div>
        ))}
        <div className="split"><strong>Total Due</strong><strong style={{ color: '#165B33' }}>{money(total)}</strong></div>
      </div>
      <button className="btn" type="button" onClick={() => setPay(true)}>Pay {money(total)} via Venmo (@{invoice.venmo || provider.venmo})</button>
      <button
        className="btn btn-ghost"
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(invoice.zelle || provider.zelle);
          setPay(true);
        }}
      >
        Zelle · Copy {invoice.zelle || provider.zelle}
      </button>
      {pay ? (
        <PayHandoff
          handles={{ venmo: invoice.venmo || provider.venmo, zelle: invoice.zelle || provider.zelle, appleCash: provider.appleCash ?? '' }}
          amount={total}
          memo={`Homebook ${invoice.id}`}
          spId={provider.id}
        />
      ) : null}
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
      <ScreenHeader title="Notification Settings" sub="Choose Immediate vs. Daily Summary" backTo="/settings" />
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
  const [qr, setQr] = useState('');
  useEffect(() => {
    void import('qrcode').then((QRCode) => QRCode.toDataURL(referrals?.code ?? 'ALEX-HOME25', { width: 148, margin: 1 })).then(setQr).catch(() => undefined);
  }, [referrals?.code]);
  return (
    <div className="stack-lg">
      <ScreenHeader title="Refer & Earn" sub="Share Homebook with friends or clients" backTo="/settings" right={<span className="hb-pill">3 Joined</span>} />
      <div className="hb-card-forest" style={{ textAlign: 'center' }}>
        <strong>Give 1 Month Free, Get $25 Reward</strong>
        {qr ? <img src={qr} alt="Referral QR" width={148} height={148} style={{ margin: '12px auto 0', background: '#fff', borderRadius: 12 }} /> : <div className="splash-mark" style={{ marginTop: 12 }}>H</div>}
        <div className="hb-pill" style={{ background: '#fff', color: '#0E3B23', marginTop: 8 }}>{referrals?.code ?? 'HOMEBOOK'}</div>
        <p style={{ margin: '8px 0 0' }}>Share with neighbors or other households. Rewards unlock after their first completed visit.</p>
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
    <div className="stack-lg v3-flow-page">
      <ScreenHeader title="Provider Profile" sub="Visible to homes that invite you" backTo="/sp" right={<span className="hb-pill hb-pill-dark">Provider</span>} />
      <div className="card person profile-hero">
        <PhotoAvatar name={provider.name} emoji="👩🏽" size={48} camera />
        <div>
          <strong className="profile-name">{provider.name}</strong>
          <div style={{ color: '#165B33', fontWeight: 600 }}>{kindLabel(provider.kind)} · $45.00/hr</div>
          <div className="muted">4 active client homes</div>
        </div>
      </div>
      <div className="card stack">
        <p className="section-kicker">CONTACT & PAYOUT DETAILS</p>
        <div className="pay-row"><span>Phone</span><strong className="hb-mono">(917) 555-0182</strong></div>
        <div className="pay-row"><span>Venmo Handle</span><strong className="hb-mono" style={{ color: '#165B33' }}>@maria-clean</strong></div>
        <div className="pay-row"><span>Zelle Email / Phone</span><strong className="hb-mono">maria@cleanpro.co</strong></div>
      </div>
      <div className="hb-card-sage split">
        <div>
          <strong>Live Calendar Rescheduling</strong>
          <div>{provider.bookable ? 'On: Clients see my open slots' : 'Off: Reschedule in chat'}</div>
        </div>
        <span className={`hb-toggle${provider.bookable ? '' : ' off'}`} />
      </div>
      <div className="v3-bottom-cta">
        <button className="btn btn-block" type="button">Save Profile Changes</button>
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
      <ScreenHeader title={`Remove ${provider.name}?`} sub="Security & continuity summary" backTo={`/providers/${provider.id}/edit`} />
      <div className="card stack" style={{ borderColor: '#FCA5A5', background: '#FEF2F2' }}>
        <strong style={{ color: '#991B1B' }}>Immediate Access Revocation</strong>
        <p style={{ margin: 0 }}>• Door codes, Wi-Fi & 9 Homebook notes vanish from {provider.name.split(' ')[0]}’s phone immediately.</p>
        <p style={{ margin: 0 }}>• Upcoming visits cancelled (any open draft invoice remains settleable).</p>
      </div>
      <div className="hb-card-sage stack">
        <strong>What Stays Safe in Your Homebook</strong>
        <p style={{ margin: 0 }}>✓ All 4 {tradeLabel(provider.trade ?? tradeFromKind(provider.kind))} Homebook notes stay ready for your next {tradeLabel(provider.trade ?? tradeFromKind(provider.kind)).toLowerCase()}.</p>
        <p style={{ margin: 0 }}>✓ Past invoices, receipts & chat thread stay archived (read-only).</p>
      </div>
      <div className="card split">
        <strong>Reminder: Rotate keypad code</strong>
        <span className="hb-pill hb-pill-warn">Flagged</span>
      </div>
      <button className="btn btn-danger" type="button" onClick={() => { removeProvider(provider.id); navigate('/people'); }}>
        Revoke Access & Remove {provider.name.split(' ')[0]}
      </button>
      <Link className="btn btn-ghost" to={`/providers/${provider.id}`}>Keep {provider.name.split(' ')[0]} Active</Link>
    </div>
  );
}

export function ProposeTimePage() {
  const { threadId = 'thread-lena' } = useParams();
  const { state, acceptSlot, sendMessage } = useStore();
  const [counterDate, setCounterDate] = useState('Sat Dec 26');
  const [counterTime, setCounterTime] = useState('11:00 AM');
  const thread = state.threads.find((row) => row.id === threadId);
  const provider = state.providers.find((row) => row.id === thread?.spId) ?? state.providers.find((row) => row.id === 'sp-lena');
  const proposal = [...state.messages].reverse().find((message) => message.threadId === threadId && message.proposal);
  const slots = proposal?.proposal?.slots ?? [];
  const demoLena = threadId === 'thread-lena' || provider?.id === 'sp-lena';
  const slotLabels = demoLena
    ? ['Thu Dec 24 · 5:00 – 6:00 PM', 'Fri Dec 25 · 10:00 – 11:00 AM']
    : (slots.length ? slots : [{ start: '', end: '' }, { start: '', end: '' }]).map((_slot, index) => (
      index === 0 ? 'Thu Dec 24 · 5:00 – 6:00 PM' : 'Fri Dec 25 · 10:00 – 11:00 AM'
    ));
  return (
    <div className="flow08-page">
      <ScreenHeader title="Propose a Time" sub="Works from Owner OR Provider side" backTo="/messages" right={<span className="hb-pill">Two-Way</span>} />
      <div className="hb-card-sage flow08-sage-strong">
        <div className="split">
          <strong className="flow08-forest-title">{provider?.name ?? 'Lena Petrov'} proposed {slotLabels.length} times</strong>
          <span className="hb-pill flow08-pill-on">{demoLena ? 'Piano Tutor' : provider ? kindLabel(provider.kind) : 'Tutor'}</span>
        </div>
        <p className="flow08-copy">{demoLena ? '“Can we shift Leo’s Thursday lesson slightly this week?”' : (proposal?.body || 'Can we shift the Thursday lesson slightly this week?')}</p>
        <div className="flow08-slot-list">
          {slotLabels.map((label, index) => (
            <div key={label} className={`card flow08-slot${index === 0 ? ' is-open' : ''}`}>
              <div>
                <strong>{label}</strong>
                {index === 0 ? <div className="flow08-ok">No conflicts</div> : null}
              </div>
              <button
                type="button"
                className={`hb-pill${index === 0 ? ' flow08-pill-on' : ' hb-pill-muted'}`}
                onClick={() => proposal && acceptSlot(proposal.id, index)}
              >
                Accept
              </button>
            </div>
          ))}
        </div>
      </div>
      <div className="card flow08-counter">
        <strong>Or Propose a New Time Back</strong>
        <div className="flow08-counter-fields">
          <input className="inline-input" value={counterDate} onChange={(event) => setCounterDate(event.target.value)} aria-label="Counter date" />
          <input className="inline-input hb-mono" value={counterTime} onChange={(event) => setCounterTime(event.target.value)} aria-label="Counter time" />
        </div>
        <button
          className="btn btn-soft"
          type="button"
          onClick={() => {
            sendMessage(threadId, `Could we do ${counterDate} at ${counterTime} instead?`);
          }}
        >
          Send Counter-Proposal →
        </button>
      </div>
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
        <Link to="/profile" className="split" style={{ textDecoration: 'none', color: 'inherit' }}><span>Language & Auto-Translate</span><span className="muted">English ›</span></Link>
        <Link to="/house/print" className="split" style={{ textDecoration: 'none', color: 'inherit' }}><span>Print / Export Homebook PDF</span><span>›</span></Link>
      </div>
      <button type="button" className="card split" data-testid="settings-feedback" onClick={() => openAppFeedback()}>
        <div><strong>Send Feedback to Homebook</strong><div className="muted">Bug, voice idea, or screen context</div></div>
        <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Open</span>
      </button>
      <Link className="card split" to={MY_HOME_PATH} data-testid="open-my-home" style={{ textDecoration: 'none', color: 'inherit' }}>
        <span>My home</span>
        <span>›</span>
      </Link>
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
