import { Home, RefreshCw, ServerCrash } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui';
import { ROUTES } from '@/constants/routes';

export function SystemErrorPage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[var(--color-bg-canvas)] p-6 text-center">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[image:var(--gradient-hero-glow)]"
      />
      <div className="relative w-full max-w-md rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-8 shadow-[var(--shadow-md)]">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--color-danger-soft)] text-[var(--color-danger)] ring-8 ring-[var(--color-danger-soft)]/40">
          <ServerCrash className="h-7 w-7" />
        </div>
        <p className="mt-5 text-xs font-bold uppercase tracking-wider text-[var(--color-danger)]">
          500 System Error
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight">Lỗi hệ thống tạm thời</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-secondary)]">
          Hệ thống đang gặp sự cố kết nối. Vui lòng tải lại trang hoặc quay về trang chủ sau ít
          phút.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          <Button variant="secondary" onClick={() => window.location.reload()}>
            <RefreshCw className="h-4 w-4" />
            Tải lại trang
          </Button>
          <Link to={ROUTES.LANDING}>
            <Button>
              <Home className="h-4 w-4" />
              Quay về trang chủ
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
