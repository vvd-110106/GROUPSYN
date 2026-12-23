import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Clock, Cpu, Lock, MessageSquare, Users, UsersRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ErrorState } from '@/components/feedback/ErrorState';
import { Alert, AnimatedNumber, Badge, Card, Skeleton } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { adminApi } from '@/services/endpoints/admin.api';
import { useAuthStore } from '@/stores/authStore';
import type { AdminDashboardDto, AuditLogDto } from '@/types/admin';
import type { NormalizedApiError, PageResponse } from '@/types/api';
import { formatDateTimeInTimeZone, resolveDisplayTimeZone } from '@/utils/format';

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'var(--color-bg-surface)',
  borderColor: 'var(--color-border)',
  borderRadius: '12px',
  color: 'var(--color-text-primary)',
  fontSize: '12px',
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  USER_LOCKED: 'Khóa tài khoản',
  USER_UNLOCKED: 'Mở khóa tài khoản',
  SESSION_REVOKED: 'Thu hồi phiên',
  FEEDBACK_UPDATED: 'Cập nhật phản hồi',
  AI_QUOTA_CHECKED: 'Kiểm tra hạn mức AI',
};

function auditActionTone(action: string): 'danger' | 'warning' | 'primary' {
  if (action === 'USER_LOCKED') return 'danger';
  if (action === 'SESSION_REVOKED') return 'warning';
  return 'primary';
}

function shouldRetryAdminQuery(failureCount: number, error: NormalizedApiError): boolean {
  return (
    error.status !== 400 &&
    error.status !== 401 &&
    error.status !== 403 &&
    error.status !== 404 &&
    failureCount < 1
  );
}

export function AdminDashboardPage() {
  const userTimeZone = useAuthStore((s) => s.user?.timezone);
  const displayTimeZone = resolveDisplayTimeZone(userTimeZone);
  const {
    data: stats,
    isPending: statsPending,
    error: statsError,
    refetch: refetchStats,
  } = useQuery<AdminDashboardDto, NormalizedApiError>({
    queryKey: ['admin', 'dashboard'],
    queryFn: ({ signal }) => adminApi.dashboard(signal),
    retry: shouldRetryAdminQuery,
  });

  const {
    data: logsPage,
    isPending: logsPending,
    error: logsError,
    refetch: refetchLogs,
  } = useQuery<PageResponse<AuditLogDto>, NormalizedApiError>({
    queryKey: ['admin', 'audit-logs', 'recent'],
    queryFn: ({ signal }) =>
      adminApi.listAuditLogs({ page: 0, size: 5, sort: 'createdAt,desc' }, signal),
    retry: shouldRetryAdminQuery,
  });

  const isForbidden = statsError?.status === 403 || logsError?.status === 403;

  if (isForbidden) {
    return (
      <div className="space-y-4">
        <h1 className="gs-page-title">Tổng quan quản trị</h1>
        <Alert variant="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {statsError?.message ||
                logsError?.message ||
                'Bạn không có quyền truy cập bảng điều khiển quản trị (403).'}
            </span>
            <Link to={ROUTES.FORBIDDEN} className="text-xs font-semibold underline">
              Xem chi tiết quyền truy cập
            </Link>
          </div>
        </Alert>
      </div>
    );
  }

  const dailyTrend = stats?.dailyTrend ?? [];
  const hasTrendActivity = dailyTrend.some((point) => point.aiCalls > 0 || point.newUsers > 0);

  const kpis = stats
    ? [
        {
          label: 'Tổng người dùng',
          value: stats.totalUsers,
          sub: `${stats.activeUsers} đang hoạt động`,
          icon: Users,
          tone: 'text-[var(--color-primary)] bg-[var(--color-primary-soft)]',
        },
        {
          label: 'Tài khoản bị khóa',
          value: stats.lockedUsers,
          sub: 'Đã thu hồi toàn bộ phiên',
          icon: Lock,
          tone: 'text-[var(--color-danger)] bg-[var(--color-danger-soft)]',
        },
        {
          label: 'Tổng số nhóm',
          value: stats.totalGroups,
          sub: 'Chỉ đọc metadata',
          icon: UsersRound,
          tone: 'text-[var(--color-info)] bg-[var(--color-info-soft)]',
        },
        {
          label: 'Lượt gọi AI hôm nay',
          value: stats.aiCallsToday,
          sub: `${stats.newFeedbackCount} phản hồi mới`,
          icon: Cpu,
          tone: 'text-[var(--color-ai-accent)] bg-[var(--color-ai-soft)]',
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0">
          <h1 className="gs-page-title">Tổng quan quản trị</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Giám sát người dùng, metadata nhóm, hạn mức AI và nhật ký vận hành hệ thống.
          </p>
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>
              Thống kê trong ngày và xu hướng 7 ngày tính theo mốc UTC (00:00 UTC = 07:00 giờ Việt
              Nam).
            </span>
          </p>
        </div>
        <Link
          to={ROUTES.ADMIN_FEEDBACKS}
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-primary)] transition hover:bg-[var(--color-bg-elevated)]"
        >
          <MessageSquare className="h-3.5 w-3.5" />
          Phản hồi pilot mới ({stats?.newFeedbackCount ?? 0})
        </Link>
      </div>

      {!statsError &&
        (statsPending || !stats ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <Card key={idx} className="space-y-2.5">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-7 w-16" />
                <Skeleton className="h-3 w-36" />
              </Card>
            ))}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {kpis.map((kpi) => {
              const Icon = kpi.icon;
              return (
                <Card key={kpi.label} interactive className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-[var(--color-text-secondary)]">
                      {kpi.label}
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums">
                      <AnimatedNumber value={kpi.value} />
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[var(--color-text-muted)]">
                      {kpi.sub}
                    </p>
                  </div>
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${kpi.tone}`}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                </Card>
              );
            })}
          </div>
        ))}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="min-w-0 space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Xu hướng 7 ngày gần nhất (UTC)</h2>
            <Badge tone="neutral">UTC</Badge>
          </div>

          {statsError ? (
            <ErrorState
              title="Không thể tải số liệu tổng quan và xu hướng 7 ngày"
              message={statsError.message || 'Đã xảy ra lỗi khi tải số liệu quản trị.'}
              onRetry={() => void refetchStats()}
            />
          ) : statsPending ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <div className="space-y-3">
              {!hasTrendActivity && (
                <p className="rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs text-[var(--color-text-secondary)]">
                  Chưa có lượt gọi AI hoặc người dùng mới nào trong 7 ngày UTC gần nhất.
                </p>
              )}
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
                  <AreaChart data={dailyTrend}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="var(--color-border)"
                    />
                    <XAxis dataKey="date" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis
                      allowDecimals={false}
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                      width={32}
                    />
                    <ReTooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      itemStyle={{ color: 'var(--color-text-primary)' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Area
                      type="monotone"
                      dataKey="newUsers"
                      name="Người dùng mới"
                      stroke="var(--color-primary)"
                      fill="var(--color-primary)"
                      fillOpacity={0.14}
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="aiCalls"
                      name="Lượt gọi AI"
                      stroke="var(--color-chart-ai)"
                      fill="var(--color-chart-ai)"
                      fillOpacity={0.18}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </Card>

        <Card className="min-w-0 space-y-4 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Nhật ký quản trị gần đây</h2>
            <Link
              to={ROUTES.ADMIN_AUDIT_LOGS}
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--color-primary)] hover:underline"
            >
              Xem tất cả
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {logsError ? (
            <ErrorState
              title="Không thể tải nhật ký gần đây"
              message={logsError.message || 'Vui lòng thử lại sau.'}
              onRetry={() => void refetchLogs()}
            />
          ) : logsPending ? (
            <div className="space-y-2.5">
              {[0, 1, 2].map((idx) => (
                <Skeleton key={idx} className="h-14 w-full" />
              ))}
            </div>
          ) : !logsPage || logsPage.items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] px-4 py-8 text-center">
              <p className="text-sm font-medium text-[var(--color-text-primary)]">
                Chưa có nhật ký quản trị nào.
              </p>
              <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                Các thao tác khóa, mở khóa tài khoản hoặc quản trị sẽ được ghi nhận tự động tại đây.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--color-border)]">
              {logsPage.items.map((log) => (
                <div key={log.id} className="space-y-1 py-2.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge tone={auditActionTone(log.action)}>
                      {AUDIT_ACTION_LABELS[log.action] || log.action}
                    </Badge>
                    <span className="text-[11px] text-[var(--color-text-muted)] tabular-nums">
                      {formatDateTimeInTimeZone(log.createdAt, displayTimeZone)}
                    </span>
                  </div>
                  <p className="wrap-anywhere text-xs text-[var(--color-text-primary)]">
                    {log.reason || `${log.targetType} #${log.targetId}`}
                  </p>
                  <p className="wrap-anywhere text-[11px] text-[var(--color-text-muted)]">
                    {log.actorEmail} · {log.targetType} #{log.targetId}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
