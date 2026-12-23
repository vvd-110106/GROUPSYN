import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Skeleton,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { adminApi } from '@/services/endpoints/admin.api';
import { useAuthStore } from '@/stores/authStore';
import type { AdminServiceHealthDto } from '@/types/admin';
import type { NormalizedApiError } from '@/types/api';
import { formatDateTimeInTimeZone, resolveDisplayTimeZone } from '@/utils/format';

const AUTO_REFRESH_MS = 30_000;

const STATUS_LABELS: Record<AdminServiceHealthDto['status'], string> = {
  UP: 'Hoạt động',
  DEGRADED: 'Hạn chế',
  DOWN: 'Sự cố',
};

function statusTone(status: AdminServiceHealthDto['status']): 'success' | 'warning' | 'danger' {
  if (status === 'UP') return 'success';
  if (status === 'DEGRADED') return 'warning';
  return 'danger';
}

export function AdminHealthPage() {
  const [autoRefresh, setAutoRefresh] = useState(false);
  const userTimeZone = useAuthStore((s) => s.user?.timezone);
  const displayTimeZone = resolveDisplayTimeZone(userTimeZone);

  const { data: services = [], isPending, isFetching, error, refetch } = useQuery<
    AdminServiceHealthDto[],
    NormalizedApiError
  >({
    queryKey: ['admin', 'health'],
    queryFn: ({ signal }) => adminApi.serviceHealth(signal),
    refetchInterval: autoRefresh ? AUTO_REFRESH_MS : false,
    refetchIntervalInBackground: false,
    retry: (failureCount, err) =>
      err.status !== 400 &&
      err.status !== 401 &&
      err.status !== 403 &&
      err.status !== 404 &&
      failureCount < 1,
  });

  const isForbidden = error?.status === 403;
  const upCount = services.filter((s) => s.status === 'UP').length;
  const degradedCount = services.filter((s) => s.status === 'DEGRADED').length;
  const downServices = services.filter((s) => s.status === 'DOWN');
  const downCount = downServices.length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="gs-page-title">Trạng thái dịch vụ</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Thăm dò trực tiếp hạ tầng cục bộ và đánh giá cấu hình tích hợp (không gọi dịch vụ ngoài
            có nguy cơ phát sinh chi phí).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--color-text-secondary)]">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--color-border-field)] accent-[var(--color-primary)]"
            />
            <span>Tự làm mới 30s</span>
          </label>
          <Button
            size="sm"
            variant="secondary"
            loading={isFetching && !isPending}
            onClick={() => void refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Làm mới
          </Button>
        </div>
      </div>

      {isForbidden ? (
        <Alert variant="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error?.message || 'Bạn không có quyền xem trạng thái hệ thống (403).'}</span>
            <Link to={ROUTES.FORBIDDEN} className="text-xs font-semibold underline">
              Xem chi tiết quyền truy cập
            </Link>
          </div>
        </Alert>
      ) : isPending ? (
        <div className="space-y-4">
          <Skeleton className="h-16" />
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-36" />
            ))}
          </div>
        </div>
      ) : error ? (
        <ErrorState
          title="Không thể tải trạng thái dịch vụ"
          message={error.message || 'Đã xảy ra lỗi khi kiểm tra sức khỏe hệ thống.'}
          onRetry={() => void refetch()}
        />
      ) : services.length === 0 ? (
        <EmptyState
          title="Chưa có dữ liệu trạng thái dịch vụ"
          description="Máy chủ không trả về danh sách thành phần giám sát nào."
        />
      ) : (
        <>
          {downCount > 0 ? (
            <Alert variant="danger" title={`${downCount} thành phần đang gặp sự cố`}>
              Cần kiểm tra ngay: {downServices.map((s) => s.name).join(', ')}. ({upCount}/
              {services.length} hoạt động, {degradedCount} hạn chế)
            </Alert>
          ) : (
            <Card padding="sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-[var(--color-text-primary)]">
                    {degradedCount === 0
                      ? `Toàn bộ ${services.length} thành phần đang hoạt động ổn định`
                      : `Thành phần lõi ổn định · ${upCount}/${services.length} hoạt động, ${degradedCount} hạn chế / chưa tích hợp`}
                  </div>
                  <p className="text-xs text-[var(--color-text-secondary)]">
                    Chỉ các mục gắn nhãn “Kiểm tra trực tiếp” được thăm dò kết nối thực tế; các dịch
                    vụ ngoài chỉ kiểm tra cấu hình 0 VNĐ.
                  </p>
                </div>
                <Badge tone={degradedCount === 0 ? 'success' : 'info'} dot>
                  {degradedCount === 0 ? 'Hệ thống ổn định' : 'Lõi ổn định'}
                </Badge>
              </div>
            </Card>
          )}

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {services.map((svc) => (
              <Card key={svc.code || svc.name} className="flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="wrap-anywhere text-sm font-semibold text-[var(--color-text-primary)]">
                        {svc.name}
                      </h2>
                      <p className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                        {svc.liveProbe ? 'Kiểm tra trực tiếp' : 'Đánh giá cấu hình'}
                      </p>
                    </div>
                    <Badge tone={statusTone(svc.status)} dot>
                      {STATUS_LABELS[svc.status] || svc.status}
                    </Badge>
                  </div>

                  <p className="wrap-anywhere text-xs leading-relaxed text-[var(--color-text-secondary)]">
                    {svc.detail}
                  </p>
                </div>

                <div className="space-y-1.5 border-t border-[var(--color-divider)] pt-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--color-text-muted)]">
                      Độ trễ:{' '}
                      <strong className="font-medium text-[var(--color-text-primary)] tabular-nums">
                        {svc.latencyMs !== null ? `${svc.latencyMs} ms` : '—'}
                      </strong>
                    </span>
                    <span className="text-[var(--color-text-muted)]">
                      Uptime:{' '}
                      <strong className="font-medium text-[var(--color-text-primary)] tabular-nums">
                        {svc.uptimePercent !== null ? `${svc.uptimePercent}%` : '—'}
                      </strong>
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--color-text-muted)] tabular-nums">
                    Kiểm tra lúc: {formatDateTimeInTimeZone(svc.checkedAt, displayTimeZone)}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
