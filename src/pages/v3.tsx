import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Modal, PageHeader, useToast } from '../components/ui';
import { HomeTopBar, PhotoAvatar, ScreenHeader } from '../components/V3Header';
import { ProfileHomes } from '../components/ProfileHomes';
import { useHousehold } from '../lib/householdContext';
import { useStore } from '../lib/store';
import { invoiceTotal, DEFAULT_NOTIFY_PREFS, type HouseholdMember, type NotifyMode } from '../lib/v3State';
import { ownerHandleSummary } from '../lib/ownerHandles';
import { money } from '../lib/time';
import { isListedProvider, tradeFromKind, tradeLabel } from '../lib/providers';
import { activeHomeName } from '../lib/honest';
import { CATEGORIES, kindLabel } from '../lib/types';
import { tradeSeesCategory } from '../lib/v3State';
import { MY_HOME_PATH } from '../lib/myHome';
import { readMeta, writeMeta } from '../lib/householdCache';
import { headerRoleLabel } from '../lib/roleView';
import { instructionsFor } from '../lib/homeNotes';
import { messagePath } from '../lib/inbox';
import { telHref } from '../lib/providers';
import { createLiveMagicInvite, lookupMagicInvite } from '../lib/inviteRemote';
import { helperAlreadyJoined, reusableOpenInvite } from '../lib/helperInviteStatus';
import { inviteUrl } from '../lib/magicInvite';
import { saveProviderInvoice, saveProviderProfile } from '../lib/providerRemote';
import { providerHourlyRate } from '../lib/acceptedVisits';
import { rememberOwnPayout } from '../lib/ownPayout';
import { pushSharedHomeNow } from '../lib/sharedPhoto';
import { storeMemberPhoto, usableHouseholdPhoto } from '../lib/photoUpload';
import { canRemoveHomeEntries, memberRemovalSummary } from '../lib/homeRemoval';
import { previewObjectUrl, revokePreviewUrl } from '../lib/photoConfirm';
import { capturePhoto } from '../lib/native';
import { fileToJpegBlob } from '../lib/images';
import { PhotoImg } from '../components/PhotoImg';
import { VendorPassManager } from './vendorPass';

function cash(amount: number): string {
  return amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function sessionHours(label: string): string {
  const match = label.match(/\(([\d.]+)h\)/) ?? label.match(/([\d.]+)h/);
  return match?.[1] ?? '';
}

function sessionDay(label: string): string {
  return label.split('·')[0]?.trim() || label;
}

function inviteTokenFromScan(raw: string): string {
  const text = raw.trim();
  const hash = text.includes('#/invite/') ? text.slice(text.indexOf('#/invite/') + '#/invite/'.length) : '';
  const path = text.includes('/invite/') ? text.slice(text.lastIndexOf('/invite/') + '/invite/'.length) : '';
  const token = (hash || path || text).split(/[?#]/)[0]?.trim() ?? '';
  return token.replace(/[^A-Za-z0-9_-]/g, '');
}

export function ScanInvitePage() {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('Point the camera at a Homebook invite QR, or type the invite code.');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    const Detector = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
    void navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' } }).then((media) => {
      if (stop) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = media;
      if (videoRef.current) {
        videoRef.current.srcObject = media;
        void videoRef.current.play();
      }
      if (!Detector) {
        setStatus('This browser cannot scan QR codes. Type the invite code instead.');
        return;
      }
      const detector = new Detector({ formats: ['qr_code'] });
      const tick = () => {
        if (stop || !videoRef.current) return;
        void detector.detect(videoRef.current).then((rows) => {
          const token = inviteTokenFromScan(rows[0]?.rawValue ?? '');
          if (token) navigate(`/invite/${token}`);
          else window.setTimeout(tick, 400);
        }).catch(() => window.setTimeout(tick, 800));
      };
      tick();
    }).catch(() => setStatus('Camera access was blocked. Type the invite code instead.'));
    return () => {
      stop = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [navigate]);
  return (
    <div className="scan-invite">
      <div className="scan-panel">
        <div className="scan-top">
          <Link to="/" className="scan-close">✕ Close</Link>
          <span className="hb-pill" style={{ background: '#165B33', color: '#fff' }}>Scanning Invite QR</span>
          <span aria-hidden>⚡</span>
        </div>
        <div className="scan-frame">
          <video ref={videoRef} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          <span className="scan-line" aria-hidden />
          <span>{status}</span>
        </div>
        <div className="scan-bottom">
          <p className="scan-hint">Align the Homebook QR code inside the frame</p>
          <label className="field">
            <span className="field-label">Invite code or link</span>
            <input value={code} onChange={(event) => setCode(event.target.value)} aria-label="Invite code or link" />
          </label>
          <button
            className="scan-code"
            type="button"
            onClick={() => {
              const token = inviteTokenFromScan(code);
              navigate(token ? `/invite/${token}` : '/invite');
            }}
          >
            Open invite
          </button>
        </div>
      </div>
    </div>
  );
}

export function InviteHubPage() {
  const { state } = useStore();
  const { name, demo } = useHousehold();
  if (!demo && (state.persona === 'provider' || readMeta()?.unattached)) {
    return (
      <PageHeader
        title={state.persona === 'provider' ? 'Only the homeowner can invite someone' : 'Start a home first'}
        lede={state.persona === 'provider' ? 'A provider cannot change another owner\'s providers.' : 'Add your home before inviting providers for it.'}
        back={{ to: state.persona === 'provider' ? '/sp' : '/', label: 'Today' }}
      />
    );
  }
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
            <Link className="btn btn-block" to={provider ? `/invite-qr?sp=${encodeURIComponent(provider.id)}` : '/invite-qr'}>⊞ Show QR Code (In-Person)</Link>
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
      {role === 'pass' ? <VendorPassManager /> : null}
    </div>
  );
}

export function InviteQrPage() {
  const { demo, name, address } = useHousehold();
  const { state } = useStore();
  const [params] = useSearchParams();
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const invitedId = params.get('sp') || '';
  const invited = state.providers.find((provider) => provider.id === invitedId)
    ?? state.providers.find((provider) => !provider.removedAt);
  const inviteName = invited?.name || '';
  const inviteTrade = invited ? tradeLabel(invited.trade ?? tradeFromKind(invited.kind)) : 'Provider';
  const inviteContact = invited?.email || invited?.phone || '';
  const inviteLanguage = invited?.language || 'en';
  const inviteSpId = invited?.id || '';
  const [joined, setJoined] = useState(false);
  const qrReadyKey = useRef('');
  useEffect(() => {
    let stop = false;
    void (async () => {
      try {
        if (demo) {
          setError('Open a real home to create an invite QR.');
          return;
        }
        if (!inviteSpId || !inviteContact) {
          setError('Add an email or phone for this provider, then show the QR.');
          return;
        }
        const provider = { id: inviteSpId, email: invited?.email, phone: invited?.phone };
        if (await helperAlreadyJoined(provider)) {
          if (!stop) {
            setJoined(true);
            setError('');
            setCode('');
            setQr('');
          }
          return;
        }
        const startedKey = `${inviteSpId}:${inviteContact}`;
        if (qrReadyKey.current === startedKey) return;
        const existing = reusableOpenInvite(provider);
        if (existing) {
          const remote = await lookupMagicInvite(existing.token).catch(() => existing);
          if (remote?.acceptedAt) {
            if (!stop) {
              setJoined(true);
              setError('');
            }
            return;
          }
          if (stop) return;
          setJoined(false);
          setCode(existing.token);
          const QRCode = await import('qrcode');
          const image = await QRCode.toDataURL(inviteUrl(existing.token), { width: 180, margin: 1 });
          if (!stop) {
            qrReadyKey.current = startedKey;
            setQr(image);
          }
          return;
        }
        const created = await createLiveMagicInvite({
          homeName: name || 'Home',
          address: address || '',
          helperName: inviteName,
          role: inviteTrade,
          language: inviteLanguage,
          contact: inviteContact,
          spId: inviteSpId,
        });
        if (stop) return;
        setJoined(false);
        setCode(created.invite.token);
        const QRCode = await import('qrcode');
        const image = await QRCode.toDataURL(created.url || inviteUrl(created.invite.token), { width: 180, margin: 1 });
        if (!stop) {
          qrReadyKey.current = startedKey;
          setQr(image);
        }
      } catch (caught) {
        if (!stop) setError(caught instanceof Error ? caught.message : 'Could not create the invite QR.');
      }
    })();
    return () => {
      stop = true;
    };
  }, [address, demo, inviteContact, inviteLanguage, inviteName, inviteSpId, inviteTrade, invited?.email, invited?.phone, name]);
  return (
    <div className="stack-lg v3-flow-page">
      <ScreenHeader title="Scan to Join Homebook" sub={`${name || 'Home'} · Invite link`} backTo="/invite-hub" right={<span className="hb-pill">{inviteTrade}</span>} />
      <div className="card stack qr-card">
        <div className="qr-wrap">
          {qr ? <img src={qr} alt="Invite QR" width={168} height={168} /> : <div className="skeleton" style={{ width: 168, height: 168 }} />}
          <span className="qr-mark" aria-hidden>H</span>
        </div>
        <strong>{inviteName ? `Invite for ${inviteName}` : 'Invite for this home'}</strong>
        {joined ? (
          <p className="notice" data-testid="invite-already-joined">{inviteName || 'This helper'} already joined this home.</p>
        ) : (
          <p className="muted">Scan with the phone camera or Homebook app to connect to an existing or new account.</p>
        )}
        {error ? <p className="notice">{error}</p> : null}
        {code && !joined ? <span className="hb-pill hb-mono">CODE: {code}</span> : null}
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
  const toast = useToast();
  const [language, setLanguage] = useState(() => localStorage.getItem('homebook.language') || 'en');
  const [autoTranslate, setAutoTranslate] = useState(() => localStorage.getItem('homebook.autoTranslate') !== 'false');
  const profile = state.ownerProfile;
  const members = state.householdMembers ?? [];
  const roleLabel = headerRoleLabel({ demo, persona: state.persona, meta: demo ? null : readMeta() });
  const profileRole = demo || roleLabel === 'Owner' ? 'Homeowner' : roleLabel === 'Co-Owner' ? 'Co-owner' : roleLabel;
  const profilePill = demo || roleLabel === 'Owner' ? 'Primary Owner' : profileRole;
  return (
    <div className="stack-lg v3-flow-page">
      <HomeTopBar />
      <ScreenHeader title="My Profile" sub={`${demo ? 'Homeowner · Chelsea Apt 4B' : profileRole}`} backTo="/settings" useHistoryBack right={<span className="hb-pill">Edit</span>} />
      <div className="card person profile-hero">
        <PhotoAvatar name={profile?.name || profileRole} src={profile?.photo || (demo ? `${import.meta.env.BASE_URL}avatars/alex.svg` : undefined)} emoji={demo ? '🧑🏻' : undefined} size={52} camera />
        <div>
          <strong className="profile-name">{profile?.name || profileRole}</strong>
          <div className="muted">{profile?.phone || phone || 'Add a phone'} · {profile?.email || 'Account email'}</div>
          <span className="hb-pill">{profilePill}</span>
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
      <Link to="/wallet/handles" className="card card-link split profile-row">
        <div>
          <strong>Payment Methods</strong>
          <div className="muted">{`Venmo ${ownerHandleSummary(profile).venmoLabel} · Zelle ${ownerHandleSummary(profile).zelleLabel}`}</div>
        </div>
        <span className="row-action">Edit ›</span>
      </Link>
      <section id="language-settings" className="card stack">
        <strong>Language & Auto-Translate</strong>
        <label className="field">
          <span className="field-label">Preferred language</span>
          <select
            value={language}
            onChange={(event) => {
              const next = event.target.value;
              setLanguage(next);
              localStorage.setItem('homebook.language', next);
              toast('Language preference saved');
            }}
          >
            <option value="en">English</option>
            <option value="es">Español</option>
            <option value="pt">Português</option>
            <option value="fr">Français</option>
          </select>
        </label>
        <div className="split">
          <span>Auto-translate provider messages & notes</span>
          <button
            type="button"
            role="switch"
            aria-checked={autoTranslate}
            aria-label="Auto-translate provider messages and notes"
            className={`hb-toggle${autoTranslate ? '' : ' off'}`}
            onClick={() => {
              const next = !autoTranslate;
              setAutoTranslate(next);
              localStorage.setItem('homebook.autoTranslate', String(next));
              toast(next ? 'Auto-translate enabled' : 'Auto-translate paused');
            }}
          />
        </div>
      </section>
      {demo ? null : (
        <button type="button" className="btn btn-ghost" onClick={() => replaceState({ ...state, ownerProfile: { ...(profile ?? { name: '', phone: '', email: '', venmo: '', zelle: '', nickname: '', entryNote: '' }), updatedAt: new Date().toISOString() } })}>
          Save profile
        </button>
      )}
      <ProfileHomes />
    </div>
  );
}

function memberAvatarSrc(row: HouseholdMember, demoFallback?: string): string | undefined {
  return usableHouseholdPhoto(row.photo) || demoFallback;
}

export function HouseholdPage() {
  const { state, replaceState, removeHouseholdMember } = useStore();
  const toast = useToast();
  const stateRef = useRef(state);
  stateRef.current = state;
  const previewRef = useRef('');
  const canRemove = canRemoveHomeEntries(state.persona);
  const [confirmMemberId, setConfirmMemberId] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [detail, setDetail] = useState('');
  const [kind, setKind] = useState<HouseholdMember['kind']>('child');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const members = state.householdMembers ?? [];
  const kids = members.filter((row) => row.kind !== 'pet');
  const pets = members.filter((row) => row.kind === 'pet');
  const kidEmoji = (row: HouseholdMember) => row.id === 'mem-maya' || row.name.startsWith('Maya') ? '👧🏻' : '👦🏻';
  useEffect(() => () => revokePreviewUrl(previewRef.current), []);
  const resetAddForm = () => {
    revokePreviewUrl(previewRef.current);
    previewRef.current = '';
    setName('');
    setDetail('');
    setPhotoFile(null);
    setPhotoPreview('');
    setError('');
    setSaving(false);
    setAdding(false);
  };
  const choosePhoto = (file: File | undefined) => {
    if (!file) return;
    revokePreviewUrl(previewRef.current);
    const preview = previewObjectUrl(file);
    previewRef.current = preview;
    setPhotoFile(file);
    setPhotoPreview(preview);
    setError('');
  };
  return (
    <div className="stack-lg v3-flow-page">
      <ScreenHeader title="Household Members" sub="Profile › Household Members" backTo="/profile" useHistoryBack right={canRemove ? <button type="button" className="hb-pill hb-pill-on" onClick={() => setAdding(true)}>+ Add</button> : null} />
      <p className="section-kicker">CHILDREN & FAMILY</p>
      <div className="card stack member-card">
        {kids.map((row, index) => (
          <div key={row.id} className={`split member-line${index ? ' lined' : ''}`}>
            <div className="person">
              <PhotoAvatar name={row.name} tone={row.name.startsWith('Maya') ? 'pink' : 'warn'} src={memberAvatarSrc(row, row.name.startsWith('Maya') ? `${import.meta.env.BASE_URL}avatars/maya.svg` : row.name.startsWith('Leo') ? `${import.meta.env.BASE_URL}avatars/leo.svg` : undefined)} emoji={kidEmoji(row)} size={40} />
              <div>
                <strong>{row.name}{row.age ? ` · Age ${row.age}` : ''}</strong>
                <div className="muted">{row.detail}</div>
              </div>
            </div>
            <div className="cluster">
              <Link className="hb-pill" to={`/photo?member=${row.id}`}>📷 Edit</Link>
              {canRemove ? (
                <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirmMemberId(row.id)}>
                  Remove
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <p className="section-kicker">PETS</p>
      {pets.map((row) => (
        <div key={row.id} className="hb-card-sage split member-line">
          <div className="person">
            <PhotoAvatar name={row.name} tone="plain" src={memberAvatarSrc(row, row.id === 'mem-miso' || row.name === 'Miso' ? `${import.meta.env.BASE_URL}avatars/miso.svg` : undefined)} emoji="🐕" size={40} />
            <div>
              <strong>{row.name}</strong>
              <div>{row.detail || 'Pet'}</div>
            </div>
          </div>
          <div className="pet-member-actions">
            <Link className="hb-pill" to={`/photo?member=${row.id}`}>📷 Edit</Link>
            <Link className="pet-notes" to="/house?room=pets"><span>{state.items.filter((item) => item.category === 'pets').length}</span><span>Notes</span></Link>
            {canRemove ? (
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirmMemberId(row.id)}>
                Remove
              </button>
            ) : null}
          </div>
        </div>
      ))}
      {adding ? (
        <form className="card stack" onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim() || saving) return;
          const trimmedName = name.trim();
          const trimmedDetail = detail.trim();
          const memberKind = kind;
          const file = photoFile;
          setSaving(true);
          setError('');
          void (async () => {
            try {
              const id = `mem-${Date.now()}`;
              const photo = file ? await storeMemberPhoto(file, id) : undefined;
              const current = stateRef.current;
              const nextMembers = [...(current.householdMembers ?? []), { id, kind: memberKind, name: trimmedName, detail: trimmedDetail, photo, updatedAt: new Date().toISOString() }];
              const next = { ...current, householdMembers: nextMembers };
              replaceState(next);
              void pushSharedHomeNow(next).catch(() => undefined);
              toast(photo ? 'Member saved with photo' : 'Member saved');
              resetAddForm();
            } catch (caught) {
              setSaving(false);
              setError(caught instanceof Error ? caught.message : 'Could not save that photo.');
            }
          })();
        }}>
          <label className="member-photo-pick">
            {photoPreview ? <img className="member-photo-preview" src={photoPreview} alt="Member photo preview" data-testid="member-photo-preview" /> : <span className="member-photo-preview-fallback" aria-hidden>📷</span>}
            <span>
              <strong>{photoPreview ? 'Photo ready' : 'Take a photo'}</strong>
              <div className="muted">Optional. Saved with this person.</div>
            </span>
            <input
              type="file"
              accept="image/*"
              hidden
              data-testid="member-add-photo"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                choosePhoto(file);
              }}
            />
          </label>
          <label className="field"><span className="field-label">Name</span><input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="field"><span className="field-label">Details</span><input value={detail} onChange={(event) => setDetail(event.target.value)} placeholder={kind === 'pet' ? 'Breed, age, care notes' : 'Age or care notes'} /></label>
          <label className="field"><span className="field-label">Type</span>
            <select value={kind} onChange={(event) => setKind(event.target.value as HouseholdMember['kind'])}>
              <option value="child">Child</option>
              <option value="family">Family member</option>
              <option value="pet">Pet</option>
            </select>
          </label>
          {error ? <p className="notice">{error}</p> : null}
          <button className="btn" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save member'}</button>
        </form>
      ) : null}
      {canRemove ? (
        <div className="v3-bottom-cta">
          <button className="btn btn-soft btn-block" type="button" onClick={() => setAdding(true)}>+ Add Child, Family Member, or Pet</button>
        </div>
      ) : null}
      {confirmMemberId ? (
        <Modal title="Remove member" onClose={() => setConfirmMemberId('')}>
          <h2>Remove this household member?</h2>
          <p className="muted">{memberRemovalSummary(members.find((row) => row.id === confirmMemberId)?.name || 'this person')}</p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                const name = members.find((row) => row.id === confirmMemberId)?.name || 'Member';
                if (!removeHouseholdMember(confirmMemberId)) {
                  toast('Could not save on this device.');
                  return;
                }
                void pushSharedHomeNow({
                  ...stateRef.current,
                  householdMembers: (stateRef.current.householdMembers ?? []).filter((row) => row.id !== confirmMemberId),
                }).catch(() => undefined);
                setConfirmMemberId('');
                toast(`${name} removed`);
              }}
            >
              Remove member
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmMemberId('')}>Keep them</button>
          </div>
        </Modal>
      ) : null}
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
      <ScreenHeader title="Home Profile" sub={`${nickname || name || 'Home'} · Primary Home`} backTo="/profile" right={<button type="button" className="hb-pill hb-pill-on" onClick={() => {
        const now = new Date().toISOString();
        replaceState({
          ...state,
          ownerProfile: {
            ...(profile ?? { name: '', phone: '', email: '', venmo: '', zelle: '', nickname: '', entryNote: '' }),
            nickname,
            entryNote: entry,
            updatedAt: now,
          },
        });
        setProfile(nickname || name, address, phone);
        const meta = readMeta();
        if (meta) writeMeta({ ...meta, name: nickname || meta.name, profileUpdatedAt: now });
        void pushSharedHomeNow({
          ...state,
          ownerProfile: {
            ...(profile ?? { name: '', phone: '', email: '', venmo: '', zelle: '', nickname: '', entryNote: '' }),
            nickname,
            entryNote: entry,
            updatedAt: now,
          },
        }).catch(() => undefined);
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
          <div className="muted">Manage co-owners for this home</div>
        </div>
        <span className="hb-pill">Manage ›</span>
      </Link>
    </div>
  );
}

export function PhotoPickerPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const memberId = params.get('member') ?? '';
  const { state, replaceState } = useStore();
  const stateRef = useRef(state);
  stateRef.current = state;
  const previewRef = useRef('');
  const member = (state.householdMembers ?? []).find((row) => row.id === memberId);
  const existingPhoto = usableHouseholdPhoto(member?.photo);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => revokePreviewUrl(previewRef.current), []);
  const choosePhoto = (file: File | undefined) => {
    if (!file) return;
    revokePreviewUrl(previewRef.current);
    const preview = previewObjectUrl(file);
    previewRef.current = preview;
    setPhotoFile(file);
    setPhotoPreview(preview);
    setError('');
  };
  const savePhoto = () => {
    if (!member) {
      setError('Choose a household member first.');
      return;
    }
    if (!photoFile) {
      setError('Take a photo first.');
      return;
    }
    setSaving(true);
    setError('');
    void storeMemberPhoto(photoFile, member.id).then((photo) => {
      const current = stateRef.current;
      const next = {
        ...current,
        householdMembers: (current.householdMembers ?? []).map((row) => row.id === member.id ? { ...row, photo, updatedAt: new Date().toISOString() } : row),
      };
      replaceState(next);
      void pushSharedHomeNow(next).catch(() => undefined);
      toast('Photo saved');
      navigate('/household');
    }).catch((caught: unknown) => {
      setSaving(false);
      setError(caught instanceof Error ? caught.message : 'Could not save that photo.');
    });
  };
  return (
    <div className="stack-lg v3-flow-page">
      <ScreenHeader title="Update Photo" sub={member ? `${member.name} · Household` : 'Household photo'} backTo="/household" />
      <div className="photo-crop-stage">
        <div className="photo-crop-circle" aria-label={member?.name || 'Household photo'}>
          {photoPreview ? (
            <img src={photoPreview} alt="" data-testid="member-photo-picker-preview" />
          ) : existingPhoto ? (
            <PhotoImg src={existingPhoto} alt="" />
          ) : (
            member?.name?.slice(0, 1) || 'H'
          )}
        </div>
        <span className="hb-pill hb-pill-dark crop-hint">{photoPreview ? 'Photo ready to save' : 'Pinch to crop circle'}</span>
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
      {error ? <p className="notice">{error}</p> : null}
      <div className="v3-bottom-cta photo-actions">
        <label className="btn btn-ghost">
          📷 Camera
          <input
            type="file"
            accept="image/*"
            hidden
            data-testid="member-photo-picker"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              choosePhoto(file);
            }}
          />
        </label>
        <button
          className="btn"
          type="button"
          disabled={saving}
          onClick={savePhoto}
        >
          {saving ? 'Saving…' : 'Save Photo ✓'}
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
  const handles = ownerHandleSummary(profile);
  const dueCount = invoices.length;
  return (
    <div className="v3-flow wallet-hub">
      <HomeTopBar />
      <div className="hb-card-forest wallet-spend">
        <div className="split">
          <span className="wallet-kicker">{demo ? 'DECEMBER TRACKED SPEND' : 'TRACKED SPEND'}</span>
          <span className="hb-pill" style={{ background: '#fff', color: '#0E3B23' }}>0% Fee</span>
        </div>
        <div className="wallet-amount hb-mono">{cash(spend)}</div>
        <div className="wallet-methods">My Methods: Venmo {handles.venmoLabel} · Zelle {handles.zelleLabel}</div>
      </div>
      <p className="wallet-section">INVOICES TO PAY ({dueCount})</p>
      {invoices.length === 0 ? <p className="empty">All caught up — no invoices due.</p> : null}
      {invoices.map((invoice, index) => {
        const provider = state.providers.find((row) => row.id === invoice.spId);
        const receipt = invoice.lines.find((line) => line.kind === 'receipt');
        const cancelFee = invoice.lines.find((line) => line.kind === 'cancel_fee');
        const visits = invoice.lines.filter((line) => line.kind === 'session').length;
        const title = cancelFee && visits === 0
          ? `${provider?.name ?? 'Provider'} · Cancel Fee`
          : `${provider?.name ?? 'Provider'} · ${visits} ${visits === 1 ? 'Visit' : 'Visits'}`;
        const sub = cancelFee && visits === 0
          ? 'Late cancel · Zelle ready'
          : receipt
            ? `Incl. ${cash(receipt.amount)} receipt · Venmo ready`
            : invoice.status === 'draft'
              ? 'Held in draft'
              : 'Ready to pay';
        return (
          <Link key={invoice.id} to={`/invoice/${invoice.id}`} className={`card card-link wallet-due${index === 0 ? ' is-primary' : ''}`}>
            <div>
              <strong>{title}</strong>
              <div className="muted">{sub}</div>
            </div>
            <span className="hb-pill wallet-pay">Pay {cash(invoiceTotal(invoice))}</span>
          </Link>
        );
      })}
      <Link to="/wallet/handles" className="card card-link wallet-due" data-testid="wallet-handles-link">
        <div>
          <strong>Saved Payment Handles</strong>
          <div className="muted">Venmo {handles.venmoLabel} · Zelle {handles.zelleLabel}</div>
        </div>
        <span className="wallet-edit">{handles.venmo || handles.zelle ? 'Edit ›' : 'Add ›'}</span>
      </Link>
    </div>
  );
}

function visitHours(visit: { checkedInAt?: string; checkedOutAt?: string; start: string; end: string }): number {
  const start = visit.checkedInAt || visit.start;
  const end = visit.checkedOutAt || visit.end;
  return Math.max(0.25, (+new Date(end) - +new Date(start)) / 3600000);
}

function ensureDraftInvoice(state: ReturnType<typeof useStore>['state'], visitId?: string) {
  const provider = state.providers.find((row) => row.id === state.activeSpId);
  const visit = (visitId ? state.visits.find((row) => row.id === visitId) : undefined)
    ?? [...state.visits].reverse().find((row) => row.spId === state.activeSpId && row.checkedOutAt);
  const invoices = state.invoices ?? [];
  const locked = visit
    ? invoices.find((row) => row.spId === state.activeSpId && row.status !== 'draft' && row.lines.some((line) => line.visitId === visit.id))
    : undefined;
  if (locked) return { invoice: locked, visit: visit ?? null, provider: provider ?? null };
  const existing = invoices.find((row) => row.spId === state.activeSpId && row.status === 'draft');
  if (!provider || !visit) return { invoice: existing ?? null, visit: visit ?? null, provider: provider ?? null };
  const hours = visitHours(visit);
  const amount = Math.round((providerHourlyRate(provider, state.visits) || visit.amount || 0) * hours * 100) / 100;
  const line = {
    id: `ln-${visit.id}`,
    kind: 'session' as const,
    label: `${new Date(visit.start).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${hours.toFixed(2)}h`,
    amount,
    visitId: visit.id,
  };
  if (existing) {
    if (existing.lines.some((row) => row.visitId === visit.id)) {
      const current = existing.lines.find((row) => row.visitId === visit.id && row.kind === 'session');
      if (current?.amount === amount) return { invoice: existing, visit, provider };
      const lines = existing.lines.map((row) => (row.visitId === visit.id && row.kind === 'session' ? { ...row, amount, label: line.label } : row));
      return { invoice: { ...existing, lines, venmo: provider.venmo, zelle: provider.zelle, updatedAt: new Date().toISOString() }, visit, provider };
    }
    return {
      invoice: { ...existing, lines: [...existing.lines, line], venmo: provider.venmo, zelle: provider.zelle, updatedAt: new Date().toISOString() },
      visit,
      provider,
    };
  }
  return {
    invoice: {
      id: `inv-${visit.id}`,
      spId: provider.id,
      status: 'draft' as const,
      lines: [line],
      venmo: provider.venmo,
      zelle: provider.zelle,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    visit,
    provider,
  };
}

export function ClockOutInvoicePage() {
  const { state, replaceState } = useStore();
  const { name } = useHousehold();
  const built = ensureDraftInvoice(state);
  const invoice = built.invoice;
  const visit = built.visit;
  const hours = visit ? visitHours(visit) : 0;
  const amount = invoice?.lines.find((line) => line.visitId === visit?.id)?.amount ?? 0;
  useEffect(() => {
    if (!invoice) return;
    if (invoice.status !== 'draft') return;
    if ((state.invoices ?? []).some((row) => row.id === invoice.id && row.status !== 'draft')) return;
    if ((state.invoices ?? []).some((row) => row.id === invoice.id && row.lines.length === invoice.lines.length && invoiceTotal(row) === invoiceTotal(invoice))) return;
    const next = { ...state, invoices: [...(state.invoices ?? []).filter((row) => row.id !== invoice.id), invoice] };
    replaceState(next);
    void saveProviderInvoice(invoice as unknown as Record<string, unknown>).catch(() => undefined);
  }, [invoice, replaceState, state]);
  if (!visit || !invoice) {
    return (
      <div className="v3-flow clock-out-flow">
        <PageHeader title="No completed visit" />
        <p className="muted">Check out of a visit to build an invoice from the real clock times.</p>
        <Link className="btn" to="/sp">Back to Today</Link>
      </div>
    );
  }
  return (
    <div className="v3-flow clock-out-flow">
      <div className="hb-card-forest clock-out-hero">
        <span className="hb-pill clock-out-pill">Clocked Out ✓</span>
        <div className="clock-out-title">{name || 'Home'} Complete</div>
        <div className="clock-out-meta hb-mono">{hours.toFixed(2)}h × {cash(providerHourlyRate(built.provider ?? undefined, state.visits) || visit.amount || 0)}/hr</div>
      </div>
      <div className="card split clock-labor">
        <div>
          <strong>Session Labor Calculated</strong>
          <div className="muted">From this visit’s clock-in and clock-out</div>
        </div>
        <strong className="hb-mono clock-labor-amt">{cash(amount)}</strong>
      </div>
      <div className="hb-card-sage clock-draft">
        <div className="clock-draft-title">Open draft for {name || 'this home'}</div>
        <p>This draft holds the visits you have checked out. Push it when you are ready.</p>
        <Link className="btn btn-block" to="/invoice-draft">Add to draft invoice →</Link>
      </div>
      <div className="v3-flow-cta">
        <Link className="btn btn-ghost btn-block" to="/invoice-push">Send this invoice ({cash(invoiceTotal(invoice))})</Link>
      </div>
    </div>
  );
}

function openInvoice(state: ReturnType<typeof useStore>['state']) {
  const invoices = state.invoices ?? [];
  return invoices.find((row) => row.status === 'draft' && (!state.activeSpId || row.spId === state.activeSpId))
    ?? invoices.find((row) => row.status === 'draft')
    ?? invoices[0];
}

export function DraftInvoicePage() {
  const { state } = useStore();
  const invoice = openInvoice(state);
  if (!invoice) return <PageHeader title="No draft invoice" />;
  const sessions = invoice.lines.filter((line) => line.kind === 'session');
  const receipts = invoice.lines.filter((line) => line.kind === 'receipt');
  const sessionTotal = sessions.reduce((sum, line) => sum + line.amount, 0);
  return (
    <div className="v3-flow draft-invoice">
      <ScreenHeader title={`Draft Invoice #${invoice.id}`} sub="Held in draft (not sent)" backTo="/sp/payments" right={<span className="hb-pill hb-pill-warn">DRAFT</span>} />
      <div className="card stack draft-sessions">
        <p className="kicker">ACCUMULATED SESSIONS ({sessions.length} VISITS)</p>
        {sessions.map((line, index) => (
          <div key={line.id} className={`split${index ? ' draft-line' : ''}`}>
            <span>{line.label}</span>
            <strong className="hb-mono">{cash(line.amount)}</strong>
          </div>
        ))}
      </div>
      <div className="hb-card-sage draft-receipts">
        <div className="split">
          <div>
            <strong>Reimbursable Receipts</strong>
            <div className="draft-receipt-copy">Ingest supply receipts into this draft</div>
          </div>
          <Link to="/receipt-scan" className="hb-pill draft-scan">📷 Scan</Link>
        </div>
        {receipts.length ? (
          <div className="draft-receipt-lines">
            {receipts.map((line) => (
              <div key={line.id} className="draft-receipt-card">
                <div className="draft-receipt-row">
                  <span className="draft-receipt-thumb" aria-hidden>
                    <span>Rcpt</span>
                  </span>
                  <div>
                    <strong>{line.label}</strong>
                    <div className="muted">Receipt attached</div>
                  </div>
                  <strong className="hb-mono">{cash(line.amount)}</strong>
                </div>
                null
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <div className="card split">
        <strong>Draft Subtotal ({sessions.length} visits)</strong>
        <strong className="hb-mono draft-subtotal">{cash(sessionTotal)}</strong>
      </div>
      <div className="v3-flow-cta draft-actions">
        <Link className="btn btn-ghost" to="/sp/payments">Keep in Draft</Link>
        <Link className="btn" to="/invoice-push">Push Invoice →</Link>
      </div>
    </div>
  );
}

export function ReceiptScanPage() {
  const { state, replaceState } = useStore();
  const navigate = useNavigate();
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [photo, setPhoto] = useState('');
  const [error, setError] = useState('');
  const invoice = (state.invoices ?? []).find((row) => row.spId === state.activeSpId && row.status === 'draft') ?? (state.invoices ?? [])[0];
  const ingest = () => {
    const value = Number(amount);
    if (!invoice) {
      setError('Create a draft invoice from a checked-out visit first.');
      return;
    }
    if (!label.trim() || !Number.isFinite(value) || value <= 0) {
      setError('Add the store name and the receipt total.');
      return;
    }
    const nextInvoice = {
      ...invoice,
      lines: [...invoice.lines, { id: `ln-receipt-${Date.now()}`, kind: 'receipt' as const, label: label.trim(), amount: value }],
      updatedAt: new Date().toISOString(),
    };
    replaceState({
      ...state,
      invoices: (state.invoices ?? []).map((row) => row.id === invoice.id ? nextInvoice : row),
    });
    void saveProviderInvoice(nextInvoice as unknown as Record<string, unknown>).catch(() => undefined);
    navigate('/invoice-draft');
  };
  return (
    <div className="receipt-scan">
      <div className="receipt-scan-bar">
        <Link to="/invoice-draft" className="receipt-scan-link">✕ Cancel</Link>
        <span className="hb-pill receipt-ocr">Receipt</span>
        <button type="button" className="receipt-scan-link" onClick={() => {
          void capturePhoto().then(async (captured) => {
            if (!captured) return;
            const jpeg = await fileToJpegBlob(captured.blob);
            setPhoto(URL.createObjectURL(jpeg));
          }).catch(() => setError('Could not read that photo.'));
        }}>Photo</button>
      </div>
      <div className="receipt-stage">
        {photo ? <img src={photo} alt="Receipt" /> : <p className="muted">Take a photo of the receipt, then enter the store and total. Homebook does not invent receipt lines.</p>}
      </div>
      <div className="receipt-scan-foot stack">
        <label className="field"><span className="field-label">Store or item</span><input value={label} onChange={(event) => setLabel(event.target.value)} /></label>
        <label className="field"><span className="field-label">Total</span><input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" /></label>
        {error ? <p className="notice">{error}</p> : null}
        <button className="btn btn-block" type="button" onClick={ingest}>Add receipt to draft invoice</button>
      </div>
    </div>
  );
}

export function PayoutGatePage() {
  const { state, replaceState } = useStore();
  const navigate = useNavigate();
  const provider = state.providers.find((row) => row.id === (state.activeSpId || 'sp-maria')) ?? state.providers.find((row) => row.id === 'sp-maria');
  const { demo } = useHousehold();
  const invoice = (state.invoices ?? [])[0];
  const [venmo, setVenmo] = useState(demo ? 'maria-clean' : provider?.venmo ?? '');
  const [zelle, setZelle] = useState(demo ? '' : provider?.zelle ?? '');
  const valid = /^@?[a-z0-9._-]{3,}$/i.test(venmo.trim());
  return (
    <div className="v3-flow payout-gate">
      <ScreenHeader title="Add How You Get Paid" sub={`Required before pushing Invoice #${invoice?.id ?? ''}`} backTo="/invoice-draft" right={<span className="hb-pill hb-pill-warn">Missing</span>} />
      <div className="payout-warn">
        <strong>No Venmo or Zelle on your profile yet.</strong> Add at least one below so the homeowner can pay your {invoice ? cash(invoiceTotal(invoice)) : ''} invoice.
      </div>
      <div className="card payout-fields">
        <label className="field">
          <span className="field-label">Venmo Handle</span>
          <span className="hb-input payout-input">
            <input className="hb-mono" value={venmo.startsWith('@') ? venmo : venmo ? `@${venmo}` : ''} onChange={(e) => setVenmo(e.target.value.replace(/^@/, ''))} aria-label="Venmo Handle" />
            {valid ? <span className="hb-pill">✓ Valid</span> : null}
          </span>
        </label>
        <label className="field">
          <span className="field-label">Zelle Email or Phone (Optional)</span>
          <span className="hb-input payout-input">
            <input value={zelle} onChange={(e) => setZelle(e.target.value)} placeholder="Email or phone" aria-label="Zelle Email or Phone" />
          </span>
        </label>
      </div>
      <div className="hb-card-sage payout-save-note">✓ We’ll also save this to your Provider Profile for all future invoices.</div>
      <div className="v3-flow-cta">
        <button className="btn btn-block" type="button" onClick={() => {
          if (provider) {
            replaceState({ ...state, providers: state.providers.map((row) => row.id === provider.id ? { ...row, venmo, zelle: zelle || row.zelle } : row) });
          }
          navigate('/invoice-push');
        }}>Save Payout Info & Review Invoice →</button>
      </div>
    </div>
  );
}

export function PushInvoicePage() {
  const { state, replaceState } = useStore();
  const navigate = useNavigate();
  const invoice = openInvoice(state);
  if (!invoice) return <PageHeader title="No invoice" />;
  const total = invoiceTotal(invoice);
  return (
    <div className="v3-flow push-invoice">
      <ScreenHeader title="Ready to Push Invoice" sub={`Invoice #${invoice.id}`} backTo="/invoice-draft" />
      <div className="card stack push-lines">
        {invoice.lines.map((line) => (
          <div key={line.id} className="split"><span>{line.label}</span><strong className="hb-mono">{cash(line.amount)}</strong></div>
        ))}
        <div className="split push-total"><strong>Total Due</strong><strong className="hb-mono">{cash(total)}</strong></div>
      </div>
      <div className="hb-card-sage split">
        <div>
          <div className="push-dest-label">Payment Destination</div>
          <div className="hb-mono">{invoice.venmo ? `Venmo @${invoice.venmo.replace(/^@/, '')}` : invoice.zelle || 'Add a payout handle'}</div>
        </div>
        <span className="hb-pill push-ready">Ready ✓</span>
      </div>
      <p className="push-note">The homeowner sees this invoice after it syncs.</p>
      <div className="v3-flow-cta">
        <button className="btn btn-block" type="button" onClick={() => {
          const sent = { ...invoice, status: 'sent' as const, updatedAt: new Date().toISOString() };
          replaceState({ ...state, invoices: (state.invoices ?? []).map((row) => row.id === invoice.id ? sent : row) });
          void saveProviderInvoice(sent as unknown as Record<string, unknown>).catch(() => undefined);
          navigate(`/invoice/${invoice.id}`);
        }}>
          Push Invoice ({cash(total)}) to Homeowner →
        </button>
      </div>
    </div>
  );
}

export function CancelFeePage() {
  const { state } = useStore();
  const fees = [
    { id: '25', label: '$25', bill: '$25' },
    { id: '45', label: '$45 (1 hr)', bill: '$45' },
    { id: 'half', label: '50% ($67.50)', bill: '$67.50' },
    { id: 'custom', label: 'Custom', bill: '$45' },
  ] as const;
  const [feeId, setFeeId] = useState<(typeof fees)[number]['id']>('45');
  const selected = fees.find((fee) => fee.id === feeId) ?? fees[1];
  if (state.persona === 'customer') {
    return (
      <div className="stack-lg">
        <ScreenHeader title="Provider Billing Tool" sub="Only providers can bill a cancellation fee" backTo="/wallet" />
        <div className="card stack">
          <p className="muted" style={{ margin: 0 }}>
            To review or pay a cancellation fee invoice, open it directly from your Wallet.
          </p>
          <Link className="btn" to="/wallet">Back to Wallet</Link>
        </div>
      </div>
    );
  }
  return (
    <div className="flow08-page">
      <ScreenHeader title="Visit cancelled" sub="Choose whether to bill a cancellation fee" backTo="/sp" right={<span className="hb-pill hb-pill-dark">Provider</span>} />
      <div className="card flow08-cancel-note">
        <strong>Cancelled with 14h notice</strong>
        <p>The homeowner cancelled this visit. You can waive the fee or add a cancellation charge.</p>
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
        <Link className="btn btn-soft flow08-soft-btn" to="/messages">💬 Offer a new time</Link>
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
  const venmo = invoice.venmo || provider.venmo || '';
  const zelle = invoice.zelle || provider.zelle || '';
  return (
    <div className="v3-flow pay-handoff-page">
      <ScreenHeader title={`Pay ${provider.name}`} sub={`Invoice #${invoice.id}`} backTo={`/invoice/${invoice.id}`} />
      <div className="card pay-amount">
        <div className="pay-amount-kicker">AMOUNT DUE</div>
        <div className="pay-amount-value hb-mono">{cash(total)}</div>
        <div className="muted">Memo: Homebook #{invoice.id}</div>
      </div>
      <div className="hb-card-sage pay-venmo">
        <div className="split"><strong>Venmo</strong><span className="hb-mono pay-handle">@{venmo}</span></div>
        <button className="btn btn-block" type="button" onClick={() => replaceState({ ...state, invoices: (state.invoices ?? []).map((row) => row.id === invoice.id ? { ...row, status: 'paid' } : row) })}>
          Open Venmo Pre-Filled ({cash(total)}) ↗
        </button>
      </div>
      <div className="card pay-zelle">
        <div className="split"><strong>Zelle</strong><span className="hb-mono">{zelle}</span></div>
        <button className="btn btn-ghost btn-block" type="button" onClick={() => { void navigator.clipboard?.writeText(zelle); }}>
          ⧉ Copy Zelle & Amount ({cash(total)})
        </button>
      </div>
      <div className="v3-flow-cta">
        <button className="btn btn-soft btn-block" type="button" onClick={() => {
          replaceState({ ...state, invoices: (state.invoices ?? []).map((row) => row.id === invoice.id ? { ...row, status: 'paid' } : row) });
          navigate(`/invoice/${invoice.id}/paid`);
        }}>
          ✓ I Sent Payment (Notify Maria & Sarah)
        </button>
      </div>
    </div>
  );
}

export function PaidInvoicePage() {
  const { id = '' } = useParams();
  const { state } = useStore();
  const invoice = (state.invoices ?? []).find((row) => row.id === id);
  const total = invoice ? invoiceTotal(invoice) : 0;
  return (
    <div className="v3-flow paid-invoice">
      <div className="hb-card-forest paid-hero">
        <div className="paid-check" aria-hidden>✓</div>
        <div className="paid-title">Invoice Paid & Confirmed</div>
        <div className="paid-amount hb-mono">{cash(total)}</div>
        <div className="paid-meta">{invoice?.paidBy ? `Paid by ${invoice.paidBy}` : 'Marked paid'}{invoice?.paidMethod ? ` · ${invoice.paidMethod}` : ''}</div>
      </div>
      <div className="card stack paid-ledger">
        <div className="split"><span className="muted">Invoice</span><strong className="hb-mono">#{invoice?.id ?? id}</strong></div>
        <div className="split"><span className="muted">Covered</span><span>{invoice?.lines.length ?? 0} lines</span></div>
        <div className="split"><span className="muted">Shared With</span><span>This home and the provider</span></div>
      </div>
      <div className="v3-flow-cta paid-actions">
        <button className="btn btn-soft btn-block" type="button">Download PDF Summary</button>
        <Link className="btn btn-ghost btn-block" to="/wallet">Back to Wallet</Link>
      </div>
    </div>
  );
}

export function InvoicePage() {
  const { id = '' } = useParams();
  const { state } = useStore();
  const invoice = (state.invoices ?? []).find((row) => row.id === id);
  const provider = state.providers.find((row) => row.id === invoice?.spId);
  if (!invoice || !provider) return <PageHeader title="Invoice not found" />;
  const total = invoiceTotal(invoice);
  if (invoice.status === 'paid' || invoice.status === 'confirmed') {
    return <PaidInvoicePage />;
  }
  const sessions = invoice.lines.filter((line) => line.kind === 'session');
  const receipts = invoice.lines.filter((line) => line.kind === 'receipt');
  const cancelFees = invoice.lines.filter((line) => line.kind === 'cancel_fee');
  const firstName = provider.name.split(' ')[0] || provider.name;
  const venmo = invoice.venmo || provider.venmo || '';
  const zelle = invoice.zelle || provider.zelle || '';
  const subParts = [
    `#${invoice.id}`,
    sessions.length ? `${sessions.length} ${sessions.length === 1 ? 'visit' : 'visits'}` : '',
    receipts.length ? `${receipts.length} ${receipts.length === 1 ? 'receipt' : 'receipts'}` : '',
    cancelFees.length ? 'Cancellation fee' : '',
  ].filter(Boolean).join(' · ');
  return (
    <div className="v3-flow owner-invoice">
      <ScreenHeader title={`Invoice from ${firstName}`} sub={subParts} backTo="/wallet" right={<span className="hb-pill hb-pill-warn">Due</span>} />
      <div className="card stack owner-sessions">
        <p className="kicker">{cancelFees.length && sessions.length === 0 ? 'CANCELLATION FEE' : 'VERIFIED SESSIONS'}</p>
        {sessions.map((line) => (
          <div key={line.id} className="split">
            <span>{sessionDay(line.label)} · {sessionHours(line.label)}h (Clocked ✓)</span>
            <strong className="hb-mono">{cash(line.amount)}</strong>
          </div>
        ))}
        {cancelFees.map((line) => (
          <div key={line.id} className="split">
            <span>{line.label}</span>
            <strong className="hb-mono">{cash(line.amount)}</strong>
          </div>
        ))}
        {receipts.map((line) => (
          <div key={line.id} className="split draft-line">
            <span>🧾 {line.label}</span>
            <strong className="hb-mono">{cash(line.amount)}</strong>
          </div>
        ))}
        <div className="split push-total"><strong>Total Due</strong><strong className="hb-mono">{cash(total)}</strong></div>
      </div>
      <div className="v3-flow-cta owner-pay">
        <Link className="btn btn-block" to={`/invoice/${invoice.id}/pay`}>Pay {cash(total)} via Venmo (@{venmo})</Link>
        <button
          className="btn btn-soft btn-block"
          type="button"
          onClick={() => { void navigator.clipboard?.writeText(zelle); }}
        >
          Pay via Zelle (Copy {zelle})
        </button>
      </div>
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
  const hourLabel = prefs.digestHour === 18 ? '6:00 PM' : `${prefs.digestHour}:00`;
  return (
    <div className="v3-flow notify-settings">
      <ScreenHeader title="Notification Settings" sub="Choose Immediate vs. Daily Summary" backTo="/settings" />
      <div className="hb-card-sage split notify-digest">
        <div>
          <strong>Daily Summary Delivery</strong>
          <div>Bundles non-urgent alerts into 1 recap</div>
        </div>
        <span className="hb-pill notify-pill-on">{hourLabel} ▾</span>
      </div>
      <div className="card stack notify-rows">
        <div className="kicker">PER-EVENT DELIVERY MODE</div>
        {rows.map(([id, label]) => {
          const mode = prefs.events[id] ?? 'digest';
          const immediate = mode === 'immediate';
          return (
            <div key={id} className="split notify-row">
              <span>{label}</span>
              <button
                type="button"
                className={`hb-pill${immediate ? ' notify-pill-on' : ' notify-pill-off'}`}
                onClick={() => replaceState({
                  ...state,
                  notifyPrefs: {
                    ...prefs,
                    events: { ...prefs.events, [id]: cycle(mode) },
                    updatedAt: new Date().toISOString(),
                  },
                })}
              >
                {immediate ? 'Immediate ▾' : mode === 'off' ? 'Off ▾' : 'Daily 6pm ▾'}
              </button>
            </div>
          );
        })}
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
    void import('qrcode').then((QRCode) => QRCode.toDataURL(referrals?.code || 'HOMEBOOK', { width: 184, margin: 1 })).then(setQr).catch(() => undefined);
  }, [referrals?.code]);
  return (
    <div className="v3-flow referrals-page">
      <ScreenHeader title="Refer & Earn" sub="Share Homebook with friends or clients" backTo="/settings" right={<span className="hb-pill">{(referrals?.joined ?? []).length} Joined</span>} />
      <div className="hb-card-forest referral-hero">
        <div className="referral-title">Give 1 Month Free, Get $25 Reward</div>
        <div className="referral-qr-wrap">
          {qr ? <img src={qr} alt="Referral QR" width={112} height={112} /> : <div className="referral-qr-fallback">H</div>}
        </div>
        <div className="hb-pill referral-code hb-mono">{referrals?.code || 'No referral code yet'}</div>
        <p>Share with neighbors or other households. Rewards unlock after their first completed visit.</p>
      </div>
      <div className="referral-actions">
        <button className="btn" type="button" onClick={() => { void navigator.clipboard?.writeText(`${window.location.origin}${window.location.pathname}`); toast('Referral link copied'); }}>↗ Share Link</button>
        <button className="btn btn-soft" type="button" onClick={() => { void navigator.clipboard?.writeText(referrals?.code || ''); toast('Code copied'); }}>⧉ Copy Code</button>
      </div>
      <div className="card stack referral-list">
        <strong>Your Referrals</strong>
        {(referrals?.joined ?? []).map((row) => (
          <div key={row.name} className="split">
            <span>{row.name}</span>
            <span className={`hb-pill${row.status === 'pending' ? ' hb-pill-warn' : ''}`}>{row.status === 'joined' ? 'Joined ✓' : 'Pending 1st job'}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProviderProfileSelfPage() {
  const { state, replaceState } = useStore();
  const provider = state.providers.find((row) => row.id === state.activeSpId);
  const [phone, setPhone] = useState(provider?.phone ?? '');
  const [venmo, setVenmo] = useState(provider?.venmo ?? '');
  const [zelle, setZelle] = useState(provider?.zelle ?? '');
  const [email, setEmail] = useState(provider?.email ?? '');
  const [notice, setNotice] = useState('');
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!provider || dirty) return;
    setPhone(provider.phone ?? '');
    setVenmo(provider.venmo ?? '');
    setZelle(provider.zelle ?? '');
    setEmail(provider.email ?? '');
  }, [provider, dirty]);
  if (!provider) {
    return (
      <div className="stack-lg v3-flow-page">
        <HomeTopBar />
        <PageHeader title="Provider Profile" />
        <ProfileHomes />
      </div>
    );
  }
  return (
    <div className="stack-lg v3-flow-page">
      <HomeTopBar />
      <ScreenHeader title="Provider Profile" sub="Visible to homes that invite you" backTo="/sp" right={<span className="hb-pill hb-pill-dark">Provider</span>} />
      <div className="card person profile-hero">
        <PhotoAvatar name={provider.name} size={48} camera />
        <div>
          <strong className="profile-name">{provider.name}</strong>
          <div style={{ color: '#165B33', fontWeight: 600 }}>{kindLabel(provider.kind)} · {money(providerHourlyRate(provider, state.visits))}/hr</div>
          <div className="muted">Rate is set by the homeowner</div>
        </div>
      </div>
      <div className="card stack">
        <p className="section-kicker">CONTACT & PAYOUT DETAILS</p>
        <label className="pay-row"><span>Phone</span><input value={phone} onChange={(event) => { setDirty(true); setPhone(event.target.value); }} /></label>
        <label className="pay-row"><span>Email</span><input value={email} onChange={(event) => { setDirty(true); setEmail(event.target.value); }} /></label>
        <label className="pay-row"><span>Venmo Handle</span><input value={venmo} onChange={(event) => { setDirty(true); setVenmo(event.target.value); }} /></label>
        <label className="pay-row"><span>Zelle Email / Phone</span><input value={zelle} onChange={(event) => { setDirty(true); setZelle(event.target.value); }} /></label>
      </div>
      <div className="hb-card-sage split">
        <div>
          <strong>Live Calendar Rescheduling</strong>
          <div>{provider.bookable ? 'On: Clients see my open slots' : 'Off: Reschedule in chat'}</div>
        </div>
        <span className={`hb-toggle${provider.bookable ? '' : ' off'}`} />
      </div>
      {notice ? <p className="notice">{notice}</p> : null}
      <div className="v3-bottom-cta">
        <button className="btn btn-block" type="button" onClick={() => {
          replaceState({
            ...state,
            providers: state.providers.map((row) => row.id === provider.id ? { ...row, phone, venmo, zelle, email, updatedAt: new Date().toISOString() } : row),
          });
          const meta = readMeta();
          rememberOwnPayout(meta?.homeId ?? '', provider.id, { venmo, zelle });
          void saveProviderProfile({ phone, venmo, zelle, email }).then(() => {
            setDirty(false);
            setNotice('Profile saved.');
          }).catch((caught: unknown) => setNotice(caught instanceof Error ? caught.message : 'Could not save profile.'));
        }}>Save Profile Changes</button>
      </div>
      <ProfileHomes />
    </div>
  );
}

export function RemoveProviderPage() {
  const { spId = '' } = useParams();
  const { state, removeProvider } = useStore();
  const { demo, name } = useHousehold();
  const homeName = activeHomeName({ demo, name, metaName: demo ? undefined : readMeta()?.name });
  const navigate = useNavigate();
  const provider = state.providers.find((row) => row.id === spId);
  if (!provider) return <PageHeader title="Provider not found" />;
  if (state.persona === 'provider') {
    return <PageHeader title="Only the homeowner can remove someone" lede="A provider cannot change another owner's providers." back={{ to: '/sp', label: 'Today' }} />;
  }
  return (
    <div className="stack-lg">
      <ScreenHeader title={`Remove ${provider.name}?`} sub={`Remove from ${homeName}`} backTo={`/providers/${provider.id}/edit`} />
      <div className="card stack" style={{ borderColor: '#FCA5A5', background: '#FEF2F2' }}>
        <strong style={{ color: '#991B1B' }}>Immediate Access Revocation</strong>
        <p style={{ margin: 0 }}>• Door codes, Wi-Fi & Homebook notes for {homeName} vanish from {provider.name.split(' ')[0]}’s phone immediately.</p>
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
      <Link to="/referrals" className="hb-card-sage card-link split settings-refer">
        <div><strong>🎁 Refer & Earn</strong><div>Share your Homebook invite</div></div>
        <span className="settings-open">Open ›</span>
      </Link>
      <div className="card stack settings-rows">
        <Link to="/profile" className="split settings-row"><span>🧑🏻 Profile & Household Members</span><span>›</span></Link>
        <Link to="/notify-settings" className="split settings-row"><span>🔔 Notifications (Digest & Immediate)</span><span>›</span></Link>
        <Link to="/profile" className="split settings-row"><span>🌐 Language & Auto-Translate</span><span className="muted">English ›</span></Link>
        <Link to="/house/print" className="split settings-row"><span>🖨 Print / Export Homebook PDF</span><span>›</span></Link>
      </div>
      <Link to="/feedback" className="card card-link split settings-feedback" data-testid="settings-feedback">
        <div><strong>💬 Send Feedback to Homebook</strong><div className="muted">Bug, voice idea, or screen context</div></div>
        <span className="hb-pill settings-feedback-open">Open</span>
      </Link>
      <Link to={MY_HOME_PATH} data-testid="open-my-home" hidden>My home</Link>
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
          <div style={{ fontSize: 20, fontWeight: 800 }}>{money(providerHourlyRate(provider, state.visits))} / hr</div>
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
