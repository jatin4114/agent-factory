import { CircleNotch, X } from '@phosphor-icons/react';
import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, forwardRef, useEffect, useRef } from 'react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'ghost' | 'subtle' | 'danger' | 'outline';
const variants: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent font-semibold shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_1px_2px_rgb(0_0_0/0.4)] hover:bg-accent-2',
  subtle: 'bg-white/[0.055] hover:bg-white/[0.09] text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]',
  ghost: 'hover:bg-white/[0.06] text-ink-2 hover:text-ink',
  outline: 'border border-line-2 hover:bg-white/[0.04] hover:border-white/20 text-ink',
  danger: 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25',
};

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'icon'; loading?: boolean; icon?: ReactNode }>(
  function Button({ variant = 'subtle', size = 'md', loading, icon, className, children, disabled, ...rest }, ref) {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cx(
          'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors select-none whitespace-nowrap disabled:opacity-50 disabled:pointer-events-none active:translate-y-px [&_svg]:shrink-0',
          size === 'sm' && 'h-7 px-2.5 text-[12.5px]',
          size === 'md' && 'h-8.5 px-3',
          size === 'icon' && 'h-8 w-8',
          variants[variant],
          className,
        )}
        {...rest}
      >
        {loading ? <CircleNotch className="size-4 animate-spin" /> : icon}
        {children}
      </button>
    );
  },
);

const field = 'w-full rounded-lg bg-white/[0.025] border border-line px-3 py-2 placeholder:text-ink-3 transition-colors hover:border-line-2 focus:border-accent/60 focus:bg-white/[0.035] focus:outline-none focus:ring-3 focus:ring-accent/15';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cx(field, 'h-8.5', className)} {...p} />;
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { autoGrow?: boolean }>(function Textarea({ className, autoGrow, ...p }, ref) {
  const inner = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    if (!autoGrow || !inner.current) return;
    const el = inner.current;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight + 2, 520) + 'px';
  }, [p.value, autoGrow]);
  return (
    <textarea
      ref={(el) => {
        inner.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
      className={cx(field, 'resize-y leading-relaxed', className)}
      {...p}
    />
  );
});
export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(field, 'h-8.5 appearance-none pr-8 bg-[url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2712%27 height=%2712%27 fill=%27none%27 stroke=%27%23888%27 stroke-width=%272%27%3E%3Cpath d=%27M3 4.5l3 3 3-3%27/%3E%3C/svg%3E")] bg-no-repeat bg-[right_10px_center]', className)} {...p}>
      {children}
    </select>
  );
}

export function Field({ label, hint, children, right }: { label: ReactNode; hint?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-ink-2">{label}</span>
        {right}
      </div>
      {children}
      {hint && <div className="text-[11.5px] text-ink-3 leading-snug">{hint}</div>}
    </label>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="inline-flex items-center gap-2 text-ink-2 hover:text-ink">
      <span className={cx('relative block h-5 w-9 shrink-0 rounded-full transition-colors', checked ? 'bg-accent' : 'bg-white/[0.14]')}>
        <span className={cx('absolute left-0 top-0.5 size-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-4.5' : 'translate-x-0.5')} />
      </span>
      {label && <span className="text-[12.5px]">{label}</span>}
    </button>
  );
}

const badgeTones = {
  gray: 'bg-white/[0.07] text-ink-2',
  violet: 'bg-accent/15 text-accent-2',
  accent: 'bg-accent/15 text-accent-2',
  green: 'bg-emerald-500/15 text-emerald-300',
  amber: 'bg-amber-500/15 text-amber-300',
  red: 'bg-rose-500/15 text-rose-300',
  blue: 'bg-sky-500/15 text-sky-300',
  pink: 'bg-accent/15 text-accent-2',
};
export function Badge({ tone = 'gray', children, className }: { tone?: keyof typeof badgeTones; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-[3px] text-[11px] font-medium leading-none whitespace-nowrap', badgeTones[tone], className)}>{children}</span>;
}

export function Card({ className, children, onClick }: { className?: string; children: ReactNode; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={cx('rounded-xl border border-line bg-panel shadow-[inset_0_1px_0_rgb(255_255_255/0.025)]', onClick && 'cursor-pointer transition-colors hover:border-line-2 hover:bg-panel-2', className)}>
      {children}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 backdrop-blur-[2px] p-6 pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('fade-up w-full rounded-2xl border border-line-2 bg-panel shadow-pop', wide ? 'max-w-4xl' : 'max-w-xl')}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="text-[14.5px] font-semibold tracking-tight">{title}</div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="size-4" />
          </Button>
        </div>
        <div className="p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line-2 bg-white/[0.012] px-6 py-14 text-center">
      <div className="mb-3.5 grid size-11 place-items-center rounded-xl border border-line-2 bg-panel-2 text-ink-2 shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] [&_svg]:size-5">{icon}</div>
      <div className="font-semibold">{title}</div>
      {children && <div className="mt-1 max-w-md text-ink-3">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
      <div>
        <h1 className="text-[21px] font-semibold tracking-[-0.02em]">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-ink-3">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs, className }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: ReactNode }[]; className?: string }) {
  return (
    <div className={cx('flex gap-0.5 rounded-lg border border-line bg-white/[0.02] p-0.5', className)}>
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={cx('flex-1 rounded-md px-2.5 py-1.5 text-[12.5px] font-medium transition-colors', value === t.id ? 'bg-white/[0.08] text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]' : 'text-ink-3 hover:text-ink-2')}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export const STATUS_TONE: Record<string, keyof typeof badgeTones> = {
  running: 'blue',
  waiting: 'amber',
  done: 'green',
  failed: 'red',
  cancelled: 'gray',
  rejected: 'red',
  skipped: 'gray',
  pending: 'gray',
};

export function StatusDot({ status }: { status: string }) {
  const c: Record<string, string> = {
    running: 'bg-sky-400 animate-pulse',
    waiting: 'bg-amber-400 animate-pulse',
    done: 'bg-emerald-400',
    failed: 'bg-rose-400',
    rejected: 'bg-rose-400',
    cancelled: 'bg-zinc-500',
    skipped: 'bg-zinc-600',
    pending: 'bg-zinc-600',
  };
  return <span className={cx('inline-block size-2 shrink-0 rounded-full', c[status] ?? 'bg-zinc-500')} />;
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  return (
    <Button
      size="sm"
      variant="subtle"
      onClick={async (e) => {
        e.stopPropagation();
        await navigator.clipboard.writeText(text);
        const b = e.currentTarget;
        const prev = b.textContent;
        b.textContent = 'Copied';
        setTimeout(() => (b.textContent = prev), 1200);
      }}
    >
      {label}
    </Button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line-2 bg-white/[0.04] px-1 py-px font-mono text-[10.5px] text-ink-3">{children}</kbd>;
}
