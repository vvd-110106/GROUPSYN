import { Loader2 } from 'lucide-react';

export function GlobalLoader({ label = 'Đang tải...' }: { label?: string }) {
  return (
    <div
      role="status"
      className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-sm text-[var(--color-text-secondary)]"
    >
      <Loader2 className="h-6 w-6 animate-spin text-[var(--color-primary)]" />
      <span>{label}</span>
    </div>
  );
}
