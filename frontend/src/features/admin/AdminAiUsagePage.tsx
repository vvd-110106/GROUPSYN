import { useQuery } from '@tanstack/react-query';
import {
  Legend,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useState } from 'react';
import { AnimatedNumber, Badge, Card, Pagination, Table } from '@/components/ui';
import { adminApi } from '@/services/endpoints/admin.api';
import { formatDateTime } from '@/utils/format';

const LOG_PAGE_SIZE = 10;

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'var(--color-bg-surface)',
  borderColor: 'var(--color-border)',
  borderRadius: '12px',
  color: 'var(--color-text-primary)',
  fontSize: '12px',
};

export function AdminAiUsagePage() {
  const [page, setPage] = useState(0);
  const { data, isError } = useQuery({
    queryKey: ['admin', 'ai-usage'],
    queryFn: adminApi.aiUsage,
  });

  if (!data || isError) return <div><h1 className="gs-page-title">Mức sử dụng AI</h1>
    {isError ? <p role="alert">Không thể tải mức sử dụng AI.</p> : <p>Đang tải…</p>}</div>;
  const pct = data ? Math.round((data.usedToday / Math.max(1, data.quotaLimitDaily)) * 100) : 0;
  const recentLogs = data?.recentLogs ?? [];
  const totalPages = Math.max(1, Math.ceil(recentLogs.length / LOG_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages - 1);
  const start = currentPage * LOG_PAGE_SIZE;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="gs-page-title">Mức sử dụng AI</h1>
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
            <AnimatedNumber value={data.usedToday} /> / {data.quotaLimitDaily}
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
            <AnimatedNumber value={data.avgLatencyMs} suffix=" ms" />
          </p>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">Mục tiêu &lt; 1.500 ms</p>
        </Card>
        <Card>
          <p className="text-xs text-[var(--color-text-secondary)]">Tỷ lệ thành công</p>
          <p className="mt-1 text-2xl font-bold text-[var(--color-success)] tabular-nums">
            <AnimatedNumber value={data.successRate} suffix="%" decimals={1} />
          </p>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">Đã bao gồm tự động fallback</p>
        </Card>
      </div>

      <Card className="space-y-4">
        <h2 className="text-base font-semibold">Lượt gọi AI &amp; Fallback 7 ngày qua</h2>
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data?.dailySeries || []} maxBarSize={36}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="date" fontSize={12} tickLine={false} axisLine={false} />
              <YAxis
                fontSize={12}
                tickLine={false}
                axisLine={false}
                width={36}
                allowDecimals={false}
              />
              <ReTooltip
                contentStyle={CHART_TOOLTIP_STYLE}
                itemStyle={{ color: 'var(--color-text-primary)' }}
              />
              <Legend
                iconType="circle"
                iconSize={8}
                formatter={(label) => (
                  <span className="text-xs text-[var(--color-text-secondary)]">{label}</span>
                )}
              />
              <Bar
                dataKey="gemini"
                name="Gemini API"
                fill="var(--color-chart-ai)"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="fallback"
                name="Phương án dự phòng"
                fill="var(--color-chart-fallback)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="space-y-4">
        <h2 className="text-base font-semibold">Lịch sử gọi AI gần nhất (Metadata)</h2>
        <Table
          data={recentLogs.slice(start, start + LOG_PAGE_SIZE)}
          rowKey={(r) => r.id}
          columns={[
            { key: 'featureType', header: 'Tính năng', render: (r) => r.featureType },
            {
              key: 'provider',
              header: 'Nhà cung cấp',
              render: (r) => (
                <Badge tone={r.provider === 'GEMINI' ? 'ai' : 'warning'}>{r.provider}</Badge>
              ),
            },
            { key: 'modelName', header: 'Mô hình', render: (r) => r.modelName },
            {
              key: 'httpStatus',
              header: 'HTTP',
              render: (r) => (
                <Badge tone={r.httpStatus === 200 ? 'success' : 'danger'}>{r.httpStatus}</Badge>
              ),
            },
            {
              key: 'latencyMs',
              header: 'Độ trễ',
              render: (r) => <span className="tabular-nums">{r.latencyMs} ms</span>,
            },
            {
              key: 'createdAt',
              header: 'Thời gian',
              render: (r) => (
                <span className="text-xs tabular-nums">{formatDateTime(r.createdAt)}</span>
              ),
            },
          ]}
        />
        {data && (
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            totalItems={recentLogs.length}
            pageSize={LOG_PAGE_SIZE}
            onPageChange={setPage}
          />
        )}
      </Card>
    </div>
  );
}
