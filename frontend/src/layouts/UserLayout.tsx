import { useNotifications } from '@/features/notifications/useNotifications';
import {
  BarChart3,
  Bell,
  Calendar,
  CalendarRange,
  Compass,
  Download,
  LayoutDashboard,
  Menu,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Shield,
  Sparkles,
  Users,
  WifiOff,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { env } from '@/app/env';
import { useLogout } from '@/app/router/useLogout';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { SyncyChatWidget } from '@/components/ai';
import { PilotFeedbackModal } from '@/components/feedback/PilotFeedbackModal';
import { PwaInstallModal } from '@/components/pwa/PwaInstallModal';
import { Avatar, Button, Drawer, Dropdown, IconButton, Input, Modal, Popover, ThemeToggle } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { useThemeStore } from '@/stores/themeStore';
import { useDisclosure } from '@/hooks/useDisclosure';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useAuthStore } from '@/stores/authStore';
import { formatDateTimeInTimeZone, resolveDisplayTimeZone } from '@/utils/format';

const NAV_GROUPS = [
  {
    title: 'Không gian chính',
    items: [
      { label: 'Tổng quan', to: ROUTES.DASHBOARD, icon: LayoutDashboard },
      { label: 'Lịch cá nhân', to: ROUTES.CALENDAR, icon: Calendar },
    ],
  },
  {
    title: 'Cộng tác & Kế hoạch',
    items: [
      { label: 'Nhóm của tôi', to: ROUTES.GROUPS, icon: Users },
      { label: 'Khám phá', to: ROUTES.DISCOVER, icon: Compass },
      { label: 'Lịch trình AI', to: ROUTES.ITINERARIES, icon: Sparkles },
    ],
  },
  {
    title: 'Hệ thống',
    items: [
      { label: 'Thống kê', to: ROUTES.ANALYTICS, icon: BarChart3 },
      { label: 'Thông báo', to: ROUTES.NOTIFICATIONS, icon: Bell },
      { label: 'Cài đặt', to: ROUTES.SETTINGS, icon: Settings },
    ],
  },
];

const mobileBottomItems = [
  { label: 'Tổng quan', to: ROUTES.DASHBOARD, icon: LayoutDashboard },
  { label: 'Lịch', to: ROUTES.CALENDAR, icon: Calendar },
  { label: 'Nhóm', to: ROUTES.GROUPS, icon: Users },
  { label: 'Khám phá', to: ROUTES.DISCOVER, icon: Compass },
  { label: 'Lịch trình', to: ROUTES.ITINERARIES, icon: Sparkles },
];

function UserNavLinks({
  unreadCount,
  collapsed = false,
  onNavigate,
}: {
  unreadCount: number;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav className="space-y-5" aria-label="Điều hướng người dùng">
      {NAV_GROUPS.map((group) => (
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
                  `group flex items-center rounded-xl py-2 text-sm font-medium transition ${
                    collapsed ? 'justify-center px-2' : 'justify-between px-3'
                  } ${
                    isActive
                      ? 'bg-[var(--color-primary-soft)] font-semibold text-[var(--color-primary)] ring-1 ring-inset ring-[var(--color-primary)]/15'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)]'
                  }`
                }
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span>{item.label}</span>}
                </span>
                {!collapsed && item.to === ROUTES.NOTIFICATIONS && unreadCount > 0 && (
                  <span className="rounded-full bg-[var(--color-danger)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-on-danger)] tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </NavLink>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function UserLayout() {
  const toggleMode = useThemeStore((state) => state.toggleMode);
  const user = useAuthStore((state) => state.user);
  const displayTimeZone = resolveDisplayTimeZone(user?.timezone);
  const { requestLogout, logoutDialog } = useLogout();
  const navigate = useNavigate();
  const location = useLocation();
  const isOnline = useOnlineStatus();
  const mobileMenu = useDisclosure();
  const feedbackModal = useDisclosure();
  const pwaModal = useDisclosure();
  const commandPalette = useDisclosure();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (commandPalette.isOpen) commandPalette.close();
        else {
          setCommandQuery('');
          commandPalette.open();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandPalette]);

  const { query: inbox, items: notifications, markAllRead, unreadCount, openNotification } = useNotifications(true);

  const quickCommands = useMemo(
    () => [
      { label: 'Đến Tổng quan (Dashboard)', hint: 'Trang chủ làm việc', action: () => navigate(ROUTES.DASHBOARD) },
      { label: 'Mở Lịch cá nhân & Di chuyển thông minh', hint: 'Lịch ngày / tuần / tháng', action: () => navigate(ROUTES.CALENDAR) },
      { label: 'Chia sẻ lịch công khai (.ics)', hint: 'Liên kết Rảnh / Bận', action: () => navigate(ROUTES.CALENDAR_SHARE) },
      { label: 'Mở Nhóm của tôi', hint: 'Heatmap & Bình chọn', action: () => navigate(ROUTES.GROUPS) },
      { label: 'Khám phá địa điểm đề xuất', hint: 'Gợi ý thông minh', action: () => navigate(ROUTES.DISCOVER) },
      { label: 'Tạo kế hoạch mới bằng AI', hint: 'AI Planner', action: () => navigate(ROUTES.ITINERARY_NEW) },
      { label: 'Xem Thống kê thời gian', hint: 'Biểu đồ phân bổ', action: () => navigate(ROUTES.ANALYTICS) },
      { label: 'Trung tâm thông báo', hint: 'Cảnh báo & Nhắc lịch', action: () => navigate(ROUTES.NOTIFICATIONS) },
      { label: 'Hồ sơ, Địa điểm thường xuyên & Cài đặt PWA', hint: 'Tùy chỉnh cá nhân', action: () => navigate(ROUTES.SETTINGS) },
      { label: 'Cài đặt ứng dụng GROUPSYNC (PWA)', hint: 'Hỗ trợ điện thoại & máy tính', action: pwaModal.open },
      { label: 'Chuyển chế độ Sáng / Tối', hint: 'Giao diện', action: toggleMode },
    ],
    [navigate, pwaModal.open, toggleMode],
  );

  const filteredCommands = useMemo(() => {
    const q = commandQuery.trim().toLowerCase();
    if (!q) return quickCommands;
    return quickCommands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q),
    );
  }, [commandQuery, quickCommands]);

  return (
    <div className="flex min-h-screen bg-[var(--color-bg-canvas)]">
      <aside
        className={`hidden shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-bg-surface)] py-4 transition-[width] duration-200 lg:flex ${
          sidebarCollapsed ? 'w-[var(--sidebar-collapsed-width)] px-2' : 'w-[var(--sidebar-width)] px-3.5'
        }`}
      >
        <div
          className={`mb-6 flex items-center ${
            sidebarCollapsed ? 'justify-center' : 'justify-between px-1.5'
          }`}
        >
          <Link to={ROUTES.DASHBOARD} className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--color-brand-action)] text-white">
              <CalendarRange className="h-4 w-4" />
            </span>
            {!sidebarCollapsed && <span className="text-base font-bold tracking-tight">GROUPSYNC</span>}
          </Link>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Thu gọn thanh điều hướng"
              className="rounded-lg p-1.5 text-[var(--color-text-muted)] transition hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)]"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto">
          <UserNavLinks unreadCount={unreadCount} collapsed={sidebarCollapsed} />
        </div>

        <div className="mt-4 space-y-1.5 border-t border-[var(--color-border)] pt-3">
          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Mở rộng thanh điều hướng"
              className="flex w-full items-center justify-center rounded-xl py-2 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-elevated)]"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            title="Cài đặt GROUPSYNC"
            onClick={pwaModal.open}
            className={`flex w-full items-center gap-2.5 rounded-xl py-2 text-sm font-medium text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)] ${
              sidebarCollapsed ? 'justify-center px-2' : 'px-3'
            }`}
          >
            <Download className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
            {!sidebarCollapsed && <span>Cài đặt GROUPSYNC</span>}
          </button>
          <button
            type="button"
            title="Gửi phản hồi Pilot"
            onClick={feedbackModal.open}
            className={`flex w-full items-center gap-2.5 rounded-xl py-2 text-sm font-medium text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)] ${
              sidebarCollapsed ? 'justify-center px-2' : 'px-3'
            }`}
          >
            <MessageSquarePlus className="h-4 w-4 shrink-0 text-[var(--color-ai-accent)]" />
            {!sidebarCollapsed && <span>Gửi phản hồi Pilot</span>}
          </button>
          {user?.role === 'ADMIN' && (
            <Link
              to={ROUTES.ADMIN_DASHBOARD}
              title="Admin Portal"
              className={`flex w-full items-center gap-2.5 rounded-xl bg-[var(--color-primary-soft)] py-2 text-sm font-medium text-[var(--color-primary)] transition hover:opacity-90 ${
                sidebarCollapsed ? 'justify-center px-2' : 'px-3'
              }`}
            >
              <Shield className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span>Admin Portal</span>}
            </Link>
          )}
        </div>
      </aside>

      <Drawer open={mobileMenu.isOpen} onClose={mobileMenu.close} title="GROUPSYNC" side="left">
        <div className="flex flex-col gap-4">
          <UserNavLinks unreadCount={unreadCount} onNavigate={mobileMenu.close} />
          <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={() => {
                mobileMenu.close();
                pwaModal.open();
              }}
            >
              <Download className="h-4 w-4" />
              Cài đặt GROUPSYNC
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={() => {
                mobileMenu.close();
                feedbackModal.open();
              }}
            >
              <MessageSquarePlus className="h-4 w-4" />
              Gửi phản hồi Pilot
            </Button>
          </div>
        </div>
      </Drawer>

      <div className="flex min-w-0 flex-1 flex-col">
        {!isOnline && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 bg-[var(--color-warning)] px-4 py-1.5 text-xs font-medium text-white"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>
              Bạn đang ngoại tuyến. Dữ liệu mới có thể chưa được đồng bộ lên hệ thống.
            </span>
          </div>
        )}

        <header className="gs-glass sticky top-0 z-20 flex h-[var(--header-height)] items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 md:px-6">
          <div className="flex items-center gap-2.5">
            <IconButton label="Mở menu điều hướng" onClick={mobileMenu.open} className="lg:hidden">
              <Menu className="h-5 w-5" />
            </IconButton>

            <button
              type="button"
              onClick={() => {
                setCommandQuery('');
                commandPalette.open();
              }}
              aria-label="Tìm nhanh tính năng hoặc trang"
              className="hidden h-9 items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 text-xs text-[var(--color-text-muted)] shadow-xs transition hover:border-[var(--color-border-strong)] hover:text-[var(--color-text-primary)] sm:inline-flex"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Tìm nhanh tính năng hoặc trang...</span>
              <span className="lg:hidden">Tìm nhanh</span>
              <kbd className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-elevated)] px-1.5 py-0.5 text-[10px] font-semibold">
                Ctrl K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Link to={ROUTES.ITINERARY_NEW} className="hidden md:inline-flex">
              <Button variant="ai" size="sm">
                <Sparkles className="h-3.5 w-3.5" />
                Tạo kế hoạch AI
              </Button>
            </Link>

            <ThemeToggle />

            <Popover
              align="right"
              key={location.key}
              triggerLabel={unreadCount ? `Xem nhanh thông báo, ${unreadCount} chưa đọc` : 'Xem nhanh thông báo'}
              trigger={
                <span className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)]">
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-[var(--color-danger)] px-1 text-center text-[10px] font-semibold leading-4 text-white">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </span>
              }
            >
              <div className="w-[min(20rem,calc(100vw-8rem))] [overflow-wrap:anywhere]">
                <div className="mb-2 flex items-center justify-between border-b border-[var(--color-border)] pb-2">
                  <span className="text-sm font-semibold">Thông báo ({unreadCount})</span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      disabled={markAllRead.isPending}
                      onClick={() => markAllRead.mutate()}
                      className="text-xs font-medium text-[var(--color-primary)] hover:underline"
                    >
                      Đọc tất cả
                    </button>
                  )}
                </div>
                <div className="max-h-72 space-y-1.5 overflow-y-auto">
                  {inbox.isLoading && <p className="text-sm">Đang tải thông báo…</p>}
                  {inbox.isError && (
                    <button className="text-sm text-[var(--color-primary)]" onClick={() => void inbox.refetch()}>
                      Chưa tải được thông báo. Thử lại
                    </button>
                  )}
                  {inbox.isSuccess && !notifications.length && <p className="text-sm">Chưa có thông báo.</p>}
                  {notifications.slice(0, 5).map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => openNotification(n)}
                      className={`block w-full rounded-xl p-2.5 text-left text-xs transition hover:bg-[var(--color-bg-elevated)] ${
                        n.read
                          ? 'text-[var(--color-text-secondary)]'
                          : 'bg-[var(--color-primary-soft)] text-[var(--color-text-primary)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span className="min-w-0">{n.title}</span>
                        {!n.read && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--color-primary)]" />
                        )}
                      </div>
                      <p className="mt-0.5 opacity-90">{n.body}</p>
                      <div className="mt-1 text-xs opacity-70">
                        {formatDateTimeInTimeZone(n.createdAt, displayTimeZone)}
                      </div>
                    </button>
                  ))}
                </div>
                <div className="mt-2 border-t border-[var(--color-border)] pt-2 text-center">
                  <Link
                    to={ROUTES.NOTIFICATIONS}
                    className="text-xs font-medium text-[var(--color-primary)] hover:underline"
                  >
                    Xem tất cả thông báo
                  </Link>
                </div>
              </div>
            </Popover>

            <Dropdown
              align="right"
              triggerLabel="Mở menu tài khoản"
              trigger={
                <span className="flex cursor-pointer items-center gap-2 rounded-xl border border-transparent p-1 pr-2 transition hover:border-[var(--color-border)] hover:bg-[var(--color-bg-elevated)]">
                  <Avatar name={user?.fullName || 'Tài khoản'} size="sm" />
                  <span className="hidden max-w-[120px] truncate text-sm font-medium lg:inline">
                    {user?.fullName || 'Tài khoản'}
                  </span>
                </span>
              }
              items={[
                { label: 'Hồ sơ & Cài đặt', onClick: () => navigate(ROUTES.SETTINGS) },
                { label: 'Cài đặt GROUPSYNC (PWA)', onClick: pwaModal.open },
                { label: 'Gửi phản hồi Pilot', onClick: feedbackModal.open },
                ...(user?.role === 'ADMIN'
                  ? [{ label: 'Chuyển sang Admin Portal', onClick: () => navigate(ROUTES.ADMIN_DASHBOARD) }]
                  : []),
                { label: 'Đăng xuất', onClick: requestLogout, danger: true },
              ]}
            />
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 pb-[calc(var(--mobile-nav-height)+var(--safe-bottom)+5rem)] md:p-6 md:pb-24">
          <div className="gs-page-enter mx-auto w-full max-w-6xl">
            {env.apiMode === 'mock' && <p className="mb-3 text-xs">Môi trường phát triển có dữ liệu mô phỏng. Các thao tác thử có thể không được lưu.</p>}
            <Outlet />
          </div>
        </main>

        <nav
          aria-label="Điều hướng nhanh di động"
          className="gs-glass fixed inset-x-0 bottom-0 z-20 flex h-[calc(var(--mobile-nav-height)+var(--safe-bottom))] items-center justify-around border-t border-[var(--color-border)] px-2 pb-[var(--safe-bottom)] md:hidden"
        >
          {mobileBottomItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[11px] font-medium transition ${
                    isActive
                      ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                      : 'text-[var(--color-text-secondary)]'
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <Modal
        open={commandPalette.isOpen}
        onClose={commandPalette.close}
        title="Đi tới nhanh (Command Palette)"
        size="sm"
      >
        <div className="space-y-3">
          <Input
            autoFocus
            value={commandQuery}
            onChange={(e) => setCommandQuery(e.target.value)}
            placeholder="Nhập tên trang hoặc thao tác..."
          />
          <div className="max-h-72 divide-y divide-[var(--color-divider)] overflow-y-auto">
            {filteredCommands.map((cmd) => (
              <button
                key={cmd.label}
                type="button"
                onClick={() => {
                  commandPalette.close();
                  cmd.action();
                }}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2.5 text-left text-sm transition hover:bg-[var(--color-bg-elevated)]"
              >
                <span className="font-medium">{cmd.label}</span>
                <span className="shrink-0 text-xs text-[var(--color-text-muted)]">{cmd.hint}</span>
              </button>
            ))}
            {filteredCommands.length === 0 && (
              <p className="py-6 text-center text-xs text-[var(--color-text-secondary)]">
                Không tìm thấy lệnh phù hợp.
              </p>
            )}
          </div>
        </div>
      </Modal>

      <PilotFeedbackModal open={feedbackModal.isOpen} onClose={feedbackModal.close} />
      <ConfirmDialog {...logoutDialog} />
      <PwaInstallModal open={pwaModal.isOpen} onClose={pwaModal.close} />
      <SyncyChatWidget mobileAboveNav />
    </div>
  );
}
