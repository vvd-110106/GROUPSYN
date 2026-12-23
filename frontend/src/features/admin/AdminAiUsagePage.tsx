import { useQuery } from '@tanstack/react-query';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Pagination,
  Select,
  Skeleton,
  Table,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { adminApi } from '@/services/endpoints/admin.api';
import { useAuthStore } from '@/stores/authStore';
import type { AdminAiUsageDto, AiFeatureType, AiProviderType } from '@/types/admin';
import type { NormalizedApiError } from '@/types/api';
import { formatDateTimeInTimeZone, resolveDisplayTimeZone } from '@/utils/format';

const LOG_PAGE_SIZE = 10;
const RECENT_LIMIT = 50;
const ALLOWED_DAYS = new Set([1, 7, 14, 30]);
const ALLOWED_PROVIDERS = new Set<AiProviderType>(['GEMINI', 'MOCK', 'FALLBACK']);
const ALLOWED_FEATURES = new Set<AiFeatureType>([
  'RECOMMENDATION',
  'ITINERARY_GENERATE',
  'ITINERARY_REGENERATE',
]);

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'var(--color-bg-surface)',
  borderColor: 'var(--color-border)',
  borderRadius: '10px',
  color: 'var(--color-text-primary)',
  fontSize: '12px',
};

const FEATURE_LABELS: Record<AiFeatureType, string> = {
  RECOMMENDATION: 'Gợi ý địa điểm',
  ITINERARY_GENERATE: 'Sinh lịch trình AI',
  ITINERARY_REGENERATE: 'Tái tạo phần chưa khóa',
};

const PROVIDER_LABELS: Record<AiProviderType, string> = {
  GEMINI: 'Gemini',
  MOCK: 'Mock cục bộ',
  FALLBACK: 'Dự phòng',
};

function parseDaysParam(raw: string | null): number {
  const parsed = Number(raw);
  return ALLOWED_DAYS.has(parsed) ? parsed : 7;
}

function parseProviderParam(raw: string | null): AiProviderType | '' {
  const normalized = (raw ?? '').trim().toUpperCase();
  return ALLOWED_PROVIDERS.has(normalized as AiProviderType)
    ? (normalized as AiProviderType)
    : '';
}

function parseFeatureParam(raw: string | null): AiFeatureType | '' {
  const normalized = (raw ?? '').trim().toUpperCase();
  return ALLOWED_FEATURES.has(normalized as AiFeatureType)
    ? (normalized as AiFeatureType)
    : '';
}

function providerTone(provider: AiProviderType): 'ai' | 'neutral' | 'warning' {
  if (provider === 'GEMINI') return 'ai';
  if (provider === 'FALLBACK') return 'warning';
  return 'neutral';
}

export function AdminAiUsagePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [logPage, setLogPage] = useState(0);
  const userTimeZone = useAuthStore((s) => s.user?.timezone);
  const displayTimeZone = resolveDisplayTimeZone(userTimeZone);

  const days = parseDaysParam(searchParams.get('days'));
  const provider = parseProviderParam(searchParams.get('provider'));
  const featureType = parseFeatureParam(searchParams.get('featureType'));
  const hasActiveFilters = days !== 7 || Boolean(provider) || Boolean(featureType);

  const searchKey = searchParams.toString();
  const latestParamsRef = useRef<URLSearchParams>(new URLSearchParams(searchParams));
  const lastSeenSearchKeyRef = useRef(searchKey);
  const pendingKeysRef = useRef<Set<string>>(new Set());

  function commitParams(params: URLSearchParams) {
    latestParamsRef.current = new URLSearchParams(params);
    pendingKeysRef.current.add(params.toString());
    setSearchParams(params, { replace: true });
  }

  useEffect(() => {
    if (lastSeenSearchKeyRef.current === searchKey) return;
    lastSeenSearchKeyRef.current = searchKey;
    if (pendingKeysRef.current.has(searchKey)) {
      pendingKeysRef.current.delete(searchKey);
      if (searchKey === latestParamsRef.current.toString()) {
        pendingKeysRef.current.clear();
      }
      return;
    }
    pendingKeysRef.current.clear();
    latestParamsRef.current = new URLSearchParams(searchParams);
  }, [searchKey, searchParams]);

  function updateFilters(next: { days?: number; provider?: string; featureType?: string }) {
    const params = new URLSearchParams(latestParamsRef.current);
    if (next.days !== undefined) {
      if (next.days !== 7) params.set('days', String(next.days));
      else params.delete('days');
    }
    if (next.provider !== undefined) {
      if (next.provider) params.set('provider', next.provider);
      else params.delete('provider');
    }
    if (next.featureType !== undefined) {
      if (next.featureType) params.set('featureType', next.featureType);
      else params.delete('featureType');
    }
    setLogPage(0);
    commitParams(params);
  }

  function handleResetFilters() {
    setLogPage(0);
    commitParams(new URLSearchParams());
  }

  const { data, isPending, isFetching, isPlaceholderData, error, refetch } = useQuery<
    AdminAiUsageDto,
    NormalizedApiError
  >({
    queryKey: ['admin', 'ai-usage', { days, provider, featureType, recentLimit: RECENT_LIMIT }],
    queryFn: ({ signal }) =>
      adminApi.aiUsage(
        {
          days,
          recentLimit: RECENT_LIMIT,
          provider: provider || undefined,
          featureType: featureType || undefined,
        },
        signal,
      ),
    placeholderData: (previous) => previous,
    retry: (failureCount, err) =>
      err.status !== 400 &&
      err.status !== 401 &&
      err.status !== 403 &&
      err.status !== 404 &&
      failureCount < 1,
  });

  const isForbidden = error?.status === 403;

  const quotaPct = data
    ? Math.min(100, Math.round((data.usedToday / Math.max(1, data.quotaLimitDaily)) * 100))
    : 0;
  const geminiCount = data?.byProvider.find((p) => p.provider === 'GEMINI')?.count ?? 0;
  const mockCount = data?.byProvider.find((p) => p.provider === 'MOCK')?.count ?? 0;
  const fallbackCount = data?.byProvider.find((p) => p.provider === 'FALLBACK')?.count ?? 0;
  const recentLogs = data?.recentLogs ?? [];
  const totalLogPages = Math.max(1, Math.ceil(recentLogs.length / LOG_PAGE_SIZE));
  const currentLogPage = Math.min(logPage, totalLogPages - 1);
  const visibleLogs = recentLogs.slice(
    currentLogPage * LOG_PAGE_SIZE,
    (currentLogPage + 1) * LOG_PAGE_SIZE,
  );
  const hasChartData = (data?.dailySeries ?? []).some(
    (point) => point.gemini > 0 || point.mock > 0 || point.fallback > 0,
  );
  // Theo hợp đồng T87: đổi days làm mới cả KPI/biểu đồ và nhật ký; đổi provider/featureType chỉ lọc nhật ký gần nhất.
  const isUpdatingSummary = Boolean(isPlaceholderData && data && data.windowDays !== days);
  const isUpdatingLogs = isPlaceholderData;

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="gs-page-title">Mức sử dụng AI</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Giám sát hạn mức Gemini, độ trễ và nhật ký metadata kỹ thuật theo mốc UTC (không lưu
            prompt hay dữ liệu cá nhân).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <div className="w-40">
            <Select
              aria-label="Khoảng thời gian thống kê AI"
              value={String(days)}
              onChange={(e) => updateFilters({ days: Number(e.target.value) })}
              options={[
                { value: '1', label: 'Hôm nay (1 ngày)' },
                { value: '7', label: '7 ngày qua' },
                { value: '14', label: '14 ngày qua' },
                { value: '30', label: '30 ngày qua' },
              ]}
            />
          </div>
          <Button
            size="sm"
            variant="secondary"
            loading={isFetching && !isPending}
            onClick={() => void refetch()}
            className="h-10"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Làm mới
          </Button>
          {hasActiveFilters && (
            <Button
              size="sm"
              variant="secondary"
              onClick={handleResetFilters}
              className="h-10"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
            >
              Xóa bộ lọc
            </Button>
          )}
        </div>
      </div>

      {isForbidden ? (
        <Alert variant="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error?.message || 'Bạn không có quyền xem thống kê AI (403).'}</span>
            <Link to={ROUTES.FORBIDDEN} className="text-xs font-semibold underline">
              Xem chi tiết quyền truy cập
            </Link>
          </div>
        </Alert>
      ) : isPending ? (
        <div className="space-y-4">
          <div
            aria-busy={isUpdatingSummary || undefined}
            className={`grid gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-4 ${
              isUpdatingSummary ? 'opacity-60' : ''
            }`}
          >
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
          <Skeleton className="h-64" />
          <Skeleton className="h-56" />
        </div>
      ) : error ? (
        <ErrorState
          title="Không thể tải thống kê AI"
          message={error.message || 'Đã xảy ra lỗi khi tải số liệu sử dụng AI.'}
          onRetry={() => void refetch()}
        />
      ) : (
        <>
          {data.emergencyStopActive && (
            <Alert variant="warning" title="Khóa khẩn cấp AI đang bật">
              Toàn bộ yêu cầu gọi Gemini bên ngoài đang bị tạm dừng qua Redis. Hệ thống chỉ dùng chế
              độ cục bộ hoặc trả lỗi có kiểm soát.
            </Alert>
          )}

          {data.quotaStoreStatus === 'UNAVAILABLE' && (
            <Alert variant="warning" title="Redis quota không khả dụng">
              Không thể đọc bộ đếm trực tiếp từ Redis. Chỉ số hạn mức hôm nay chỉ phản ánh số lượt
              Gemini đã ghi trong cơ sở dữ liệu; các lệnh gọi Gemini mới đang bị chặn theo chế độ
              bảo vệ chi phí.
            </Alert>
          )}

          <Card padding="sm">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-[var(--color-text-secondary)]">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                <span>
                  Chế độ cấu hình:{' '}
                  <strong className="font-semibold text-[var(--color-text-primary)] uppercase">
                    {data.configuredMode}
                  </strong>
                </span>
                <span>
                  Gọi API ngoài:{' '}
                  <strong className="font-semibold text-[var(--color-text-primary)]">
                    {data.externalCallsAllowed ? 'Được phép' : 'Đang khóa (0 VNĐ)'}
                  </strong>
                </span>
                <span>
                  Kho quota Redis:{' '}
                  <strong className="font-semibold text-[var(--color-text-primary)]">
                    {data.quotaStoreStatus === 'UP' ? 'Hoạt động' : 'Không khả dụng'}
                  </strong>
                </span>
              </div>
              <span className="tabular-nums">
                Múi giờ thống kê: {data.timezone} (00:00 UTC = 07:00 giờ Việt Nam)
              </span>
            </div>
          </Card>

          <div
            aria-busy={isUpdatingSummary || undefined}
            className={`grid gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-4 ${
              isUpdatingSummary ? 'opacity-60' : ''
            }`}
          >
            <Card>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-[var(--color-text-secondary)]">Hạn mức Gemini hôm nay</p>
                <Badge tone={quotaPct >= 80 ? 'warning' : 'ai'}>{quotaPct}%</Badge>
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums">
                {data.usedToday} / {data.quotaLimitDaily}
              </p>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-bg-elevated)]">
                <div
                  className={`h-full rounded-full transition-all ${
                    quotaPct >= 80 ? 'bg-[var(--color-warning)]' : 'bg-[var(--color-ai-accent)]'
                  }`}
                  style={{ width: `${quotaPct}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-[var(--color-text-muted)] tabular-nums">
                Tối đa {data.userDailyLimit}/người/ngày · Phút hiện tại: {data.minuteUsedCurrent}/
                {data.minuteLimit} (không gộp lượt MOCK)
              </p>
            </Card>

            <Card>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Tổng lượt gọi ({data.windowDays} ngày)
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums">{data.totalCalls}</p>
              <p className="mt-2 text-xs text-[var(--color-text-muted)] tabular-nums">
                Hôm nay: {data.totalCallsToday} · Gemini {geminiCount} · Mock {mockCount} · Dự phòng{' '}
                {fallbackCount}
              </p>
            </Card>

            <Card>
              <p className="text-xs text-[var(--color-text-secondary)]">Tỷ lệ thành công</p>
              <p className="mt-1.5 text-2xl font-bold text-[var(--color-success)] tabular-nums">
                {data.successRate.toFixed(1)}%
              </p>
              <p className="mt-2 text-xs text-[var(--color-text-muted)] tabular-nums">
                Lỗi: {data.errorCount} · Lỗi 429: {data.rateLimitErrorCount} · Dự phòng:{' '}
                {data.fallbackCount} ({data.fallbackRate.toFixed(1)}%)
              </p>
            </Card>

            <Card>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Độ trễ trung bình &amp; Token
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums">{data.avgLatencyMs} ms</p>
              <p className="mt-2 text-xs text-[var(--color-text-muted)] tabular-nums">
                Token ước tính: {data.totalEstimatedTokens.toLocaleString('vi-VN')} · Không ước tính
                chi phí
              </p>
            </Card>
          </div>

          <Card
            aria-busy={isUpdatingSummary || undefined}
            className={`space-y-3 transition-opacity ${isUpdatingSummary ? 'opacity-60' : ''}`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold">
                  Phân bổ lượt gọi theo ngày ({data.windowDays} ngày UTC)
                </h2>
                {isUpdatingSummary && (
                  <span
                    role="status"
                    aria-live="polite"
                    className="rounded-full bg-[var(--color-primary-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-primary)]"
                  >
                    Đang cập nhật...
                  </span>
                )}
              </div>
              <span className="text-xs text-[var(--color-text-muted)]">
                Phân biệt tách bạch Gemini, Mock cục bộ và Dự phòng
              </span>
            </div>

            {hasChartData ? (
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.dailySeries} maxBarSize={28} margin={{ left: -12, right: 8 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="var(--color-border)"
                    />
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
                      name="Gemini"
                      fill="var(--color-chart-ai)"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="mock"
                      name="Mock cục bộ"
                      fill="var(--color-primary)"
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
            ) : (
              <EmptyState
                title="Chưa có dữ liệu biểu đồ trong khoảng thời gian đã chọn"
                description="Khi hệ thống ghi nhận lượt gọi AI (Gemini, Mock hoặc Dự phòng), chuỗi thống kê theo ngày UTC sẽ hiển thị tại đây."
              />
            )}
          </Card>

          <Card className="space-y-4">
            <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold">Nhật ký kỹ thuật gần nhất</h2>
                  {isUpdatingLogs && !isUpdatingSummary && (
                    <span
                      role="status"
                      aria-live="polite"
                      className="rounded-full bg-[var(--color-primary-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-primary)]"
                    >
                      Đang cập nhật...
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  Bộ lọc nhà cung cấp và chức năng áp dụng cho danh sách nhật ký bên dưới (hạn mức
                  toàn hệ thống phía trên giữ nguyên theo toàn bộ cửa sổ).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                <div className="w-full sm:w-44">
                  <Select
                    aria-label="Lọc log AI theo nhà cung cấp"
                    value={provider}
                    onChange={(e) => updateFilters({ provider: e.target.value })}
                    options={[
                      { value: '', label: 'Mọi nhà cung cấp' },
                      { value: 'GEMINI', label: 'Gemini' },
                      { value: 'MOCK', label: 'Mock cục bộ' },
                      { value: 'FALLBACK', label: 'Dự phòng' },
                    ]}
                  />
                </div>
                <div className="w-full sm:w-52">
                  <Select
                    aria-label="Lọc log AI theo chức năng"
                    value={featureType}
                    onChange={(e) => updateFilters({ featureType: e.target.value })}
                    options={[
                      { value: '', label: 'Mọi chức năng' },
                      { value: 'RECOMMENDATION', label: 'Gợi ý địa điểm' },
                      { value: 'ITINERARY_GENERATE', label: 'Sinh lịch trình AI' },
                      { value: 'ITINERARY_REGENERATE', label: 'Tái tạo phần chưa khóa' },
                    ]}
                  />
                </div>
              </div>
            </div>

            <div
              aria-busy={isUpdatingLogs || undefined}
              className={`transition-opacity ${isUpdatingLogs ? 'opacity-60' : ''}`}
            >
              <Table
                data={visibleLogs}
              rowKey={(r) => r.id}
              emptyTitle="Chưa có nhật ký gọi AI phù hợp"
              emptyDescription="Thử mở rộng khoảng ngày hoặc xóa bộ lọc nhà cung cấp/chức năng."
              columns={[
                {
                  key: 'featureType',
                  header: 'Chức năng',
                  render: (r) => (
                    <div className="space-y-0.5">
                      <div className="text-xs font-medium sm:text-sm">
                        {FEATURE_LABELS[r.featureType] || r.featureType}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--color-text-muted)]">
                        {r.featureType}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'provider',
                  header: 'Nhà cung cấp',
                  render: (r) => (
                    <Badge tone={providerTone(r.provider)}>
                      {PROVIDER_LABELS[r.provider] || r.provider}
                    </Badge>
                  ),
                },
                {
                  key: 'modelName',
                  header: 'Mô hình & Prompt',
                  render: (r) => (
                    <div className="space-y-0.5">
                      <div className="wrap-anywhere text-xs font-medium">{r.modelName}</div>
                      <div className="font-mono text-[11px] text-[var(--color-text-muted)]">
                        {r.promptVersion}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'httpStatus',
                  header: 'HTTP / Mã lỗi',
                  render: (r) => (
                    <div className="space-y-0.5">
                      <Badge
                        tone={
                          r.httpStatus >= 200 && r.httpStatus < 300 && !r.errorCode
                            ? 'success'
                            : r.httpStatus === 429
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {r.httpStatus}
                      </Badge>
                      {r.errorCode && (
                        <div className="font-mono text-[11px] text-[var(--color-danger)]">
                          {r.errorCode}
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'latencyMs',
                  header: 'Độ trễ',
                  render: (r) => <span className="text-xs tabular-nums">{r.latencyMs} ms</span>,
                },
                {
                  key: 'estimatedTokens',
                  header: 'Token',
                  render: (r) => (
                    <span className="text-xs tabular-nums">
                      {r.estimatedTokens.toLocaleString('vi-VN')}
                    </span>
                  ),
                },
                {
                  key: 'createdAt',
                  header: 'Thời gian',
                  render: (r) => (
                    <span className="text-xs tabular-nums">
                      {formatDateTimeInTimeZone(r.createdAt, displayTimeZone)}
                    </span>
                  ),
                },
              ]}
              />
            </div>

            {recentLogs.length > 0 && (
              <Pagination
                page={currentLogPage}
                pending={isUpdatingLogs}
                totalPages={totalLogPages}
                totalItems={recentLogs.length}
                pageSize={LOG_PAGE_SIZE}
                onPageChange={setLogPage}
              />
            )}

            <p className="text-xs text-[var(--color-text-muted)]">
              Chỉ hiển thị metadata kỹ thuật phục vụ vận hành — không lưu và không hiển thị nội dung
              prompt, email hay mã người dùng.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}
