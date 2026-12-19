import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Cpu, Lock, MessageSquare, Users, UsersRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AnimatedNumber, Badge, Card } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { adminApi } from '@/services/endpoints/admin.api';
import { formatDateTime } from '@/utils/format';

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'var(--color-bg-surface)',
  borderColor: 'var(--color-border)',
  borderRadius: '12px',
  color: 'var(--color-text-primary)',
  fontSize: '12px',
};

export function AdminDashboardPage() {
  const { data: stats, isError } = useQuery({
    queryKey: ['admin', 'dashboard'],
    queryFn: adminApi.dashboard,
  });

  const { data: logsPage, isError: logsError } = useQuery({
    queryKey: ['admin', 'audit-logs', 'recent'],
    queryFn: () => adminApi.listAuditLogs({ page: 0, size: 5 }),
  });

  if (isError || logsError || !stats || !logsPage) {
    return <div className="space-y-4"><h1 className="gs-page-title">Tổng quan quản trị</h1>
      {isError || logsError ? <p role="alert">Không thể tải dữ liệu quản trị.</p> : <p>Đang tải…</p>}
    </div>;
  }
  const kpis = [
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
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <h1 className="gs-page-title">Tổng quan quản trị</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Giám sát người dùng, metadata nhóm, hạn mức AI và trạng thái vận hành hệ thống.
          </p>
        </div>
        <Link
          to={ROUTES.ADMIN_FEEDBACKS}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-primary)] shadow-xs transition hover:bg-[var(--color-bg-elevated)]"
        >
          <MessageSquare className="h-3.5 w-3.5" />
          Xem phản hồi pilot mới ({stats.newFeedbackCount})
        </Link>
      </div>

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
                <p className="mt-0.5 truncate text-xs text-[var(--color-text-muted)]">{kpi.sub}</p>
              </div>
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${kpi.tone}`}>
                <Icon className="h-5 w-5" />
              </span>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="space-y-4 lg:col-span-7">
          <h2 className="text-base font-semibold">Xu hướng lượt gọi AI 7 ngày gần nhất</h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats?.dailyTrend || []}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                <XAxis dataKey="date" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis fontSize={12} tickLine={false} axisLine={false} width={28} />
                <ReTooltip contentStyle={CHART_TOOLTIP_STYLE} />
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
        </Card>

        <Card className="space-y-4 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Nhật ký quản trị gần đây</h2>
            <Link
              to={ROUTES.ADMIN_AUDIT_LOGS}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-primary)] hover:underline"
            >
              Xem tất cả
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-[var(--color-border)]">
            {(logsPage?.items || []).map((log) => (
              <div key={log.id} className="space-y-1 py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone={log.action === 'USER_LOCKED' ? 'danger' : 'primary'}>
                    {log.action === 'USER_LOCKED'
                      ? 'Khóa tài khoản'
                      : log.action === 'USER_UNLOCKED'
                        ? 'Mở khóa tài khoản'
                        : log.action === 'FEEDBACK_UPDATED'
                          ? 'Cập nhật phản hồi'
                          : log.action === 'AI_QUOTA_CHECKED'
                            ? 'Kiểm tra hạn mức AI'
                            : log.action}
                  </Badge>
                  <span className="text-[11px] text-[var(--color-text-muted)] tabular-nums">
                    {formatDateTime(log.createdAt)}
                  </span>
                </div>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  {log.reason || `${log.targetType} #${log.targetId}`}
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
