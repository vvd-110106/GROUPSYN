import { useQuery } from '@tanstack/react-query';
import { Activity, CheckCircle2, RefreshCw } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import { adminApi } from '@/services/endpoints/admin.api';

export function AdminHealthPage() {
  const { data: services = [], refetch, isFetching } = useQuery({
    queryKey: ['admin', 'health'],
    queryFn: adminApi.serviceHealth,
  });

  const upCount = services.filter((s) => s.status === 'UP').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Trạng thái dịch vụ</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Kiểm tra sức khỏe Backend, MySQL, Redis và các cổng tích hợp bên ngoài.
          </p>
        </div>
        <Button size="sm" variant="secondary" loading={isFetching} onClick={() => refetch()}>
          <RefreshCw className="h-4 w-4" />
          Làm mới trạng thái
        </Button>
      </div>

      {services.length > 0 && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-[var(--color-success)]/30 bg-[var(--color-success-soft)]/30">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--color-success)] text-white">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <div>
              <div className="text-sm font-semibold">
                {upCount}/{services.length} dịch vụ đang hoạt động ổn định
              </div>
              <div className="text-xs text-[var(--color-text-secondary)]">
                Cập nhật theo kết quả kiểm tra gần nhất
              </div>
            </div>
          </div>
          <Badge tone={upCount === services.length ? 'success' : 'warning'} dot>
            {upCount === services.length ? 'Hệ thống ổn định' : 'Có dịch vụ cần chú ý'}
          </Badge>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {services.map((svc) => (
          <Card key={svc.name} interactive className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
                  <Activity className="h-4 w-4" />
                </span>
                <h2 className="text-sm font-semibold">{svc.name}</h2>
              </div>
              <Badge
                tone={
                  svc.status === 'UP' ? 'success' : svc.status === 'DEGRADED' ? 'warning' : 'danger'
                }
                dot
              >
                {svc.status}
              </Badge>
            </div>
            <p className="text-xs leading-relaxed text-[var(--color-text-secondary)]">{svc.detail}</p>
            <div className="space-y-1.5 border-t border-[var(--color-border)] pt-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--color-text-muted)]">
                  Độ trễ:{' '}
                  <strong className="text-[var(--color-text-primary)] tabular-nums">
                    {svc.latencyMs} ms
                  </strong>
                </span>
                <span className="text-[var(--color-text-muted)]">
                  Uptime:{' '}
                  <strong className="text-[var(--color-text-primary)] tabular-nums">
                    {svc.uptimePercent}%
                  </strong>
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-bg-elevated)]">
                <div
                  className={`h-full rounded-full ${
                    svc.status === 'UP'
                      ? 'bg-[var(--color-success)]'
                      : svc.status === 'DEGRADED'
                        ? 'bg-[var(--color-warning)]'
                        : 'bg-[var(--color-danger)]'
                  }`}
                  style={{ width: `${Math.min(100, svc.uptimePercent)}%` }}
                />
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
