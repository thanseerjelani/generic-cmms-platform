import { useEffect, type ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

import { useToastStore, type ToastType } from '@/store/toast.store';

const STYLES: Record<
  ToastType,
  { wrap: string; icon: ReactNode; title: string }
> = {
  success: {
    wrap: 'border-success/30 bg-card',
    icon: <CheckCircle2 className="h-4 w-4 text-success" />,
    title: 'text-foreground',
  },
  error: {
    wrap: 'border-destructive/30 bg-card',
    icon: <AlertCircle className="h-4 w-4 text-destructive" />,
    title: 'text-destructive',
  },
  warning: {
    wrap: 'border-warning/30 bg-card',
    icon: <AlertTriangle className="h-4 w-4 text-warning" />,
    title: 'text-foreground',
  },
  info: {
    wrap: 'border-border bg-card',
    icon: <Info className="h-4 w-4 text-primary" />,
    title: 'text-foreground',
  },
};

function ToastCard({
  id,
  type,
  title,
  message,
  durationMs,
}: {
  id: string;
  type: ToastType;
  title?: string;
  message: string;
  durationMs: number;
}) {
  const dismiss = useToastStore((s) => s.dismiss);
  const style = STYLES[type];

  useEffect(() => {
    if (durationMs <= 0) return;
    const timer = window.setTimeout(() => dismiss(id), durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs, dismiss, id]);

  return (
    <div
      role="status"
      className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border p-3.5 shadow-lg animate-fade-in-fast ${style.wrap}`}
    >
      <div className="mt-0.5 shrink-0">{style.icon}</div>
      <div className="min-w-0 flex-1 space-y-0.5">
        {title && <div className={`text-sm font-semibold ${style.title}`}>{title}</div>}
        <p className="text-xs text-muted-foreground leading-relaxed">{message}</p>
      </div>
      <button
        type="button"
        onClick={() => dismiss(id)}
        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label="Dismiss notification"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-4 top-4 z-[200] flex w-[min(100%-2rem,24rem)] flex-col gap-2"
      aria-live="polite"
      aria-relevant="additions"
    >
      {toasts.map((t) => (
        <ToastCard key={t.id} {...t} />
      ))}
    </div>
  );
}
