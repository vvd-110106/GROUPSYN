import { useInfiniteQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarClock,
  CheckCheck,
  CheckSquare,
  Clock,
  Navigation,
  RefreshCw,
  Settings,
  UserPlus,
  Vote,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, EmptyState, Modal, Skeleton, Tabs } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { notificationsApi } from '@/services/endpoints/notifications.api';
import { useAuthStore } from '@/stores/authStore';
import { useNotifications } from './useNotifications';
import type { NotificationDto, NotificationType } from '@/types/notification';
import { formatDateTimeInTimeZone, resolveDisplayTimeZone } from '@/utils/format';

const TYPE_META: Record<
  NotificationType,
  {
    label: string;
    tone: 'primary' | 'ai' | 'warning' | 'danger' | 'success' | 'info' | 'neutral';
    icon: typeof Bell;
    iconBg: string;
  }
> = {
  EVENT_REMINDER: {
    label: 'Sắp đến giờ sự kiện',
    tone: 'primary',
    icon: CalendarClock,
    iconBg: 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]',
  },
  DEPARTURE_REMINDER: {
    label: 'Sắp đến giờ xuất phát',
    tone: 'ai',
    icon: Navigation,
    iconBg: 'bg-[var(--color-ai-soft)] text-[var(--color-ai-accent)]',
  },
  TRAVEL_INSUFFICIENT: {
    label: 'Không đủ giờ di chuyển',
    tone: 'warning',
    icon: AlertTriangle,
    iconBg: 'bg-[var(--color-warning-soft)] text-[var(--color-warning)]',
  },
  SCHEDULE_CONFLICT: {
    label: 'Xung đột lịch cá nhân',
    tone: 'danger',
    icon: Clock,
    iconBg: 'bg-[var(--color-danger-soft)] text-[var(--color-danger)]',
  },
  POLL_FINALIZED: {
    label: 'Lịch nhóm được chốt',
    tone: 'success',
    icon: Vote,
    iconBg: 'bg-[var(--color-success-soft)] text-[var(--color-success)]',
  },
  PLAN_CHANGED: {
    label: 'Kế hoạch nhóm thay đổi',
    tone: 'info',
    icon: RefreshCw,
    iconBg: 'bg-[var(--color-info-soft)] text-[var(--color-info)]',
  },
  CHECKLIST_ASSIGNED: {
    label: 'Công việc sắp đến hạn',
    tone: 'warning',
    icon: CheckSquare,
    iconBg: 'bg-[var(--color-warning-soft)] text-[var(--color-warning)]',
  },
  GROUP_INVITE: {
    label: 'Lời mời tham gia nhóm',
    tone: 'primary',
    icon: UserPlus,
    iconBg: 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]',
  },
  SYSTEM: {
    label: 'Hệ thống',
    tone: 'neutral',
    icon: Bell,
    iconBg: 'bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)]',
  },
};

export function NotificationsPage() {
  const version = useAuthStore((state) => state.sessionVersion);
  return <Inbox key={version} />;
}

function Inbox() {
  const userTimeZone = useAuthStore((state) => state.user?.timezone);
  const displayTimeZone = resolveDisplayTimeZone(userTimeZone);
  const [filter, setFilter] = useState('all');
  const [detailTarget, setDetailTarget] = useState<NotificationDto | null>(null);
  const { query, queryKey, items, unreadCount, total, markRead, markAllRead, openNotification } = useNotifications();
  const [expanded, setExpanded] = useState(false);
  const unreadOnly = filter === 'unread';
  const history = useInfiniteQuery({
    queryKey: [...queryKey, 'history', unreadOnly, items[0]?.id, unreadOnly ? unreadCount : total],
    initialPageParam: unreadOnly ? 0 : 1,
    enabled: !!query.data && (unreadOnly || (expanded && query.data.hasNext)),
    queryFn: ({ pageParam, signal }) => notificationsApi.list(pageParam, signal, unreadOnly),
    getNextPageParam: (last, _pages, page) => last.hasNext ? page + 1 : undefined,
    gcTime: 0,
    retry: false,
  });
  const older = history.data?.pages.flatMap((page) => page.items) ?? [];
  const notifications = unreadOnly ? older : [...items, ...older];
  const hasMore = history.data ? history.hasNextPage : !unreadOnly && query.data?.hasNext;

  const filtered = notifications.filter((n) => {
    if (filter === 'travel') {
      return (
        n.type === 'DEPARTURE_REMINDER' ||
        n.type === 'TRAVEL_INSUFFICIENT' ||
        n.type === 'SCHEDULE_CONFLICT'
      );
    }
    if (filter === 'reminder') return n.type === 'EVENT_REMINDER' || n.type === 'CHECKLIST_ASSIGNED';
    if (filter === 'group') {
      return n.type === 'GROUP_INVITE' || n.type === 'POLL_FINALIZED' || n.type === 'PLAN_CHANGED';
    }
    return true;
  });

  function handleOpenDetail(n: NotificationDto) {
    setDetailTarget(n);
    if (!n.read && !markRead.isPending) {
      markRead.mutate(n.id, {
        onSuccess: () => setDetailTarget((current) => current?.id === n.id ? { ...n, read: true } : current),
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="gs-page-title">Trung tâm thông báo</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Xem lại lời nhắc và các cập nhật mới nhất của bạn.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link to={ROUTES.SETTINGS}>
            <Button variant="secondary" size="sm">
              <Settings className="h-4 w-4" />
              Cài đặt nhắc nhở
            </Button>
          </Link>
          {unreadCount > 0 && (
            <Button
              variant="secondary"
              size="sm"
              loading={markAllRead.isPending}
              onClick={() => markAllRead.mutate()}
            >
              <CheckCheck className="h-4 w-4" />
              Đánh dấu tất cả đã đọc ({unreadCount})
            </Button>
          )}
        </div>
      </div>

      <Tabs
        activeKey={filter}
        onChange={setFilter}
        items={[
          { key: 'all', label: `Tất cả (${total})` },
          { key: 'unread', label: `Chưa đọc (${unreadCount})` },
          { key: 'travel', label: 'Di chuyển & Xung đột' },
          { key: 'reminder', label: 'Nhắc lịch & Việc' },
          { key: 'group', label: 'Nhóm & Kế hoạch' },
        ]}
      />

      {(query.isError || history.isError) && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          Chưa tải được thông báo.
          <Button variant="secondary" size="sm" onClick={() => void (query.isError ? query : history).refetch()}>
            Thử lại
          </Button>
        </div>
      )}
      {query.isLoading || (unreadOnly && history.isLoading) ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : (query.isError || history.isError) && !filtered.length ? null : filtered.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-6 w-6" />}
          title={hasMore ? 'Chưa có kết quả trong các mục đã tải' : 'Không có thông báo nào'}
          description={hasMore ? 'Chọn xem thêm để tìm trong các thông báo cũ hơn.' : 'Các thông báo mới sẽ xuất hiện tại đây.'}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((n) => {
            const meta = TYPE_META[n.type] || TYPE_META.SYSTEM;
            const Icon = meta.icon;
            return (
              <Card
                key={n.id}
                interactive
                className={`flex flex-col justify-between gap-3 lg:flex-row lg:items-center ${
                  n.read
                    ? ''
                    : 'border-l-4 border-l-[var(--color-primary)] border-[var(--color-primary)]/35 bg-[var(--color-primary-soft)]/25'
                }`}
              >
                <div className="flex min-w-0 items-start gap-3 [overflow-wrap:anywhere]">
                  <span
                    className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${meta.iconBg}`}
                  >
                    <Icon className="h-4.5 w-4.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.read && (
                        <span
                          aria-label="Chưa đọc"
                          className="h-2 w-2 shrink-0 rounded-full bg-[var(--color-primary)]"
                        />
                      )}
                      <h2 className="text-sm font-semibold">{n.title}</h2>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                      {n.body}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--color-text-muted)] tabular-nums">
                      {formatDateTimeInTimeZone(n.createdAt, displayTimeZone)}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button size="sm" variant="secondary" onClick={() => handleOpenDetail(n)}>
                    Chi tiết
                  </Button>
                  {!n.read && (
                    <Button size="sm" variant="ghost" disabled={markRead.isPending}
                      onClick={() => markRead.mutate(n.id)}>Đánh dấu đã đọc</Button>
                  )}
                  {(n.referenceType === 'EVENT' || n.relatedPath) && (
                    <Button size="sm" onClick={() => openNotification(n)}>
                      {n.referenceType === 'EVENT' ? 'Mở sự kiện' : 'Mở liên kết'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {hasMore && !history.isError && (
        <div className="text-center">
          <Button variant="secondary" loading={history.isFetching} disabled={query.isFetching}
            onClick={() => history.data ? void history.fetchNextPage() : setExpanded(true)}>
            Xem thêm thông báo
          </Button>
        </div>
      )}

      <Modal
        open={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        title={detailTarget?.title || 'Chi tiết thông báo'}
        size="sm"
      >
        {detailTarget && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <Badge tone={(TYPE_META[detailTarget.type] || TYPE_META.SYSTEM).tone}>
                {(TYPE_META[detailTarget.type] || TYPE_META.SYSTEM).label}
              </Badge>
              <span className="text-xs text-[var(--color-text-muted)] tabular-nums">
                {formatDateTimeInTimeZone(detailTarget.createdAt, displayTimeZone)}
              </span>
            </div>
            <p className="text-sm [overflow-wrap:anywhere] leading-relaxed text-[var(--color-text-secondary)]">
              {detailTarget.body}
            </p>
            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-border)] pt-3">
              <Button variant="secondary" size="sm" onClick={() => setDetailTarget(null)}>
                Đóng
              </Button>
              {(detailTarget.referenceType === 'EVENT' || detailTarget.relatedPath) && (
                <Button
                  size="sm"
                  disabled={markRead.isPending}
                  onClick={() => {
                    openNotification(detailTarget);
                    setDetailTarget(null);
                  }}
                >
                  Mở sự kiện liên quan
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
