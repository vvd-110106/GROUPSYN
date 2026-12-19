import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import {
  ToastContext,
  type ToastContextValue,
  type ToastTone,
} from '@/components/feedback/useToast';

interface ToastItem {
  id: string;
  tone: ToastTone;
  message: string;
}

const toneClasses: Record<ToastTone, string> = {
  success: 'border-[var(--color-success)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]',
  error: 'border-[var(--color-danger)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]',
  warning: 'border-[var(--color-warning)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]',
  info: 'border-[var(--color-info)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]',
};

const toneIcons: Record<ToastTone, ReactNode> = {
  success: <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-success)]" />,
  error: <AlertCircle className="h-4 w-4 shrink-0 text-[var(--color-danger)]" />,
  warning: <TriangleAlert className="h-4 w-4 shrink-0 text-[var(--color-warning)]" />,
  info: <Info className="h-4 w-4 shrink-0 text-[var(--color-info)]" />,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (tone: ToastTone, message: string) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setItems((prev) => [...prev.slice(-2), { id, tone, message }]);
      window.setTimeout(() => dismiss(id), 4000);
    },
    [dismiss],
  );

  const value: ToastContextValue = {
    notify,
    show: (m, tone = 'info') => notify(tone, m),
    success: (m) => notify('success', m),
    error: (m) => notify('error', m),
    warning: (m) => notify('warning', m),
    info: (m) => notify('info', m),
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 top-[calc(env(safe-area-inset-top,0px)+1rem)] z-[70] mx-auto flex max-w-sm flex-col gap-2 sm:inset-x-auto sm:top-auto sm:right-4 sm:bottom-4 sm:mx-0 sm:w-full"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role="status"
            className={`gs-toast-enter flex items-center justify-between gap-2.5 rounded-xl border border-[var(--color-border)] px-3.5 py-2.5 text-sm shadow-[var(--shadow-md)] ${toneClasses[item.tone]}`}
          >
            <div className="flex min-w-0 items-start gap-2">
              {toneIcons[item.tone]}
              <span className="min-w-0 wrap-anywhere">{item.message}</span>
            </div>
            <button
              type="button"
              aria-label="Đóng thông báo"
              onClick={() => dismiss(item.id)}
              className="pointer-events-auto inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-muted)] hover:bg-[var(--color-bg-elevated)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
