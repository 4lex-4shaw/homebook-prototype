import { useState } from 'react';
import { payHandoffs, type PayHandles } from '../lib/pay';
import { shareText } from '../lib/native';
import { copyText, useToast } from './ui';

export function PayHandoff({
  handles,
  amount,
  memo,
}: {
  handles: PayHandles;
  amount: number;
  memo: string;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const rows = payHandoffs(handles, amount, memo);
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
                <a className="btn" href={row.href} target="_blank" rel="noreferrer">{row.label}</a>
              ) : (
                <button type="button" className="btn" disabled>{row.label}</button>
              )}
              <button
                type="button"
                className="btn btn-ghost"
                onClick={async () => {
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
