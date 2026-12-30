import { useMemo, useState } from 'react';
import { Avatar, Modal } from './ui';
import { applyVisibleTo, previewNotesFor, suggestVisibleTo, visibleToFromItem, type VisibleToValue } from '../lib/visibleTo';
import { allowedKindsForGroup, noteGroupForItem, providerKinds } from '../lib/noteCategories';
import { kindLabel, type KbItem, type Provider } from '../lib/types';
import { isListedProvider } from '../lib/providers';

export function VisibleToSelector({
  item,
  providers,
  items,
  onChange,
}: {
  item: KbItem;
  providers: Provider[];
  items: KbItem[];
  onChange: (next: KbItem) => void;
}) {
  const live = useMemo(() => visibleToFromItem(item, providers), [item, providers]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const listed = providers.filter((provider) => isListedProvider(provider));
  const trades = live.mode === 'everyone'
    ? 'Everyone'
    : live.mode === 'only-me'
      ? 'Only me'
      : item.audienceMode === 'auto'
        ? allowedKindsForGroup(noteGroupForItem(item)).map((kind) => kindLabel(kind)).join(', ')
        : [...new Set(listed.filter((provider) => live.providerIds.includes(provider.id)).flatMap((provider) => providerKinds(provider).map((kind) => kindLabel(kind))))].join(', ') || 'Selected providers';
  const preview = listed.find((provider) => provider.id === previewId) ?? null;

  const setValue = (value: VisibleToValue) => onChange(applyVisibleTo(item, value));

  return (
    <div className="stack" data-testid="visible-to">
      <div className="card split visible-to-row">
        <div>
          <strong>Visible to Provider Types</strong>
          <div className="visible-to-trades">Auto-gated: {trades}</div>
        </div>
        <button type="button" className="hb-pill visible-to-edit" onClick={() => setEditing((value) => !value)}>Edit ›</button>
      </div>
      <span className="field-label" id="visible-to-label" hidden>Visible to</span>
      {editing ? (
      <div className="visible-to" role="group" aria-labelledby="visible-to-label">
        <button
          type="button"
          className={`visible-chip${live.mode === 'everyone' ? ' is-on' : ''}`}
          aria-pressed={live.mode === 'everyone'}
          onClick={() => setValue({ mode: 'everyone', providerIds: ['all'], audience: ['all'], audienceMode: 'override' })}
        >
          Everyone
        </button>
        <button
          type="button"
          className={`visible-chip${live.mode === 'only-me' ? ' is-on' : ''}`}
          aria-pressed={live.mode === 'only-me'}
          onClick={() => setValue({ mode: 'only-me', providerIds: [], audience: [], audienceMode: 'override' })}
        >
          Only me
        </button>
        {listed.map((provider) => {
          const on = live.mode === 'named' && live.providerIds.includes(provider.id);
          return (
            <button
              type="button"
              key={provider.id}
              className={`visible-chip${on ? ' is-on' : ''}`}
              aria-pressed={on}
              onClick={() => {
                const next = new Set(live.mode === 'named' ? live.providerIds : []);
                if (next.has(provider.id)) next.delete(provider.id);
                else next.add(provider.id);
                if (next.size === 0) {
                  setValue({ mode: 'only-me', providerIds: [], audience: [], audienceMode: 'override' });
                  return;
                }
                const kinds = [...new Set(listed.filter((row) => next.has(row.id)).flatMap((row) => providerKinds(row)))];
                setValue({ mode: 'named', providerIds: [...next], audience: kinds, audienceMode: 'override' });
              }}
            >
              <Avatar name={provider.name} color={provider.color} />
              <span>
                {provider.name.split(' ')[0]}
                <span className="faint"> · {providerKinds(provider).map((kind) => kindLabel(kind)).join(', ')}</span>
              </span>
            </button>
          );
        })}
      </div>
      ) : null}
      {editing ? (
      <div className="cluster">
        <button
          type="button"
          className="btn btn-small btn-ghost"
          onClick={() => onChange(applyVisibleTo(item, suggestVisibleTo(item, providers)))}
        >
          Use suggestion
        </button>
        {listed[0] ? (
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setPreviewId(listed[0].id)}>
            Preview as {listed[0].name.split(' ')[0]}
          </button>
        ) : null}
      </div>
      ) : null}
      {preview ? (
        <Modal title={`Preview as ${preview.name}`} onClose={() => setPreviewId(null)}>
          <p className="kicker">Preview as {preview.name.split(' ')[0]}</p>
          <h2>{preview.name} sees</h2>
          <div className="cluster">
            {listed.map((provider) => (
              <button
                key={provider.id}
                type="button"
                className={`chip-button${preview.id === provider.id ? ' chip-on' : ''}`}
                onClick={() => setPreviewId(provider.id)}
              >
                {provider.name.split(' ')[0]}
              </button>
            ))}
          </div>
          <div className="stack">
            {previewNotesFor(items, preview).map((row) => (
              <article className="card" key={row.id}>
                <strong>{row.title}</strong>
                <p className="muted" style={{ margin: '6px 0 0' }}>{row.body.slice(0, 120)}</p>
              </article>
            ))}
            {previewNotesFor(items, preview).length === 0 ? <p className="empty">Nothing visible yet.</p> : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
