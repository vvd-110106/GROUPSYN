import {
  Activity,
  Cpu,
  FileClock,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Shield,
  Users,
  UsersRound,
} from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { env } from '@/app/env';
import { useLogout } from '@/app/router/useLogout';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { Avatar, Badge, Drawer, Dropdown, IconButton, ThemeToggle } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { useDisclosure } from '@/hooks/useDisclosure';
import { useAuthStore } from '@/stores/authStore';

const ADMIN_GROUPS = [
  {
    title: 'Tổng quan',
    items: [{ label: 'Tổng quan quản trị', to: ROUTES.ADMIN_DASHBOARD, icon: LayoutDashboard }],
  },
  {
    title: 'Quản lý',
    items: [
      { label: 'Quản lý người dùng', to: ROUTES.ADMIN_USERS, icon: Users },
      { label: 'Quản lý nhóm', to: ROUTES.ADMIN_GROUPS, icon: UsersRound },
      { label: 'Phản hồi pilot', to: ROUTES.ADMIN_FEEDBACKS, icon: MessageSquare },
    ],
  },
  {
    title: 'Vận hành & AI',
    items: [
      { label: 'Mức sử dụng AI', to: ROUTES.ADMIN_AI_USAGE, icon: Cpu },
      { label: 'Trạng thái dịch vụ', to: ROUTES.ADMIN_HEALTH, icon: Activity },
      { label: 'Nhật ký quản trị', to: ROUTES.ADMIN_AUDIT_LOGS, icon: FileClock },
    ],
  },
];

function AdminNavLinks({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav className="space-y-5" aria-label="Điều hướng quản trị">
      {ADMIN_GROUPS.map((group) => (
        <div key={group.title} className="space-y-1">
          {!collapsed && (
            <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              {group.title}
            </div>
          )}
          {group.items.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={collapsed ? item.label : undefined}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-xl py-2 text-sm font-medium transition ${
                    collapsed ? 'justify-center px-2' : 'px-3'
                  } ${
                    isActive
                      ? 'bg-[var(--color-primary-soft)] font-semibold text-[var(--color-primary)] ring-1 ring-inset ring-[var(--color-primary)]/15'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)]'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span>{item.label}</span>}
              </NavLink>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function AdminLayout() {
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  const { requestLogout, logoutDialog } = useLogout();
  const mobileMenu = useDisclosure();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="flex min-h-screen bg-[var(--color-bg-canvas)]">
      <aside
        className={`hidden shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-bg-surface)] py-4 transition-[width] duration-200 lg:flex ${
          collapsed ? 'w-[var(--sidebar-collapsed-width)] px-2' : 'w-[var(--sidebar-width)] px-3.5'
        }`}
      >
        <div
          className={`mb-6 flex items-center ${
            collapsed ? 'justify-center' : 'justify-between px-1.5'
          }`}
        >
          <Link to={ROUTES.ADMIN_DASHBOARD} className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--color-brand-action)] text-white">
              <Shield className="h-4 w-4" />
            </span>
            {!collapsed && (
              <div>
                <div className="text-sm font-bold tracking-tight">GROUPSYNC</div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-primary)]">
                  Admin Console
                </div>
              </div>
            )}
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Thu gọn thanh quản trị"
              className="rounded-lg p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)]"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto">
          <AdminNavLinks collapsed={collapsed} />
        </div>

        <div className="mt-4 space-y-1.5 border-t border-[var(--color-border)] pt-3">
          {collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="Mở rộng thanh quản trị"
              className="flex w-full items-center justify-center rounded-xl py-2 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-elevated)]"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}
          <Link
            to={ROUTES.DASHBOARD}
            title="Về Workspace Người dùng"
            className={`flex items-center gap-2 rounded-xl py-2 text-xs font-medium text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)] ${
              collapsed ? 'justify-center px-2' : 'px-3'
            }`}
          >
            <LogOut className="h-3.5 w-3.5 shrink-0 rotate-180" />
            {!collapsed && <span>Về Workspace Người dùng</span>}
          </Link>
        </div>
      </aside>

      <Drawer open={mobileMenu.isOpen} onClose={mobileMenu.close} title="GROUPSYNC Admin" side="left">
        <div className="flex flex-col gap-4">
          <AdminNavLinks onNavigate={mobileMenu.close} />
          <div className="border-t border-[var(--color-border)] pt-3">
            <Link
              to={ROUTES.DASHBOARD}
              onClick={mobileMenu.close}
              className="flex items-center gap-2 rounded-xl bg-[var(--color-bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--color-text-primary)]"
            >
              <LogOut className="h-3.5 w-3.5 rotate-180" />
              Về Workspace Người dùng
            </Link>
          </div>
        </div>
      </Drawer>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="gs-glass sticky top-0 z-20 flex h-[var(--header-height)] items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <IconButton label="Mở menu quản trị" onClick={mobileMenu.open} className="lg:hidden">
              <Menu className="h-5 w-5" />
            </IconButton>
            <span className="min-w-0 truncate text-sm font-semibold">Cổng vận hành hệ thống</span>
            <span className="hidden shrink-0 md:inline-flex">
              <Badge tone="neutral" dot>Chỉ đọc metadata</Badge>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />

            <Dropdown
              align="right"
              triggerLabel="Mở menu tài khoản quản trị"
              trigger={
                <span className="flex cursor-pointer items-center gap-2 rounded-xl p-1 pr-2 transition hover:bg-[var(--color-bg-elevated)]">
                  <Avatar name={user?.fullName || 'Admin'} size="sm" />
                  <span className="hidden max-w-40 truncate text-sm font-medium sm:inline">
                    {user?.fullName || 'Quản trị viên'}
                  </span>
                </span>
              }
              items={[
                { label: 'Về Workspace Người dùng', onClick: () => navigate(ROUTES.DASHBOARD) },
                { label: 'Đăng xuất', onClick: requestLogout, danger: true },
              ]}
            />
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6">
          <div className="gs-page-enter mx-auto w-full max-w-6xl">
            {env.apiMode === 'mock' && (
              <p className="mb-3 text-xs text-[var(--color-text-muted)]">
                Môi trường phát triển có dữ liệu mô phỏng. Các thao tác thử có thể không được lưu.
              </p>
            )}
            <Outlet />
          </div>
        </main>
      </div>
      <ConfirmDialog {...logoutDialog} />
    </div>
  );
}
