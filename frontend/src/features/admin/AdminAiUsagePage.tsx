import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as ReTooltip, XAxis, YAxis } from 'recharts';
import { AnimatedNumber, Badge, Card, Table } from '@/components/ui';
import { adminApi } from '@/services/endpoints/admin.api';
import { formatDateTime } from '@/utils/format';

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'var(--color-bg-surface)',
  borderColor: 'var(--color-border)',
  borderRadius: '12px',
  color: 'var(--color-text-primary)',
  fontSize: '12px',
};

export function AdminAiUsagePage() {
  const { data } = useQuery({
    queryKey: ['admin', 'ai-usage'],
    queryFn: adminApi.aiUsage,
  });

  const pct = data ? Math.round((data.usedToday / Math.max(1, data.quotaLimitDaily)) * 100) : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Giám sát AI Usage &amp; Hạn mức</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Theo dõi hạn mức Gemini Free Tier, độ trễ và tỷ lệ fallback (không lưu prompt hay PII).
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <div className="flex items-center justify-between">
            <p className="text-xs text-[var(--color-text-secondary)]">Hạn mức hôm nay</p>
            <Badge tone={pct >= 80 ? 'warning' : 'ai'}>{pct}%</Badge>
          </div>
          <p className="mt-1 text-2xl font-bold tabular-nums">
            <AnimatedNumber value={data?.usedToday ?? 0} /> / {data?.quotaLimitDaily ?? 250}
          </p>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[var(--color-bg-elevated)]">
            <div
              className={`h-full rounded-full transition-all ${
                pct >= 80 ? 'bg-[var(--color-warning)]' : 'bg-[var(--color-ai-accent)]'
              }`}
              style={{ width: `${Math.min(100, pct)}%` }}
            />
          </div>
        </Card>
        <Card>
          <p className="text-xs text-[var(--color-text-secondary)]">Độ trễ trung bình</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">
            <AnimatedNumber value={data?.avgLatencyMs ?? 0} suffix=" ms" />
          </p>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">Mục tiêu &lt; 1.500 ms</p>
        </Card>
        <Card>
          <p className="text-xs text-[var(--color-text-secondary)]">Tỷ lệ thành công</p>
          <p className="mt-1 text-2xl font-bold text-[var(--color-success)] tabular-nums">
            <AnimatedNumber value={data?.successRate ?? 0} suffix="%" decimals={1} />
          </p>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">Đã bao gồm tự động fallback</p>
        </Card>
      </div>

      <Card className="space-y-4">
        <h2 className="text-base font-semibold">Lượt gọi AI &amp; Fallback 7 ngày qua</h2>
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data?.dailySeries || []}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="date" fontSize={12} tickLine={false} axisLine={false} />
              <YAxis fontSize={12} tickLine={false} axisLine={false} width={28} />
              <ReTooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar
                dataKey="gemini"
                name="Gemini API"
                fill="var(--color-ai-accent)"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="fallback"
                name="Fallback"
                fill="var(--color-warning)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="space-y-4">
        <h2 className="text-base font-semibold">Lịch sử gọi AI gần nhất (Metadata)</h2>
        <Table
          data={data?.recentLogs || []}
          rowKey={(r) => r.id}
          columns={[
            { key: 'featureType', header: 'Tính năng', render: (r) => r.featureType },
            {
              key: 'provider',
              header: 'Provider',
              render: (r) => (
                <Badge tone={r.provider === 'GEMINI' ? 'ai' : 'warning'}>{r.provider}</Badge>
              ),
            },
            { key: 'modelName', header: 'Model', render: (r) => r.modelName },
            {
              key: 'httpStatus',
              header: 'HTTP',
              render: (r) => (
                <Badge tone={r.httpStatus === 200 ? 'success' : 'danger'}>{r.httpStatus}</Badge>
              ),
            },
            {
              key: 'latencyMs',
              header: 'Latency',
              render: (r) => <span className="tabular-nums">{r.latencyMs} ms</span>,
            },
            {
              key: 'createdAt',
              header: 'Thời gian',
              render: (r) => <span className="text-xs tabular-nums">{formatDateTime(r.createdAt)}</span>,
            },
          ]}
        />
      </Card>
    </div>
  );
}
