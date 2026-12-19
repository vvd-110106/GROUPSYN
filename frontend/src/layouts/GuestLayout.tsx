import { CalendarRange } from 'lucide-react';
import { Link, Outlet, useParams } from 'react-router-dom';
import { ThemeToggle } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/stores/authStore';

export function GuestLayout() {
  const { token } = useParams();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return (
    <div className="flex min-h-screen flex-col bg-[var(--color-bg-canvas)]">
      <header className="gs-glass sticky top-0 z-20 border-b border-[var(--color-border)]">
        <div className="mx-auto flex h-[var(--header-height)] max-w-5xl items-center justify-between px-4 md:px-6">
          <Link to={ROUTES.LANDING} className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--color-brand-action)] text-white">
              <CalendarRange className="h-4 w-4" />
            </span>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight">GROUPSYNC</span>
              <span className="rounded-full bg-[var(--color-primary-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-primary)]">
                Khách mời
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              to={isAuthenticated ? ROUTES.GROUPS : ROUTES.LOGIN}
              state={!isAuthenticated && token ? { inviteToken: token } : undefined}
              className="whitespace-nowrap rounded-lg bg-[var(--color-brand-action)] px-3.5 py-1.5 text-sm font-medium text-white transition hover:bg-[var(--color-brand-action-hover)]"
            >
              {isAuthenticated ? 'Nhóm của tôi' : 'Đăng nhập'}
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 md:px-6 md:py-8">
        <Outlet />
      </main>
    </div>
  );
}
