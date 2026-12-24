import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useHousehold } from '../lib/householdContext';
import { missingPageCopy } from '../lib/honest';
import { modalFrame, visibleNavInset } from '../lib/modalFrame';

interface ToastItem {
  id: string;
  message: string;
  href?: string;
  action?: string;
}

type ToastFn = (message: string, extra?: { href?: string; action?: string }) => void;

const ToastContext = createContext<ToastFn>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const push: ToastFn = (message, extra) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((current) => [...current, { id, message, ...extra }].slice(-2));
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 4600);
  };
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toast-wrap" aria-live="polite">
        {toasts.map((toast) => (
          <div
            className="toast"
            key={toast.id}
            role="status"
            onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}
          >
            <span>{toast.message}</span>
            {toast.href && toast.action ? (
              <Link to={toast.href} onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}>
                {toast.action}
              </Link>
            ) : null}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastFn {
  return useContext(ToastContext);
}

export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · Homebook` : 'Homebook';
  }, [title]);
}

export function PageHeader({
  title,
  kicker,
  lede,
  back,
  children,
  level = 1,
}: {
  title: string;
  kicker?: string;
  lede?: string;
  back?: { to: string; label: string; onClick?: (event: { preventDefault: () => void }) => void };
  children?: ReactNode;
  level?: 1 | 2;
}) {
  usePageTitle(title);
  const Title = level === 2 ? 'h2' : 'h1';
  return (
    <header className="page-head">
      <div>
        {back ? (
          <Link to={back.to} className="kicker" onClick={back.onClick}>
            ← {back.label}
          </Link>
        ) : kicker ? (
          <p className="kicker">{kicker}</p>
        ) : null}
        <Title className="page-title">{title}</Title>
        {lede ? <p className="lede">{lede}</p> : null}
      </div>
      {children ? <div className="cluster">{children}</div> : null}
    </header>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const [frame, setFrame] = useState(() => currentModalFrame());
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusable = dialog?.querySelector<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    (focusable ?? dialog)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab' || !dialog) return;
      const items = [...dialog.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((item) => !item.hasAttribute('disabled'));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const update = () => setFrame(currentModalFrame());
    document.body.classList.add('modal-open');
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    update();
    return () => {
      document.body.classList.remove('modal-open');
      restoreRef.current?.focus();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, [onClose]);
  const sheet = frame.layout === 'sheet';
  return (
    <div
      className={sheet ? 'modal-back modal-sheet' : 'modal-back modal-dialog'}
      style={sheet ? { top: frame.top, height: frame.height } : undefined}
      onMouseDown={onClose}
    >
      <div
        className="modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {sheet ? <div className="modal-grab" aria-hidden /> : null}
        <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
          ✕
        </button>
        {children}
      </div>
    </div>
  );
}

function currentModalFrame() {
  const viewport = window.visualViewport;
  return modalFrame({
    width: window.innerWidth,
    visualHeight: viewport?.height ?? window.innerHeight,
    visualOffsetTop: viewport?.offsetTop ?? 0,
    navInset: visibleNavInset(),
  });
}

export function Stars({ value, onChange, label = 'Rating' }: { value: number; onChange?: (n: number) => void; label?: string }) {
  return (
    <span className="stars" role={onChange ? 'radiogroup' : 'img'} aria-label={onChange ? label : `${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) =>
        onChange ? (
          <button
            type="button"
            key={n}
            className={n <= value ? 'on' : ''}
            aria-label={`${n} star${n > 1 ? 's' : ''}`}
            onClick={() => onChange(n)}
          >
            {n <= value ? '★' : '☆'}
          </button>
        ) : (
          <span key={n} className={n <= value ? 'on' : ''}>
            {n <= value ? '★' : '☆'}
          </span>
        ),
      )}
    </span>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

export function Paragraphs({ text }: { text: string }) {
  return (
    <div className="prose">
      {text.split(/\n\n+/).map((paragraph) => (
        <p key={paragraph.slice(0, 48)}>{paragraph}</p>
      ))}
    </div>
  );
}

export function Avatar({ name, color, large = false }: { name: string; color: string; large?: boolean }) {
  const letters = name
    .split(' ')
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  return (
    <span className={large ? 'avatar lg' : 'avatar'} style={{ background: color }} aria-hidden>
      {letters}
    </span>
  );
}

export function NotFound() {
  const { demo } = useHousehold();
  const copy = missingPageCopy(demo);
  usePageTitle('Not found');
  return (
    <div className="stack">
      <PageHeader title={copy.title} lede={copy.lede} />
      <Link to="/" className="btn">
        Back home
      </Link>
    </div>
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const field = document.createElement('textarea');
      field.value = text;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.left = '-9999px';
      document.body.appendChild(field);
      field.select();
      const ok = document.execCommand('copy');
      field.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function highlight(text: string, query: string): ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'ig'));
  return parts.map((part, index) =>
    part.toLowerCase() === q.toLowerCase() ? <mark key={`${part}-${index}`}>{part}</mark> : <span key={`${part}-${index}`}>{part}</span>,
  );
}
