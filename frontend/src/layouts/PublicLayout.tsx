import { CalendarRange, Facebook, Globe, Instagram, Mail, Menu } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { env } from '@/app/env';
import { SyncyChatWidget } from '@/components/ai';
import { ButtonLink, Drawer, IconButton, ThemeToggle } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { useDisclosure } from '@/hooks/useDisclosure';
import { useAuthStore } from '@/stores/authStore';

const contactChannels = [
  {
    label: 'Email',
    href: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.contactEmail)
      ? `mailto:${env.contactEmail}`
      : '',
    icon: Mail,
  },
  {
    label: 'Instagram',
    href: env.instagramUrl.startsWith('https://') ? env.instagramUrl : '',
    icon: Instagram,
  },
  {
    label: 'Facebook',
    href: env.facebookUrl.startsWith('https://') ? env.facebookUrl : '',
    icon: Facebook,
  },
];

const footerGroups = [
  {
    title: 'Sản phẩm',
    links: [
      { label: 'Tính năng', to: '/#features' },
      { label: 'Khám phá địa điểm', to: '/#mood-discover' },
      { label: 'Cách hoạt động', to: '/#workflow' },
    ],
  },
  {
    title: 'Trải nghiệm nhanh',
    links: [
      { label: 'Xem lịch chia sẻ mẫu', to: '/shared/demo-share-token' },
      { label: 'Tham gia với tư cách khách mời', to: '/guest/invite/demo-guest-token' },
      { label: 'Đăng nhập tài khoản mẫu', to: ROUTES.LOGIN },
    ],
  },
  {
    title: 'Bắt đầu',
    links: [
      { label: 'Tạo tài khoản miễn phí', to: ROUTES.REGISTER },
      { label: 'Khôi phục mật khẩu', to: ROUTES.FORGOT_PASSWORD },
    ],
  },
];

export function PublicLayout() {
  const { isAuthenticated, user } = useAuthStore();
  const location = useLocation();
  const mobileNav = useDisclosure();

  return (
    <div className="flex min-h-screen flex-col bg-[var(--color-bg-canvas)]">
      <header className="gs-glass sticky top-0 z-30 border-b border-[var(--color-border)]">
        <div className="mx-auto flex h-[var(--header-height)] max-w-7xl items-center justify-between gap-2 px-3 sm:px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-1 sm:gap-2.5">
            <IconButton
              label="Mở menu trang chủ"
              onClick={mobileNav.open}
              className="shrink-0 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </IconButton>
            <Link to={ROUTES.LANDING} className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
              <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-brand-action)] text-white min-[360px]:flex">
                <CalendarRange className="h-4.5 w-4.5" />
              </span>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-[var(--color-text-primary)] sm:text-base">
                  GROUPSYNC
                </span>
              </div>
            </Link>
          </div>

          <nav
            aria-label="Điều hướng công khai"
            className="hidden items-center gap-5 text-sm font-medium text-[var(--color-text-secondary)] lg:flex xl:gap-6"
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
            <ThemeToggle />

            {isAuthenticated ? (
              <ButtonLink
                to={user?.role === 'ADMIN' ? ROUTES.ADMIN_DASHBOARD : ROUTES.DASHBOARD}
                variant="primary-soft"
              >
                Vào ứng dụng
              </ButtonLink>
            ) : (
              <>
                <Link
                  to={ROUTES.LOGIN}
                  className="hidden whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-[var(--color-text-primary)] transition hover:bg-[var(--color-bg-elevated)] sm:inline-flex"
                >
                  Đăng nhập
                </Link>
                <ButtonLink
                  to={ROUTES.REGISTER}
                  variant={location.pathname === ROUTES.LANDING ? 'primary-soft' : 'primary'}
                >
                  Bắt đầu
                </ButtonLink>
              </>
            )}
          </div>
        </div>
      </header>

      <Drawer open={mobileNav.isOpen} onClose={mobileNav.close} title="GROUPSYNC" side="left">
        <nav className="flex flex-col gap-1.5 text-sm font-medium">
          {!isAuthenticated && (
            <Link
              to={ROUTES.LOGIN}
              onClick={mobileNav.close}
              className="rounded-lg px-3 py-2.5 font-semibold text-[var(--color-primary)] hover:bg-[var(--color-primary-soft)] sm:hidden"
            >
              Đăng nhập
            </Link>
          )}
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

      <footer className="border-t border-[var(--color-border)] bg-[var(--color-bg-surface)]">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-6 px-4 py-8 md:grid-cols-4 md:px-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,0.72fr)_minmax(0,1.25fr)_minmax(0,0.85fr)_minmax(0,0.88fr)]">
          <div className="col-span-2 space-y-3 md:col-span-4 lg:col-span-1">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--color-brand-action)] text-white">
                <CalendarRange className="h-4 w-4" />
              </span>
              <span className="text-base font-bold tracking-tight">GROUPSYNC</span>
            </div>
            <p className="max-w-sm text-xs leading-relaxed text-[var(--color-text-secondary)]">
              Tìm giờ rảnh chung và chốt lịch hẹn cùng nhóm.
            </p>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-1 text-xs text-[var(--color-text-secondary)]">
              <Globe aria-hidden="true" className="size-3 shrink-0 text-[var(--color-primary)]" />
              Múi giờ Việt Nam (GMT+7)
            </div>
          </div>

          {footerGroups.map(({ title, links }) => (
            <nav key={title} aria-label={title} className="min-w-0 space-y-2.5 text-xs">
              <h2 className="font-semibold text-[var(--color-text-primary)]">{title}</h2>
              <ul className="space-y-2 text-[var(--color-text-secondary)]">
                {links.map(({ label, to }) => (
                  <li key={to}>
                    <Link
                      to={to}
                      reloadDocument={to.startsWith('/#')}
                      className="hover:text-[var(--color-primary)]"
                    >
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}

          <section aria-labelledby="footer-contact" className="min-w-0 space-y-2.5 text-xs">
            <h2 id="footer-contact" className="font-semibold text-[var(--color-text-primary)]">
              Liên hệ
            </h2>
            <ul className="space-y-2 text-[var(--color-text-secondary)]">
              {contactChannels.map(({ label, href, icon: Icon }) => (
                <li key={label}>
                  {href ? (
                    <a href={href} className="inline-flex items-center gap-2 hover:text-[var(--color-primary)]">
                      <Icon aria-hidden="true" className="size-4 shrink-0 text-[var(--color-primary)]" />
                      {label}
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-2 text-[var(--color-text-muted)]">
                      <Icon aria-hidden="true" className="size-4 shrink-0" />
                      {label}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="border-t border-[var(--color-divider)] py-4">
          <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-2 px-4 text-xs text-[var(--color-text-muted)] md:px-6">
            <span>© {new Date().getFullYear()} GROUPSYNC</span>
            <span>Giao diện sáng và tối · Cài đặt ứng dụng (PWA)</span>
          </div>
        </div>
      </footer>
      {location.pathname === ROUTES.LANDING && <SyncyChatWidget />}
    </div>
  );
}
