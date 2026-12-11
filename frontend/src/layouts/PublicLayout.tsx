import { CalendarRange, Globe, Menu, Moon, Sun } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { SyncyChatWidget } from '@/components/ai';
import { Drawer, IconButton } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { useDisclosure } from '@/hooks/useDisclosure';
import { useAuthStore } from '@/stores/authStore';
import { useThemeStore } from '@/stores/themeStore';

export function PublicLayout() {
  const { mode, toggleMode } = useThemeStore();
  const { isAuthenticated, user } = useAuthStore();
  const location = useLocation();
  const mobileNav = useDisclosure();

  return (
    <div className="flex min-h-screen flex-col bg-[var(--color-bg-canvas)]">
      <header className="gs-glass sticky top-0 z-30 border-b border-[var(--color-border)]/80">
        <div className="mx-auto flex h-[var(--header-height)] max-w-7xl items-center justify-between gap-3 px-4 md:px-6">
          <div className="flex items-center gap-2.5">
            <IconButton
              label="Mở menu trang chủ"
              onClick={mobileNav.open}
              className="md:hidden"
            >
              <Menu className="h-5 w-5" />
            </IconButton>
            <Link to={ROUTES.LANDING} className="flex shrink-0 items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[image:var(--gradient-ai)] text-white shadow-sm">
                <CalendarRange className="h-4.5 w-4.5" />
              </span>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-[var(--color-text-primary)]">
                  GROUPSYNC
                </span>
                <span className="hidden rounded-full bg-[var(--color-primary-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-primary)] sm:inline-flex">
                  Smart Planner
                </span>
              </div>
            </Link>
          </div>

          <nav
            aria-label="Điều hướng công khai"
            className="hidden items-center gap-6 text-sm font-medium text-[var(--color-text-secondary)] md:flex"
          >
            <a href="/#mood-discover" className="transition hover:text-[var(--color-primary)]">
              Khám phá
            </a>
            <a href="/#features" className="transition hover:text-[var(--color-primary)]">
              Tính năng
            </a>
            <a href="/#workflow" className="transition hover:text-[var(--color-primary)]">
              Cách hoạt động
            </a>
            <Link
              to="/shared/demo-share-token"
              className="transition hover:text-[var(--color-primary)]"
            >
              Lịch chia sẻ mẫu
            </Link>
            <Link
              to="/guest/invite/demo-guest-token"
              className="transition hover:text-[var(--color-primary)]"
            >
              Chế độ Khách
            </Link>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={toggleMode}
              aria-label="Chuyển giao diện sáng tối"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)]"
            >
              {mode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {isAuthenticated ? (
              <Link
                to={user?.role === 'ADMIN' ? ROUTES.ADMIN_DASHBOARD : ROUTES.DASHBOARD}
                className="whitespace-nowrap rounded-lg bg-[var(--color-primary)] px-3.5 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-[var(--color-primary-hover)]"
              >
                Vào ứng dụng
              </Link>
            ) : (
              <>
                <Link
                  to={ROUTES.LOGIN}
                  className="whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-[var(--color-text-primary)] transition hover:bg-[var(--color-bg-elevated)]"
                >
                  Đăng nhập
                </Link>
                <Link
                  to={ROUTES.REGISTER}
                  className="whitespace-nowrap rounded-lg bg-[var(--color-primary)] px-3.5 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-[var(--color-primary-hover)]"
                >
                  Bắt đầu
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <Drawer open={mobileNav.isOpen} onClose={mobileNav.close} title="GROUPSYNC" side="left">
        <nav className="flex flex-col gap-1.5 text-sm font-medium">
          <a
            href="/#mood-discover"
            onClick={mobileNav.close}
            className="rounded-lg px-3 py-2.5 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)]"
          >
            Khám phá theo nhu cầu
          </a>
          <a
            href="/#features"
            onClick={mobileNav.close}
            className="rounded-lg px-3 py-2.5 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)]"
          >
            Tính năng nổi bật
          </a>
          <a
            href="/#workflow"
            onClick={mobileNav.close}
            className="rounded-lg px-3 py-2.5 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)]"
          >
            Cách hoạt động
          </a>
          <Link
            to="/shared/demo-share-token"
            onClick={mobileNav.close}
            className="rounded-lg px-3 py-2.5 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)]"
          >
            Lịch chia sẻ mẫu
          </Link>
          <Link
            to="/guest/invite/demo-guest-token"
            onClick={mobileNav.close}
            className="rounded-lg px-3 py-2.5 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)]"
          >
            Thử chế độ Khách
          </Link>
        </nav>
      </Drawer>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-6 md:py-10">
        <Outlet />
      </main>

      {location.pathname === ROUTES.LANDING && <SyncyChatWidget />}

      <footer className="border-t border-[var(--color-border)] bg-[var(--color-bg-surface)]">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 md:grid-cols-12 md:px-6">
          <div className="space-y-3 md:col-span-5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[image:var(--gradient-ai)] text-white shadow-xs">
                <CalendarRange className="h-4 w-4" />
              </span>
              <span className="text-base font-bold tracking-tight">GROUPSYNC</span>
            </div>
            <p className="max-w-sm text-xs leading-relaxed text-[var(--color-text-secondary)]">
              Nền tảng lập lịch cộng tác thông minh: tự tính thời gian di chuyển, tìm khung giờ rảnh
              chung qua Heatmap, bình chọn nhóm và tạo lịch trình AI theo ngân sách thực tế.
            </p>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-secondary)]">
              <Globe className="h-3 w-3 text-[var(--color-primary)]" />
              Múi giờ chuẩn Asia/Ho_Chi_Minh (GMT+7)
            </div>
          </div>

          <div className="space-y-2.5 text-xs md:col-span-2">
            <div className="font-semibold text-[var(--color-text-primary)]">Sản phẩm</div>
            <ul className="space-y-2 text-[var(--color-text-secondary)]">
              <li>
                <a href="/#features" className="hover:text-[var(--color-primary)]">
                  Lịch &amp; Di chuyển
                </a>
              </li>
              <li>
                <a href="/#mood-discover" className="hover:text-[var(--color-primary)]">
                  Khám phá địa điểm
                </a>
              </li>
              <li>
                <a href="/#workflow" className="hover:text-[var(--color-primary)]">
                  Quy trình 3 bước
                </a>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5 text-xs md:col-span-3">
            <div className="font-semibold text-[var(--color-text-primary)]">Trải nghiệm nhanh</div>
            <ul className="space-y-2 text-[var(--color-text-secondary)]">
              <li>
                <Link to="/shared/demo-share-token" className="hover:text-[var(--color-primary)]">
                  Xem lịch chia sẻ công khai (.ics)
                </Link>
              </li>
              <li>
                <Link
                  to="/guest/invite/demo-guest-token"
                  className="hover:text-[var(--color-primary)]"
                >
                  Tham gia chọn lịch với tư cách Khách
                </Link>
              </li>
              <li>
                <Link to={ROUTES.LOGIN} className="hover:text-[var(--color-primary)]">
                  Đăng nhập tài khoản mẫu
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5 text-xs md:col-span-2">
            <div className="font-semibold text-[var(--color-text-primary)]">Bắt đầu</div>
            <ul className="space-y-2 text-[var(--color-text-secondary)]">
              <li>
                <Link to={ROUTES.REGISTER} className="hover:text-[var(--color-primary)]">
                  Tạo tài khoản miễn phí
                </Link>
              </li>
              <li>
                <Link to={ROUTES.FORGOT_PASSWORD} className="hover:text-[var(--color-primary)]">
                  Khôi phục mật khẩu
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-[var(--color-divider)] py-4">
          <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 text-xs text-[var(--color-text-muted)] sm:flex-row md:px-6">
            <span>© {new Date().getFullYear()} GROUPSYNC. Lập lịch thông minh &amp; Kế hoạch cộng tác.</span>
            <span>Hỗ trợ Light/Dark Mode · Cài đặt PWA</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
