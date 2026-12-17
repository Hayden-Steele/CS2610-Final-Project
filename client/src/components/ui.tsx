import { useEffect, type ReactNode } from 'react';

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <div className={`flex justify-center py-8 ${className}`}>
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-raised border-t-accent" />
    </div>
  );
}

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'warning' | 'info' | 'success'; children: ReactNode }) {
  const styles = {
    error: 'border-rose-900 bg-rose-950/50 text-rose-200',
    warning: 'border-amber-800/60 bg-amber-900/40 text-amber-200',
    info: 'border-sky-900 bg-sky-950/50 text-sky-200',
    success: 'border-emerald-900 bg-emerald-950/50 text-emerald-200',
  }[kind];
  return <div className={`rounded-lg border px-3 py-2 text-sm ${styles}`}>{children}</div>;
}

/** Muted text that explains what a page or section does. */
export function Help({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={`max-w-3xl text-sm leading-relaxed text-stone-400 ${className}`}>{children}</p>;
}

export function PageHeader({ title, subtitle, actions, help }: { title: string; subtitle?: ReactNode; actions?: ReactNode; help?: ReactNode }) {
  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-100">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-stone-400">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {help && <Help className="mt-3">{help}</Help>}
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-16" onMouseDown={onClose}>
      <div className={`card w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} p-5`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button className="btn-ghost px-2 py-1" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-2 px-6 py-12 text-center">
      <p className="font-medium text-stone-200">{title}</p>
      {children && <div className="text-sm text-stone-400">{children}</div>}
    </div>
  );
}

export function WarmthDots({ warmth }: { warmth: number }) {
  return (
    <span className="inline-flex gap-0.5" title={`Warmth ${warmth}/5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={`h-1.5 w-1.5 rounded-full ${n <= warmth ? 'bg-orange-500' : 'bg-widget'}`} />
      ))}
    </span>
  );
}
