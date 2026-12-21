import { venmoHandleLabel, venmoUrl } from './links';
import type { PayMethod, Reimbursement, ReimburseStatus, State } from './types';

export interface PayHandles {
  venmo: string;
  zelle: string;
  appleCash: string;
}

export interface PayHandoff {
  method: PayMethod;
  label: string;
  href: string | null;
  copy: string;
  fallback: string;
}

export function appleCashHandle(value: string | undefined, phone: string): string {
  return (value || phone || '').trim();
}

export function zelleHref(): string {
  return 'https://www.zellepay.com/';
}

export function appleCashHref(): string {
  return 'https://wallet.apple.com/';
}

export function payHandoffs(handles: PayHandles, amount: number, memo: string): PayHandoff[] {
  const cash = appleCashHandle(handles.appleCash, '');
  return [
    {
      method: 'venmo',
      label: 'Venmo',
      href: handles.venmo ? venmoUrl(handles.venmo, amount, memo) : null,
      copy: handles.venmo ? `${venmoHandleLabel(handles.venmo)} · $${amount.toFixed(2)} · ${memo}` : '',
      fallback: handles.venmo ? `Copy ${venmoHandleLabel(handles.venmo)}` : 'No Venmo handle',
    },
    {
      method: 'zelle',
      label: 'Zelle',
      href: handles.zelle ? zelleHref() : null,
      copy: handles.zelle ? `${handles.zelle} · $${amount.toFixed(2)} · ${memo}` : '',
      fallback: handles.zelle ? 'Copy Zelle' : 'No Zelle handle',
    },
    {
      method: 'apple_cash',
      label: 'Apple Cash',
      href: cash || handles.appleCash ? appleCashHref() : appleCashHref(),
      copy: `${cash || handles.appleCash || 'Apple Cash'} · $${amount.toFixed(2)} · ${memo}`,
      fallback: 'Copy Apple Cash',
    },
  ];
}

export function reimbursementProblem(amount: number, note: string): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return 'Add the amount from the receipt.';
  if (amount > 2000) return 'That amount looks too high for a household receipt.';
  if (!note.trim()) return 'Add a short note for the receipt.';
  return null;
}

export function reviewReimbursement(
  row: Reimbursement,
  action: 'approved' | 'declined' | 'paid',
  at = new Date().toISOString(),
): Reimbursement {
  if (action === 'paid') return { ...row, status: 'paid', paidAt: at, reviewedAt: row.reviewedAt ?? at };
  return { ...row, status: action, reviewedAt: at };
}

export function helperSeesReimbursement(viewerId: string, row: Pick<Reimbursement, 'spId'>): boolean {
  return row.spId === viewerId;
}

export function ownerCanReviewPay(persona: State['persona']): boolean {
  return persona === 'customer';
}

export function helperCanSubmitPay(persona: State['persona'], spId: string, activeSpId: string): boolean {
  return persona === 'provider' && spId === activeSpId;
}

export function visibleReimbursements(state: State): Reimbursement[] {
  const rows = state.reimbursements ?? [];
  if (state.persona === 'customer') return rows;
  return rows.filter((row) => helperSeesReimbursement(state.activeSpId, row));
}

export function statusLabel(status: ReimburseStatus): string {
  if (status === 'submitted') return 'Waiting';
  if (status === 'approved') return 'Approved';
  if (status === 'paid') return 'Paid';
  return 'Declined';
}
