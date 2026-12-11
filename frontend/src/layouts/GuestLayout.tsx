import { CalendarRange, Moon, Sun } from 'lucide-react';
import { Link, Outlet } from 'react-router-dom';
import { ROUTES } from '@/constants/routes';
import { useThemeStore } from '@/stores/themeStore';

export function GuestLayout() {
  const { mode, toggleMode } = useThemeStore();

  return (
    <div className="flex min-h-screen flex-col bg-[var(--color-bg-canvas)]">
      <header className="gs-glass sticky top-0 z-20 border-b border-[var(--color-border)]">
        <div className="mx-auto flex h-[var(--header-height)] max-w-5xl items-center justify-between px-4 md:px-6">
          <Link to={ROUTES.LANDING} className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[image:var(--gradient-ai)] text-white shadow-xs">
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
            <button
              type="button"
              onClick={toggleMode}
              aria-label="Chuyển giao diện sáng tối"
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-2 text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-elevated)]"
            >
              {mode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Link
              to={ROUTES.LOGIN}
              className="whitespace-nowrap rounded-lg bg-[var(--color-primary)] px-3.5 py-1.5 text-sm font-medium text-white shadow-xs transition hover:bg-[var(--color-primary-hover)]"
            >
              Đăng nhập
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
