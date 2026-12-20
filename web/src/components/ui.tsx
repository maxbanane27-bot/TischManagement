import { ButtonHTMLAttributes, createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, ChevronsUpDown, Loader2, Minus, Plus, X } from 'lucide-react';

// ---------------------------------------------------------------- Button

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'gold' | 'success';
/**
 * Colour scheme: gold = the main action of a view and anything selected/active, neutral = everything secondary,
 * emerald = start/confirm money in, red = delete/cancel. Status colours (free/busy/reserved) stay reserved for tables.
 */
const variants: Record<Variant, string> = {
  primary: 'bg-gold-500 text-brand-950 shadow-sm shadow-black/30 hover:bg-gold-400',
  gold: 'bg-gold-500 text-brand-950 shadow-sm shadow-black/30 hover:bg-gold-400',
  secondary: 'bg-brand-700 text-slate-50 shadow-sm shadow-black/30 ring-1 ring-inset ring-white/10 hover:bg-brand-600 hover:ring-white/20',
  danger: 'bg-red-600 text-white shadow-sm shadow-black/30 hover:bg-red-500',
  success: 'bg-emerald-600 text-white shadow-sm shadow-black/30 hover:bg-emerald-500',
  ghost: 'hover:bg-white/10',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  icon,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg' | 'xl'; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      className={clsx(
        'inline-flex select-none items-center justify-center gap-2 rounded-lg font-semibold tracking-[0.01em] transition duration-150 [&>svg]:shrink-0 active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none',
        size === 'sm' && 'min-h-[36px] px-3 text-sm',
        size === 'md' && 'min-h-[44px] px-4 text-[15px]',
        size === 'lg' && 'min-h-[52px] px-5 text-base',
        size === 'xl' && 'min-h-[64px] px-6 text-lg',
        variants[variant],
        // ghost buttons often get their own text colour (e.g. red for Stornieren) - only add the default when none is given
        variant === 'ghost' && !/(^|\s)text-(white|black|[a-z]+-\d)/.test(className ?? '') && 'text-slate-200 hover:text-white',
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : icon}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- Modal & drawer

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  useEscape(open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        className={clsx(
          'flex max-h-[94vh] w-full flex-col overflow-hidden rounded-2xl bg-brand-800 text-slate-100 shadow-panel ring-1 ring-white/10',
          size === 'sm' && 'max-w-md',
          size === 'md' && 'max-w-xl',
          size === 'lg' && 'max-w-3xl',
          size === 'xl' && 'max-w-6xl',
        )}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <h2 className="text-lg font-bold text-white">{title}</h2>
          <button onClick={onClose} className="btn-icon -mr-2" aria-label="Schließen">
            <X className="h-6 w-6" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-white/10 bg-brand-900/40 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function useEscape(active: boolean, fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        ref.current();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [active]);
}

// ---------------------------------------------------------------- Form helpers

export function Field({ label, children, hint, className }: { label: ReactNode; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={clsx('block', className)}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

export function Stepper({ value, onChange, min = 0, max = 99, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; label?: string }) {
  return (
    <div className="inline-flex items-center overflow-hidden rounded-lg border border-white/15 bg-white/5 shadow-sm" aria-label={label}>
      <button type="button" className="flex h-11 w-11 items-center justify-center text-slate-200 transition hover:bg-white/10 hover:text-white disabled:opacity-30" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label="weniger">
        <Minus className="h-5 w-5" />
      </button>
      <span className="num w-10 text-center text-lg font-bold">{value}</span>
      <button type="button" className="flex h-11 w-11 items-center justify-center text-slate-200 transition hover:bg-white/10 hover:text-white disabled:opacity-30" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label="mehr">
        <Plus className="h-5 w-5" />
      </button>
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer select-none items-center gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={clsx('relative h-7 w-12 shrink-0 rounded-full transition', checked ? 'bg-gold-500' : 'bg-white/20')}
      >
        <span className={clsx('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
      <span className="text-[15px] text-slate-200">{label}</span>
    </label>
  );
}

/** Large selectable tiles (touch-friendly radio group) */
export function ChoiceGrid<T extends string | number>({
  options,
  value,
  onChange,
  columns = 3,
}: {
  options: { value: T; label: ReactNode; sub?: ReactNode; color?: string }[];
  value: T | null;
  onChange: (v: T) => void;
  columns?: number;
}) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          onClick={() => onChange(o.value)}
          className={clsx(
            'min-h-[52px] rounded-lg border-2 px-3 py-2 text-left transition',
            value === o.value ? 'border-gold-500 bg-gold-500/10 ring-1 ring-gold-500' : 'border-white/10 bg-white/5 hover:border-white/25 hover:bg-white/[0.07]',
          )}
        >
          <span className="flex items-center gap-2 font-semibold text-slate-100">
            {o.color && <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: o.color }} />}
            {o.label}
          </span>
          {o.sub && <span className="mt-0.5 block text-xs text-slate-400">{o.sub}</span>}
        </button>
      ))}
    </div>
  );
}

export function Badge({ children, color = 'slate', className }: { children: ReactNode; color?: 'slate' | 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'gold'; className?: string }) {
  const c = {
    slate: 'bg-white/10 text-slate-200',
    green: 'bg-emerald-500/20 text-emerald-200',
    amber: 'bg-amber-500/20 text-amber-200',
    red: 'bg-red-500/20 text-red-300',
    blue: 'bg-sky-500/20 text-sky-200',
    violet: 'bg-violet-500/20 text-violet-200',
    gold: 'bg-gold-500/20 text-amber-200',
  }[color];
  return <span className={clsx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold', c, className)}>{children}</span>;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx('h-6 w-6 animate-spin text-slate-500', className)} />;
}

export function Loading() {
  return (
    <div className="flex items-center justify-center p-10">
      <Spinner />
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-8 text-center text-slate-400">{children}</div>;
}

export function PageHeader({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-white">{title}</h1>
        {children && <div className="mt-1 text-sm text-slate-400">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- Sortable table header

export type SortDir = 'asc' | 'desc';
export interface SortState<K extends string> {
  key: K;
  dir: SortDir;
}

/** Click cycles ascending → descending → back to the default order (sort = null). */
export function nextSort<K extends string>(current: SortState<K> | null, key: K): SortState<K> | null {
  if (current?.key !== key) return { key, dir: 'asc' };
  return current.dir === 'asc' ? { key, dir: 'desc' } : null;
}

/** Sorted copy (the same rows while sort = null). Rows that are empty in that column always go last. */
export function sortRows<T, K extends string>(
  rows: T[],
  sort: SortState<K> | null,
  sorters: Record<K, (a: T, b: T) => number>,
  isEmpty: Partial<Record<K, (r: T) => boolean>> = {},
): T[] {
  if (!sort) return rows;
  const cmp = sorters[sort.key];
  const empty = isEmpty[sort.key];
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (empty) {
      const ea = empty(a), eb = empty(b);
      if (ea !== eb) return ea ? 1 : -1;
    }
    return sign * cmp(a, b);
  });
}

/** Header cell for `.table-std`; the whole cell is the (≥ 44 px) touch target. */
export function SortTh<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  align = 'left',
}: {
  label: ReactNode;
  sortKey: K;
  sort: SortState<K> | null;
  onSort: (s: SortState<K> | null) => void;
  align?: 'left' | 'right';
}) {
  const active = sort?.key === sortKey;
  const Icon = !active ? ChevronsUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className="!p-0">
      <button
        type="button"
        onClick={() => onSort(nextSort(sort, sortKey))}
        className={clsx(
          'flex min-h-[44px] w-full items-center gap-1.5 px-3 uppercase tracking-wide transition hover:bg-white/[0.06] hover:text-white',
          align === 'right' && 'flex-row-reverse text-right',
          active && 'text-gold-300',
        )}
      >
        <span>{label}</span>
        <Icon className={clsx('h-3.5 w-3.5 shrink-0', !active && 'opacity-40')} />
      </button>
    </th>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-xl bg-black/25 p-1 ring-1 ring-inset ring-white/5" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={clsx(
            'min-h-[40px] rounded-lg px-4 text-sm font-semibold transition',
            value === t.value ? 'bg-gold-500 text-brand-950 shadow-sm shadow-black/30' : 'text-slate-300 hover:bg-white/5 hover:text-white',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Toasts

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'error';
}
const ToastContext = createContext<(text: string, kind?: 'ok' | 'error') => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3000);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-[100] flex -translate-x-1/2 flex-col items-center gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={clsx(
              'pointer-events-auto rounded-xl px-5 py-3 text-[15px] font-medium text-white shadow-panel',
              t.kind === 'ok' ? 'bg-brand-600 ring-1 ring-white/15' : 'bg-red-600',
            )}
          >
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

/** Show API errors as toast */
export function useErrorToast() {
  const toast = useToast();
  return (err: unknown) => toast(err instanceof Error ? err.message : 'Unbekannter Fehler', 'error');
}

// ---------------------------------------------------------------- Confirm

export function Confirm({
  open,
  title,
  text,
  confirmLabel = 'OK',
  danger,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  text: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-slate-200">{text}</div>
    </Modal>
  );
}
