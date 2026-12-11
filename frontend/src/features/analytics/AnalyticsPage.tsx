import { useQuery } from '@tanstack/react-query';
import { BarChart3, Calendar, CheckCircle2, Clock, Flame, Sparkles, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AiInsightCard } from '@/components/ai';
import { AnimatedNumber, Button, Card } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { notificationsApi } from '@/services/endpoints/notifications.api';

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'var(--color-bg-surface)',
  borderColor: 'var(--color-border)',
  borderRadius: '12px',
  color: 'var(--color-text-primary)',
  fontSize: '12px',
};

export function AnalyticsPage() {
  const [period, setPeriod] = useState<'WEEK' | 'MONTH' | 'QUARTER'>('WEEK');

  const { data } = useQuery({
    queryKey: ['analytics', period],
    queryFn: () => notificationsApi.analytics(period),
  });

  const personalHours = Math.max(0, (data?.totalHours ?? 0) - (data?.groupHours ?? 0));

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Thống kê thời gian</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Phân tích hiệu suất học tập, làm việc và phân bổ thời gian cá nhân so với hoạt động nhóm.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-1 text-xs font-medium shadow-xs">
          {(
            [
              { id: 'WEEK', label: 'Tuần này' },
              { id: 'MONTH', label: 'Tháng này' },
              { id: 'QUARTER', label: 'Quý này' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`rounded-lg px-3 py-1.5 transition ${
                period === p.id
                  ? 'bg-[var(--color-primary)] text-white shadow-xs'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[var(--color-text-secondary)]">Tổng thời lượng lịch</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">
              <AnimatedNumber value={data?.totalHours ?? 0} suffix=" giờ" />
            </p>
          </div>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
            <Clock className="h-5 w-5" />
          </span>
        </Card>
        <Card className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[var(--color-text-secondary)]">Tỷ lệ hoàn thành</p>
            <p className="mt-1 text-2xl font-bold text-[var(--color-success)] tabular-nums">
              <AnimatedNumber value={data?.completedRate ?? 0} suffix="%" />
            </p>
          </div>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--color-success-soft)] text-[var(--color-success)]">
            <CheckCircle2 className="h-5 w-5" />
          </span>
        </Card>
        <Card className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[var(--color-text-secondary)]">Thời gian hoạt động nhóm</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">
              <AnimatedNumber value={data?.groupHours ?? 0} suffix=" giờ" />
            </p>
          </div>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--color-ai-soft)] text-[var(--color-ai-accent)]">
            <Users className="h-5 w-5" />
          </span>
        </Card>
        <Card className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[var(--color-text-secondary)]">Ngày bận nhất</p>
            <p className="mt-1 text-2xl font-bold">{data?.busiestDay || 'Thứ 5'}</p>
          </div>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--color-warning-soft)] text-[var(--color-warning)]">
            <Flame className="h-5 w-5" />
          </span>
        </Card>
      </div>

      <AiInsightCard
        phase="RULE_BASED"
        title="Tổng quan sử dụng thời gian"
        summary={`Tổng thời lượng ghi nhận ${data?.totalHours ?? 0} giờ (${personalHours} giờ cá nhân · ${data?.groupHours ?? 0} giờ nhóm), tỷ lệ hoàn thành đạt ${data?.completedRate ?? 0}%.`}
        bullets={[
          `Cân bằng lịch trình: Ngày bận nhất là ${data?.busiestDay || 'Thứ 5'} — nên giữ thêm 15–20 phút đệm di chuyển giữa các buổi họp trực tiếp.`,
          'Tận dụng thời gian rảnh: Cuối tuần còn nhiều khung giờ trống sáng, phù hợp để chốt lịch nhóm hoặc tạo kế hoạch đi chơi.',
        ]}
        actions={
          <>
            <Link to={ROUTES.CALENDAR}>
              <Button size="sm" variant="secondary">
                <Calendar className="h-3.5 w-3.5" />
                Điều chỉnh trên Lịch
              </Button>
            </Link>
            <Link to={ROUTES.ITINERARY_NEW}>
              <Button size="sm" variant="ai">
                <Sparkles className="h-3.5 w-3.5" />
                Tạo kế hoạch cho ngày rảnh
              </Button>
            </Link>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="space-y-4 lg:col-span-7">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[var(--color-primary)]" />
            <h2 className="text-base font-semibold">Phân bổ giờ Cá nhân vs Nhóm theo ngày</h2>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.byDay || []}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                <XAxis dataKey="day" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis fontSize={12} tickLine={false} axisLine={false} width={28} />
                <ReTooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Bar
                  dataKey="personal"
                  name="Cá nhân (giờ)"
                  fill="var(--color-primary)"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="group"
                  name="Nhóm (giờ)"
                  fill="var(--color-ai-accent)"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="space-y-4 lg:col-span-5">
          <h2 className="text-base font-semibold">Tỷ trọng theo danh mục</h2>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data?.byCategory || []}
                  dataKey="hours"
                  nameKey="label"
                  innerRadius={52}
                  outerRadius={80}
                  paddingAngle={3}
                >
                  {(data?.byCategory || []).map((entry) => (
                    <Cell key={entry.category} fill={entry.color} />
                  ))}
                </Pie>
                <ReTooltip contentStyle={CHART_TOOLTIP_STYLE} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {(data?.byCategory || []).map((c) => (
              <div key={c.category} className="flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                  <span>{c.label}</span>
                </span>
                <span className="font-semibold tabular-nums">{c.hours}h</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
