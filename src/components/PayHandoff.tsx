import { useState } from 'react';
import { payHandoffs, type PayHandles } from '../lib/pay';
import { shareText } from '../lib/native';
import { useOptionalStore } from '../lib/store';
import type { PayMethod } from '../lib/types';
import { copyText, useToast } from './ui';

export function PayHandoff({
  handles,
  amount,
  memo,
  spId,
  visitId,
  reimbursementId,
}: {
  handles: PayHandles;
  amount: number;
  memo: string;
  spId?: string;
  visitId?: string;
  reimbursementId?: string;
}) {
  const store = useOptionalStore();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const rows = payHandoffs(handles, amount, memo);
  const record = (method: PayMethod) => {
    if (!store || !spId || amount <= 0) return;
    store.recordPayHandoff({ spId, visitId, reimbursementId, amount, method, memo });
  };
  return (
    <div className="stack" data-testid="pay-handoff">
      <button type="button" className="btn" onClick={() => setOpen((value) => !value)}>
        Pay
      </button>
      {open ? (
        <div className="stack pay-sheet">
          {rows.map((row) => (
            <div key={row.method} className="cluster">
              {row.href ? (
                <a className="btn" href={row.href} target="_blank" rel="noreferrer" onClick={() => record(row.method)}>{row.label}</a>
              ) : (
                <button type="button" className="btn" disabled>{row.label}</button>
              )}
              <button
                type="button"
                className="btn btn-ghost"
                disabled={!row.copy}
                onClick={async () => {
                  if (!row.copy) return;
                  record(row.method);
                  const copied = await copyText(row.copy);
                  if (!copied) await shareText({ title: row.label, text: row.copy });
                  toast(copied ? `${row.label} copied` : row.fallback);
                }}
              >
                Copy
              </button>
            </div>
          ))}
          <p className="faint" style={{ margin: 0 }}>Opens Venmo, Zelle, or Apple Cash with the amount and memo. Homebook does not take the payment.</p>
        </div>
      ) : null}
    </div>
  );
}
