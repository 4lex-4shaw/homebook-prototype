import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { onFormKeyDown } from '../components/FormActions';
import { PageHeader, useToast } from '../components/ui';
import { PhotoAvatar, ScreenHeader } from '../components/V3Header';
import { useHousehold } from '../lib/householdContext';
import { readMeta } from '../lib/householdCache';
import { canManageHomeProviders } from '../lib/roleView';
import { inviteProviderNow } from '../lib/homeMessages';
import { markSubmit } from '../lib/tap';
import { useStore } from '../lib/store';
import { TRADES, providerTrades, requiredProviderPhoneProblem, tradeFromKind, type ProviderDraft } from '../lib/providers';
import type { TradeId } from '../lib/types';

function parseRate(value: string): number {
  const amount = Number(value.replace(/[^0-9.]/g, ''));
  return Number.isFinite(amount) ? amount : 0;
}

export function ProviderFormPage() {
  const { spId = '' } = useParams();
  const isNew = !spId || spId === 'new';
  const { state, saveProvider } = useStore();
  const { demo } = useHousehold();
  const existing = isNew ? undefined : state.providers.find((provider) => provider.id === spId);
  const navigate = useNavigate();
  const toast = useToast();
  const photoInput = useRef<HTMLInputElement>(null);
  const [billing, setBilling] = useState<'hourly' | 'flat'>('hourly');
  const [rateText, setRateText] = useState(() => {
    if (isNew) return '';
    if (demo && existing?.id === 'sp-maria') return '45.00';
    return existing?.rate ? existing.rate.toFixed(2) : '';
  });
  const [language, setLanguage] = useState(existing?.language === 'es' || (demo && existing?.id === 'sp-maria') ? 'es' : existing?.language || 'en');
  const [unlockDoor, setUnlockDoor] = useState(true);
  const [receiptCap, setReceiptCap] = useState(true);
  const [draftInvoices, setDraftInvoices] = useState(true);
  const [phoneError, setPhoneError] = useState('');
  const [draft, setDraft] = useState<ProviderDraft>(() => ({
    id: existing?.id,
    name: existing?.name ?? '',
    company: existing?.company ?? '',
    trade: existing?.trade ?? (existing ? tradeFromKind(existing.kind) : ''),
    trades: existing ? providerTrades(existing) : [],
    phone: existing?.phone ?? '',
    email: existing?.email ?? '',
    website: existing?.website ?? '',
    serviceArea: existing?.serviceArea ?? '',
    preferredContact: existing?.preferredContact ?? 'text',
    notes: existing?.notes || existing?.bio || '',
    language: existing?.language,
    rate: existing?.rate,
    photo: existing?.photo,
  }));

  if (!canManageHomeProviders({ demo, persona: state.persona, unattached: readMeta()?.unattached })) {
    return (
      <div className="stack-lg">
        <PageHeader
          kicker="People"
          title={state.persona === 'provider' ? 'Only the homeowner can add someone' : 'Start a home first'}
          lede={state.persona === 'provider' ? 'You can read the notes and messages that were shared with you.' : 'Add your home before inviting providers for it.'}
          back={{ to: state.persona === 'provider' ? '/sp' : '/', label: state.persona === 'provider' ? 'Today' : 'Home' }}
        />
      </div>
    );
  }
  if (!isNew && !existing) return <PageHeader title="That provider isn’t in the file" />;

  const set = (patch: Partial<ProviderDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const selectedTrades = draft.trades?.length ? draft.trades : draft.trade ? [draft.trade] : [];
  const toggleTrade = (trade: TradeId) => {
    const next = selectedTrades.includes(trade)
      ? selectedTrades.filter((row) => row !== trade)
      : [...selectedTrades, trade];
    set({ trades: next, trade: next[0] ?? '' });
  };
  const gatedCopy = draft.trade === 'tutor' || (demo && isNew)
    ? 'Gets 5 Universal + 2 Tutor notes'
    : draft.trade === 'cleaner'
      ? 'Gets 5 Universal + 4 Cleaner notes'
      : draft.trade === 'dog_walker'
        ? 'Gets 5 Universal + 3 Walker notes'
        : 'Gets notes gated to this trade';

  return (
    <div className="stack-lg provider-form">
      <ScreenHeader
        title={isNew ? 'Add Service Provider' : `Edit ${existing?.name}`}
        sub={isNew ? 'Creates profile & gates Homebook' : 'Changes sync immediately'}
        backTo={isNew ? '/people' : `/providers/${spId}`}
      />
      <form
        className="stack"
        noValidate
        onKeyDown={onFormKeyDown}
        onSubmit={(event) => {
          event.preventDefault();
          if (isNew) {
            const phoneIssue = requiredProviderPhoneProblem(draft.phone);
            if (phoneIssue) {
              setPhoneError(phoneIssue);
              markSubmit(event, 'error');
              toast(phoneIssue);
              return;
            }
            setPhoneError('');
          }
          const result = saveProvider({ ...draft, rate: parseRate(rateText), language, photo: draft.photo });
          if (!result.ok) {
            markSubmit(event, 'error');
            if (isNew && /phone number/i.test(result.reason)) setPhoneError(result.reason);
            toast(result.reason);
            return;
          }
          markSubmit(event, 'success');
          const previousEmail = existing?.email ?? '';
          const emailChanged = (result.provider.email ?? '') !== previousEmail;
          const finish = (sentence: string) => {
            toast(sentence);
            navigate(isNew ? `/invite-qr?sp=${encodeURIComponent(result.id)}` : `/providers/${result.id}`);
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
            <div className="provider-identity">
              <button type="button" className="provider-photo-pick" onClick={() => photoInput.current?.click()} aria-label="Add provider photo">
                {draft.photo ? <PhotoAvatar name={draft.name || 'New'} src={draft.photo} size={52} /> : <span aria-hidden>📷</span>}
              </button>
              <input
                ref={photoInput}
                type="file"
                accept="image/*"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => set({ photo: String(reader.result || '') });
                  reader.readAsDataURL(file);
                }}
              />
              <label className="field">
                <span className="field-label">Name</span>
                <input value={draft.name} onChange={(event) => set({ name: event.target.value })} placeholder="e.g., Devon Brooks" required />
              </label>
            </div>
            <fieldset className="field provider-types" data-testid="provider-types">
              <legend className="field-label">Provider types</legend>
              <p className="muted">Gates your Notes by relevant Provider type.</p>
              <div className="cluster">
                {TRADES.map((trade) => {
                  const on = selectedTrades.includes(trade.id);
                  return (
                    <button
                      key={trade.id}
                      type="button"
                      className={`hb-pill${on ? ' hb-pill-dark' : ''}`}
                      aria-pressed={on}
                      onClick={() => toggleTrade(trade.id)}
                    >
                      {trade.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <label className="field">
              <span className="field-label">Phone number</span>
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={draft.phone}
                onChange={(event) => {
                  set({ phone: event.target.value });
                  if (phoneError) setPhoneError('');
                }}
                placeholder="(646) 555-0193"
                required
                aria-invalid={phoneError ? true : undefined}
                aria-describedby={phoneError ? 'provider-phone-error' : undefined}
                data-testid="provider-phone"
              />
            </label>
            {phoneError ? <p className="notice notice-bad" id="provider-phone-error">{phoneError}</p> : null}
            <label className="field">
              <span className="field-label">Email</span>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                value={draft.email}
                onChange={(event) => set({ email: event.target.value })}
                placeholder="name@example.com"
                data-testid="provider-email"
              />
            </label>
            <div className="provider-billing">
              <label className="field">
                <span className="field-label">Billing Type</span>
                <select value={billing} onChange={(event) => setBilling(event.target.value as 'hourly' | 'flat')}>
                  <option value="hourly">Hourly</option>
                  <option value="flat">Flat</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Rate</span>
                <span className="rate-field">
                  <span>$</span>
                  <input value={rateText} onChange={(event) => setRateText(event.target.value)} placeholder="45.00" aria-label="Rate" inputMode="decimal" />
                  <span>{billing === 'hourly' ? '/hr' : ''}</span>
                </span>
              </label>
            </div>
            <div className="hb-card-sage split">
              <div>
                <strong>Auto-gated Homebook</strong>
                <div className="muted">{gatedCopy}</div>
              </div>
              <Link className="hb-pill" to="/visibility">Preview</Link>
            </div>
            <label className="field">
              <span className="field-label">Private Owner Notes</span>
              <textarea value={draft.notes} onChange={(event) => set({ notes: event.target.value })} placeholder="Optional notes visible only to homeowners" rows={2} style={{ minHeight: 56 }} />
            </label>
          </>
        ) : (
          <>
            <div className="card stack">
              <fieldset className="field provider-types" data-testid="provider-types">
                <legend className="field-label">Provider types</legend>
                <p className="muted">Gates your Notes by relevant Provider type.</p>
                <div className="cluster">
                  {TRADES.map((trade) => {
                    const on = selectedTrades.includes(trade.id);
                    return (
                      <button
                        key={trade.id}
                        type="button"
                        className={`hb-pill${on ? ' hb-pill-dark' : ''}`}
                        aria-pressed={on}
                        onClick={() => toggleTrade(trade.id)}
                      >
                        {trade.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <label className="field">
                <span className="field-label">Hourly Rate</span>
                <span className="rate-field">
                  <span>$</span>
                  <input value={rateText} onChange={(event) => setRateText(event.target.value)} aria-label="Hourly Rate" inputMode="decimal" />
                </span>
              </label>
              <label className="field">
                <span className="field-label">Language</span>
                <select value={language} onChange={(event) => setLanguage(event.target.value)}>
                  <option value="es">Spanish (Auto-translate On)</option>
                  <option value="en">English</option>
                  <option value="pt">Portuguese (Auto-translate On)</option>
                </select>
              </label>
            </div>
            <div className="card stack">
              <strong>Access & Billing Guardrails</strong>
              <div className="split">
                <span>Unlock door code 30m before visit</span>
                <button type="button" role="switch" aria-checked={unlockDoor} aria-label="Unlock door code 30m before visit" className={`hb-toggle${unlockDoor ? '' : ' off'}`} onClick={() => setUnlockDoor((value) => !value)} />
              </div>
              <div className="split">
                <span>Allow receipt ingestion up to $50</span>
                <button type="button" role="switch" aria-checked={receiptCap} aria-label="Allow receipt ingestion up to $50" className={`hb-toggle${receiptCap ? '' : ' off'}`} onClick={() => setReceiptCap((value) => !value)} />
              </div>
              <div className="split">
                <span>Allow multi-session draft invoices</span>
                <button type="button" role="switch" aria-checked={draftInvoices} aria-label="Allow multi-session draft invoices" className={`hb-toggle${draftInvoices ? '' : ' off'}`} onClick={() => setDraftInvoices((value) => !value)} />
              </div>
            </div>
          </>
        )}
        <button className="btn" type="submit">{isNew ? 'Save & Show Invite QR' : 'Save Changes'}</button>
      </form>
      {!isNew && existing ? (
        <Link className="provider-remove-link" to={`/providers/${existing.id}/remove`}>Remove {existing.name.split(' ')[0]} from Chelsea Apt 4B</Link>
      ) : null}
    </div>
  );
}
