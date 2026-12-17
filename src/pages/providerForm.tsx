import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { FormActions, onFormKeyDown } from '../components/FormActions';
import { PageHeader, useToast } from '../components/ui';
import { useHousehold } from '../lib/householdContext';
import { inviteProviderNow } from '../lib/homeMessages';
import { markSubmit } from '../lib/tap';
import { useStore } from '../lib/store';
import { TRADES, removeProviderCopy, tradeFromKind, type ProviderDraft } from '../lib/providers';
import type { PreferredContact, TradeId } from '../lib/types';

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
    name: existing?.name ?? '',
    company: existing?.company ?? '',
    trade: existing?.trade ?? (existing ? tradeFromKind(existing.kind) : ''),
    phone: existing?.phone ?? '',
    email: existing?.email ?? '',
    website: existing?.website ?? '',
    serviceArea: existing?.serviceArea ?? '',
    preferredContact: existing?.preferredContact ?? 'text',
    notes: existing?.notes || existing?.bio || '',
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
      <PageHeader
        kicker="People"
        title={isNew ? 'Add a provider' : `Edit ${existing?.name}`}
        lede="Name, service, and how to reach them."
        back={{ to: isNew ? '/providers' : `/providers/${spId}`, label: isNew ? 'People' : existing?.name ?? 'Provider' }}
      />
      <form
        className="card stack"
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
            navigate(`/providers/${result.id}`);
          };
          if (!demo && result.provider.email && (isNew || emailChanged)) {
            void inviteProviderNow(result.provider, false).then(finish);
            return;
          }
          finish(isNew ? 'Provider added' : 'Provider updated');
        }}
      >
        <label className="field">
          <span className="field-label">Name</span>
          <input value={draft.name} onChange={(event) => set({ name: event.target.value })} required />
        </label>
        <label className="field">
          <span className="field-label">Company</span>
          <input value={draft.company} onChange={(event) => set({ company: event.target.value })} />
        </label>
        <label className="field">
          <span className="field-label">Service</span>
          <select value={draft.trade} onChange={(event) => set({ trade: event.target.value as TradeId | '' })} required>
            <option value="">Choose a service</option>
            {TRADES.map((trade) => (
              <option key={trade.id} value={trade.id}>{trade.label}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Phone</span>
          <input value={draft.phone} inputMode="tel" onChange={(event) => set({ phone: event.target.value })} placeholder="917-555-0100" />
        </label>
        <label className="field">
          <span className="field-label">Email</span>
          <input type="email" value={draft.email} onChange={(event) => set({ email: event.target.value })} placeholder="name@company.com" />
        </label>
        <label className="field">
          <span className="field-label">Website</span>
          <input value={draft.website} onChange={(event) => set({ website: event.target.value })} placeholder="company.com" />
        </label>
        <label className="field">
          <span className="field-label">Address or service area</span>
          <input value={draft.serviceArea} onChange={(event) => set({ serviceArea: event.target.value })} placeholder="Chelsea and nearby" />
        </label>
        <label className="field">
          <span className="field-label">Preferred contact</span>
          <select value={draft.preferredContact} onChange={(event) => set({ preferredContact: event.target.value as PreferredContact })}>
            <option value="text">Text</option>
            <option value="phone">Phone</option>
            <option value="email">Email</option>
          </select>
        </label>
        <label className="field">
          <span className="field-label">Notes</span>
          <textarea value={draft.notes} onChange={(event) => set({ notes: event.target.value })} />
          <span className="faint">Only you see these notes. The provider does not.</span>
        </label>
        <FormActions label={isNew ? 'Add provider' : 'Save changes'} />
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
        <button type="button" className="btn btn-danger" onClick={() => setConfirmRemove(true)}>
          Remove provider
        </button>
      ) : null}
    </div>
  );
}
