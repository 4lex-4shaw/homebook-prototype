import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { onFormKeyDown } from '../components/FormActions';
import { PageHeader, useToast } from '../components/ui';
import { PhotoAvatar, ScreenHeader } from '../components/V3Header';
import { useHousehold } from '../lib/householdContext';
import { inviteProviderNow } from '../lib/homeMessages';
import { markSubmit } from '../lib/tap';
import { useStore } from '../lib/store';
import { TRADES, removeProviderCopy, tradeFromKind, type ProviderDraft } from '../lib/providers';
import type { TradeId } from '../lib/types';

export function ProviderFormPage() {
  const { spId = '' } = useParams();
  const isNew = !spId || spId === 'new';
  const { state, saveProvider, removeProvider } = useStore();
  const { demo } = useHousehold();
  const existing = isNew ? undefined : state.providers.find((provider) => provider.id === spId);
  const navigate = useNavigate();
  const toast = useToast();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [draft, setDraft] = useState<ProviderDraft>(() => ({
    id: existing?.id,
    name: existing?.name ?? (demo && isNew ? 'Devon Brooks' : ''),
    company: existing?.company ?? '',
    trade: existing?.trade ?? (existing ? tradeFromKind(existing.kind) : (demo && isNew ? 'tutor' : '')),
    phone: existing?.phone ?? (demo && isNew ? '(646) 555-0193' : ''),
    email: existing?.email ?? '',
    website: existing?.website ?? '',
    serviceArea: existing?.serviceArea ?? '',
    preferredContact: existing?.preferredContact ?? 'text',
    notes: existing?.notes || existing?.bio || (demo && isNew ? 'Referred by Maya. Teaches Leo (7).' : ''),
  }));

  if (!demo && state.persona === 'provider') {
    return (
      <div className="stack-lg">
        <PageHeader kicker="People" title="Only the homeowner can add someone" lede="You can read the notes and messages that were shared with you." back={{ to: '/providers', label: 'People' }} />
      </div>
    );
  }
  if (!isNew && !existing) return <PageHeader title="That provider isn’t in the file" />;

  const set = (patch: Partial<ProviderDraft>) => setDraft((current) => ({ ...current, ...patch }));

  return (
    <div className="stack-lg">
      <ScreenHeader
        title={isNew ? 'Add Service Provider' : `Edit ${existing?.name}`}
        sub={isNew ? 'Creates profile & gates Homebook' : 'Changes sync immediately'}
        backTo={isNew ? '/people' : `/providers/${spId}`}
      />
      <form
        className="stack"
        onKeyDown={onFormKeyDown}
        onSubmit={(event) => {
          event.preventDefault();
          const result = saveProvider(draft);
          if (!result.ok) {
            markSubmit(event, 'error');
            toast(result.reason);
            return;
          }
          markSubmit(event, 'success');
          const previousEmail = existing?.email ?? '';
          const emailChanged = (result.provider.email ?? '') !== previousEmail;
          const finish = (sentence: string) => {
            toast(sentence);
            navigate(isNew ? '/invite-qr' : `/providers/${result.id}`);
          };
          if (!demo && result.provider.email && (isNew || emailChanged)) {
            void inviteProviderNow(result.provider, false).then(finish);
            return;
          }
          finish(isNew ? 'Provider added' : 'Provider updated');
        }}
      >
        {isNew ? (
        <>
        <div className="person">
          <PhotoAvatar name={draft.name || 'New'} />
          <label className="field" style={{ flex: 1, minWidth: 0 }}>
            <span className="field-label">Name</span>
            <input value={draft.name} onChange={(event) => set({ name: event.target.value })} required />
          </label>
          <label className="field" style={{ flex: 1, minWidth: 0 }}>
            <span className="field-label">Trade</span>
            <select value={draft.trade} onChange={(event) => set({ trade: event.target.value as TradeId | '' })} required>
              <option value="">Choose a trade</option>
              {TRADES.map((trade) => (
                <option key={trade.id} value={trade.id}>{trade.label}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          <span className="field-label">Phone or Email</span>
          <input value={draft.phone || draft.email} onChange={(event) => {
            const value = event.target.value;
            if (value.includes('@')) set({ email: value });
            else set({ phone: value });
          }} placeholder="(646) 555-0193" />
        </label>
        </>
        ) : null}
        {isNew ? (
          <div className="cluster">
            <label className="field" style={{ flex: 1 }}>
              <span className="field-label">Billing Type</span>
              <select defaultValue="hourly"><option value="hourly">Hourly</option></select>
            </label>
            <label className="field" style={{ flex: 1 }}>
              <span className="field-label">Rate</span>
              <input defaultValue="$75.00 /hr" aria-label="Rate" />
            </label>
          </div>
        ) : (
          <>
            <div className="cluster">
              <label className="field" style={{ flex: 1 }}><span className="field-label">Trade</span><input value="Cleaner" readOnly /></label>
              <label className="field" style={{ flex: 1 }}><span className="field-label">Hourly Rate</span><input defaultValue="$48.00" aria-label="Hourly Rate" /></label>
            </div>
            <label className="field"><span className="field-label">Language</span><select defaultValue="es"><option value="es">Spanish (Auto-translate On)</option></select></label>
            <div className="card stack">
              <strong>Access & Billing Guardrails</strong>
              <div className="split"><span>Unlock door code 30m before visit</span><span className="hb-toggle" /></div>
              <div className="split"><span>Allow receipt ingestion up to $50</span><span className="hb-toggle" /></div>
              <div className="split"><span>Allow multi-session draft invoices</span><span className="hb-toggle" /></div>
            </div>
          </>
        )}
        {isNew ? (
        <div className="hb-card-sage split">
          <div>
            <strong>Auto-gated Homebook</strong>
            <div className="muted">Gates 5 Universal + 2 Tutor notes</div>
          </div>
          <Link className="hb-pill" to="/visibility">Preview</Link>
        </div>
        ) : null}
        {isNew ? (
        <label className="field">
          <span className="field-label">Private Owner Notes</span>
          <textarea value={draft.notes} onChange={(event) => set({ notes: event.target.value })} rows={2} style={{ minHeight: 56 }} />
          <span className="faint">Only you see these notes. The provider does not.</span>
        </label>
        ) : null}
        <button className="btn" type="submit">{isNew ? 'Save & Show Invite QR' : 'Save Changes'}</button>
      </form>
      {!isNew && existing && confirmRemove ? (
        <div className="notice stack">
          <p style={{ margin: 0 }}>{removeProviderCopy(existing.name)}</p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                removeProvider(existing.id);
                toast('Provider removed');
                navigate('/providers');
              }}
            >
              Remove
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmRemove(false)}>Keep</button>
          </div>
        </div>
      ) : null}
      {!isNew && existing && !confirmRemove ? (
        <Link className="btn btn-danger" to={`/providers/${existing.id}/remove`}>Remove {existing.name.split(' ')[0]} from Chelsea Apt 4B</Link>
      ) : null}
    </div>
  );
}
