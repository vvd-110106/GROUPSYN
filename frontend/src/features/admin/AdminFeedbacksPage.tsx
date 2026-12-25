import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Star } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DatePicker,
  FormField,
  Pagination,
  SearchInput,
  Select,
  Table,
  Textarea,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { adminApi } from '@/services/endpoints/admin.api';
import { useAuthStore } from '@/stores/authStore';
import type { PilotFeedbackDto } from '@/types/admin';
import type { NormalizedApiError, PageResponse } from '@/types/api';
import {
  formatDatePartInTimeZone,
  formatDateTimeInTimeZone,
  localDateToUtcRange,
  resolveDisplayTimeZone,
  validateHistoricalDateRange,
} from '@/utils/format';

const PAGE_SIZE = 10;
const MAX_SEARCH_LENGTH = 255;
const SEARCH_DEBOUNCE_MS = 300;
const MAX_ADMIN_NOTE_LENGTH = 500;
const DEFAULT_SORT_KEY = 'createdAt';
const DEFAULT_SORT_DIR = 'desc';
const DEFAULT_SORT = `${DEFAULT_SORT_KEY},${DEFAULT_SORT_DIR}`;

type FeedbackSortKey = 'createdAt' | 'updatedAt' | 'status' | 'category' | 'rating';
type SortDirection = 'asc' | 'desc';

const ALLOWED_SORT_KEYS: readonly FeedbackSortKey[] = [
  'createdAt',
  'updatedAt',
  'status',
  'category',
  'rating',
];
const ALLOWED_STATUSES = new Set<PilotFeedbackDto['status']>([
  'NEW',
  'IN_REVIEW',
  'RESOLVED',
  'DISMISSED',
]);
const ALLOWED_CATEGORIES = new Set<PilotFeedbackDto['category']>([
  'BUG',
  'UX',
  'FEATURE',
  'PERFORMANCE',
  'OTHER',
]);

const STATUS_LABELS: Record<PilotFeedbackDto['status'], string> = {
  NEW: 'Mới tiếp nhận',
  IN_REVIEW: 'Đang xem xét',
  RESOLVED: 'Đã xử lý',
  DISMISSED: 'Đã đóng',
};

const CATEGORY_LABELS: Record<PilotFeedbackDto['category'], string> = {
  BUG: 'Báo lỗi',
  UX: 'Trải nghiệm (UX)',
  FEATURE: 'Đề xuất tính năng',
  PERFORMANCE: 'Hiệu năng',
  OTHER: 'Khác',
};

function feedbackStatusTone(
  status: PilotFeedbackDto['status'],
): 'warning' | 'primary' | 'success' | 'neutral' {
  if (status === 'NEW') return 'warning';
  if (status === 'IN_REVIEW') return 'primary';
  if (status === 'RESOLVED') return 'success';
  return 'neutral';
}

function parsePageParam(raw: string | null): number {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function parseStatusParam(raw: string | null): string {
  const normalized = (raw ?? '').trim().toUpperCase();
  return ALLOWED_STATUSES.has(normalized as PilotFeedbackDto['status']) ? normalized : '';
}

function parseCategoryParam(raw: string | null): string {
  const normalized = (raw ?? '').trim().toUpperCase();
  return ALLOWED_CATEGORIES.has(normalized as PilotFeedbackDto['category']) ? normalized : '';
}

function parseRatingParam(raw: string | null): string {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 5 ? String(parsed) : '';
}

function parseSortParam(raw: string | null): {
  sortKey: FeedbackSortKey;
  sortDir: SortDirection;
} {
  if (!raw) return { sortKey: DEFAULT_SORT_KEY, sortDir: DEFAULT_SORT_DIR };
  const [field = '', dir = 'desc'] = raw.split(',');
  const validKey = ALLOWED_SORT_KEYS.includes(field as FeedbackSortKey)
    ? (field as FeedbackSortKey)
    : DEFAULT_SORT_KEY;
  const validDir: SortDirection = dir === 'asc' ? 'asc' : 'desc';
  return { sortKey: validKey, sortDir: validDir };
}

export function AdminFeedbacksPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const userTimeZone = useAuthStore((s) => s.user?.timezone);
  const displayTimeZone = resolveDisplayTimeZone(userTimeZone);

  const search = searchParams.get('search') ?? '';
  const status = parseStatusParam(searchParams.get('status'));
  const category = parseCategoryParam(searchParams.get('category'));
  const rating = parseRatingParam(searchParams.get('rating'));
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const { sortKey, sortDir } = parseSortParam(searchParams.get('sort'));
  const page = parsePageParam(searchParams.get('page'));

  const [searchInput, setSearchInput] = useState(search);
  const searchInputRef = useRef(searchInput);
  const prevUrlSearchRef = useRef(search);
  const searchKey = searchParams.toString();
  const latestParamsRef = useRef<URLSearchParams>(new URLSearchParams(searchParams));
  const lastSeenSearchKeyRef = useRef(searchKey);
  const pendingKeysRef = useRef<Set<string>>(new Set());

  const [selected, setSelected] = useState<PilotFeedbackDto | null>(null);
  const [nextStatus, setNextStatus] = useState<PilotFeedbackDto['status']>('IN_REVIEW');
  const [adminNote, setAdminNote] = useState('');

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

  useEffect(() => {
    if (prevUrlSearchRef.current !== search) {
      prevUrlSearchRef.current = search;
      searchInputRef.current = search;
      setSearchInput(search);
    }
  }, [search]);

  useEffect(() => {
    if (searchInput === search) return;
    const timer = window.setTimeout(() => {
      prevUrlSearchRef.current = searchInput;
      const next = new URLSearchParams(latestParamsRef.current);
      if (searchInput) next.set('search', searchInput);
      else next.delete('search');
      next.delete('page');
      latestParamsRef.current = new URLSearchParams(next);
      pendingKeysRef.current.add(next.toString());
      setSearchParams(next, { replace: true });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput, search, setSearchParams]);

  const trimmedSearch = search.trim();
  const searchTooLong = searchInput.trim().length > MAX_SEARCH_LENGTH || trimmedSearch.length > MAX_SEARCH_LENGTH;
  const sortParam = `${sortKey},${sortDir}`;
  const todayInDisplayTz = formatDatePartInTimeZone(new Date().toISOString(), displayTimeZone);
  const dateRangeError = validateHistoricalDateRange(from, to, displayTimeZone);
  const filterValidationError = searchTooLong
    ? `Từ khóa tìm kiếm tối đa ${MAX_SEARCH_LENGTH} ký tự. Vui lòng rút gọn từ khóa.`
    : dateRangeError;
  const hasInvalidDateRange = Boolean(filterValidationError);
  const apiFrom = !dateRangeError && from ? localDateToUtcRange(from, 'start', displayTimeZone) : undefined;
  const apiTo = !dateRangeError && to ? localDateToUtcRange(to, 'end', displayTimeZone) : undefined;
  const hasActiveFilters = Boolean(
    searchInput.trim() ||
      trimmedSearch ||
      status ||
      category ||
      rating ||
      from ||
      to ||
      sortParam !== DEFAULT_SORT,
  );

  function updateQuery(next: {
    search?: string;
    status?: string;
    category?: string;
    rating?: string;
    from?: string;
    to?: string;
    sort?: string;
    page?: number;
  }) {
    const nextSearch = next.search !== undefined ? next.search : searchInputRef.current;
    prevUrlSearchRef.current = nextSearch;
    if (nextSearch !== searchInputRef.current) {
      searchInputRef.current = nextSearch;
      setSearchInput(nextSearch);
    }

    const params = new URLSearchParams(latestParamsRef.current);
    if (nextSearch) params.set('search', nextSearch);
    else params.delete('search');
    if (next.status !== undefined) {
      if (next.status) params.set('status', next.status);
      else params.delete('status');
    }
    if (next.category !== undefined) {
      if (next.category) params.set('category', next.category);
      else params.delete('category');
    }
    if (next.rating !== undefined) {
      if (next.rating) params.set('rating', next.rating);
      else params.delete('rating');
    }
    if (next.from !== undefined) {
      if (next.from) params.set('from', next.from);
      else params.delete('from');
    }
    if (next.to !== undefined) {
      if (next.to) params.set('to', next.to);
      else params.delete('to');
    }
    if (next.sort !== undefined) {
      if (next.sort && next.sort !== DEFAULT_SORT) params.set('sort', next.sort);
      else params.delete('sort');
    }
    if (next.page !== undefined) {
      if (next.page > 0) params.set('page', String(next.page));
      else params.delete('page');
    }
    commitParams(params);
  }

  function handleResetFilters() {
    prevUrlSearchRef.current = '';
    searchInputRef.current = '';
    setSearchInput('');
    commitParams(new URLSearchParams());
  }

  const { data, isPending, isPlaceholderData, error, refetch } = useQuery<
    PageResponse<PilotFeedbackDto>,
    NormalizedApiError
  >({
    queryKey: [
      'admin',
      'feedbacks',
      {
        page,
        size: PAGE_SIZE,
        search: trimmedSearch,
        status,
        category,
        rating,
        from: apiFrom ?? '',
        to: apiTo ?? '',
        sort: sortParam,
      },
    ],
    queryFn: ({ signal }) =>
      adminApi.listFeedbacks(
        {
          page,
          size: PAGE_SIZE,
          search: trimmedSearch || undefined,
          status: status || undefined,
          category: category || undefined,
          rating: rating ? Number(rating) : undefined,
          from: apiFrom,
          to: apiTo,
          sort: sortParam,
        },
        signal,
      ),
    enabled: !hasInvalidDateRange,
    retry: (failureCount, err) =>
      err.status !== 400 &&
      err.status !== 401 &&
      err.status !== 403 &&
      err.status !== 404 &&
      failureCount < 1,
    placeholderData: (previous, query) => {
      const prevParams = query?.queryKey[2] as
        | {
            search?: string;
            status?: string;
            category?: string;
            rating?: string;
            from?: string;
            to?: string;
            sort?: string;
          }
        | undefined;
      return prevParams?.search === trimmedSearch &&
        prevParams?.status === status &&
        prevParams?.category === category &&
        prevParams?.rating === rating &&
        prevParams?.from === (apiFrom ?? '') &&
        prevParams?.to === (apiTo ?? '') &&
        prevParams?.sort === sortParam
        ? previous
        : undefined;
    },
  });

  const normalizedInitialNote = (selected?.adminNote ?? '').trim();
  const normalizedNote = adminNote.trim();
  const noteChanged = normalizedNote !== normalizedInitialNote;
  const trimmedNoteLength = normalizedNote.length;
  const noteTooLong = trimmedNoteLength > MAX_ADMIN_NOTE_LENGTH;
  const willClearExistingNote = Boolean(normalizedInitialNote) && trimmedNoteLength === 0;
  const hasDialogChanges = Boolean(
    selected && (nextStatus !== selected.status || noteChanged),
  );

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error('Không có phản hồi nào được chọn.');
      // Tuân thủ ngữ nghĩa PATCH của T87: chỉ gửi adminNote khi nội dung sau trim thực sự đổi để không ghi nhận PATCH/Audit Log thừa.
      const payload: { status: PilotFeedbackDto['status']; adminNote?: string } = {
        status: nextStatus,
      };
      if (noteChanged) {
        payload.adminNote = normalizedNote;
      }
      return adminApi.updateFeedback(selected.id, payload);
    },
    onSuccess: () => {
      if (status) updateQuery({ page: 0 });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'feedbacks'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      toast.show('Đã cập nhật trạng thái phản hồi!', 'success');
    },
  });

  const isForbidden = error?.status === 403;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="gs-page-title">Phản hồi Pilot</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Tiếp nhận, lọc và cập nhật trạng thái xử lý phản hồi từ người dùng (mọi thay đổi được ghi
          vào nhật ký quản trị).
        </p>
      </div>

      {isForbidden ? (
        <Alert variant="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error?.message || 'Bạn không có quyền truy cập phản hồi pilot (403).'}</span>
            <Link to={ROUTES.FORBIDDEN} className="text-xs font-semibold underline">
              Xem chi tiết quyền truy cập
            </Link>
          </div>
        </Alert>
      ) : (
        <Card className="space-y-4">
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <SearchInput
                  value={searchInput}
                  onChange={(value) => {
                    searchInputRef.current = value;
                    setSearchInput(value);
                  }}
                  placeholder="Tìm nội dung, email, đường dẫn hoặc ghi chú..."
                  className="w-full"
                />
              </div>

              <Select
                aria-label="Lọc phản hồi theo trạng thái"
                value={status}
                onChange={(e) => updateQuery({ status: e.target.value, page: 0 })}
                options={[
                  { value: '', label: 'Tất cả trạng thái' },
                  { value: 'NEW', label: 'Mới tiếp nhận' },
                  { value: 'IN_REVIEW', label: 'Đang xem xét' },
                  { value: 'RESOLVED', label: 'Đã xử lý' },
                  { value: 'DISMISSED', label: 'Đã đóng' },
                ]}
              />

              <Select
                aria-label="Lọc phản hồi theo phân loại"
                value={category}
                onChange={(e) => updateQuery({ category: e.target.value, page: 0 })}
                options={[
                  { value: '', label: 'Tất cả phân loại' },
                  { value: 'BUG', label: 'Báo lỗi (BUG)' },
                  { value: 'UX', label: 'Trải nghiệm (UX)' },
                  { value: 'FEATURE', label: 'Đề xuất tính năng' },
                  { value: 'PERFORMANCE', label: 'Hiệu năng' },
                  { value: 'OTHER', label: 'Khác' },
                ]}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Select
                aria-label="Lọc phản hồi theo đánh giá"
                value={rating}
                onChange={(e) => updateQuery({ rating: e.target.value, page: 0 })}
                options={[
                  { value: '', label: 'Mọi đánh giá' },
                  { value: '5', label: '5 sao' },
                  { value: '4', label: '4 sao' },
                  { value: '3', label: '3 sao' },
                  { value: '2', label: '2 sao' },
                  { value: '1', label: '1 sao' },
                ]}
              />

              <DatePicker
                aria-label="Từ ngày"
                title={`Từ ngày (${displayTimeZone})`}
                value={from}
                max={todayInDisplayTz}
                aria-invalid={Boolean(dateRangeError) || undefined}
                onChange={(e) => updateQuery({ from: e.target.value, page: 0 })}
              />

              <DatePicker
                aria-label="Đến ngày"
                title={`Đến ngày (${displayTimeZone})`}
                value={to}
                min={from || undefined}
                max={todayInDisplayTz}
                aria-invalid={Boolean(dateRangeError) || undefined}
                onChange={(e) => updateQuery({ to: e.target.value, page: 0 })}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-secondary)]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {data && !error && !hasInvalidDateRange && (
                <span className="tabular-nums">
                  Tổng cộng:{' '}
                  <strong className="text-[var(--color-text-primary)]">{data.totalItems}</strong>{' '}
                  phản hồi
                </span>
              )}
              <span>Ngày lọc hiển thị theo múi giờ {displayTimeZone} (quy đổi UTC khi truy vấn).</span>
            </div>
            {hasActiveFilters && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleResetFilters}
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              >
                Xóa bộ lọc
              </Button>
            )}
          </div>

          {hasInvalidDateRange ? (
            <Alert variant="warning">{filterValidationError}</Alert>
          ) : (
            <Table
              loading={isPending}
              error={error?.message}
              onRetry={() => void refetch()}
              data={data?.items ?? []}
              rowKey={(f) => f.id}
              sortKey={sortKey}
              sortDirection={sortDir}
              emptyTitle={
                hasActiveFilters
                  ? 'Không tìm thấy phản hồi phù hợp'
                  : 'Chưa có phản hồi pilot nào'
              }
              emptyDescription={
                hasActiveFilters
                  ? 'Hãy thử điều chỉnh từ khóa, trạng thái, phân loại hoặc khoảng ngày lọc.'
                  : 'Phản hồi do người dùng gửi sẽ xuất hiện tại đây.'
              }
              onSort={(key) => {
                const nextKey = key as FeedbackSortKey;
                const nextDir: SortDirection =
                  sortKey === nextKey ? (sortDir === 'asc' ? 'desc' : 'asc') : 'asc';
                updateQuery({ sort: `${nextKey},${nextDir}`, page: 0 });
              }}
              columns={[
                {
                  key: 'user',
                  header: 'Người gửi',
                  render: (f) => (
                    <div className="space-y-0.5 sm:min-w-[150px]">
                      <div className="wrap-anywhere text-xs font-medium sm:text-sm">
                        {f.userEmail || 'Người dùng đã xóa / Ẩn danh'}
                      </div>
                      <div className="wrap-anywhere font-mono text-[11px] text-[var(--color-text-muted)]">
                        {f.pagePath || '—'}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'category',
                  header: 'Phân loại',
                  sortable: true,
                  render: (f) => (
                    <Badge tone="neutral">{CATEGORY_LABELS[f.category] || f.category}</Badge>
                  ),
                },
                {
                  key: 'rating',
                  header: 'Đánh giá',
                  sortable: true,
                  render: (f) =>
                    f.rating != null ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums">
                        <Star className="h-3.5 w-3.5 fill-[var(--color-warning)] text-[var(--color-warning)]" />
                        {f.rating}/5
                      </span>
                    ) : (
                      <span className="text-xs text-[var(--color-text-muted)]">—</span>
                    ),
                },
                {
                  key: 'message',
                  header: 'Nội dung',
                  render: (f) => (
                    <div className="max-w-xs space-y-1 sm:min-w-[160px]">
                      <p className="line-clamp-2 wrap-anywhere text-xs text-[var(--color-text-primary)]">
                        {f.message}
                      </p>
                      {f.adminNote && (
                        <p className="line-clamp-1 wrap-anywhere text-[11px] text-[var(--color-text-muted)]">
                          Ghi chú: {f.adminNote}
                        </p>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'status',
                  header: 'Trạng thái',
                  sortable: true,
                  render: (f) => (
                    <Badge tone={feedbackStatusTone(f.status)} dot>
                      {STATUS_LABELS[f.status] || f.status}
                    </Badge>
                  ),
                },
                {
                  key: 'createdAt',
                  header: 'Thời gian',
                  sortable: true,
                  render: (f) => (
                    <span className="text-xs tabular-nums">
                      {formatDateTimeInTimeZone(f.createdAt, displayTimeZone)}
                    </span>
                  ),
                },
                {
                  key: 'action',
                  header: 'Thao tác',
                  render: (f) => (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setSelected(f);
                        setNextStatus(f.status);
                        setAdminNote(f.adminNote ?? '');
                      }}
                    >
                      Xử lý
                    </Button>
                  ),
                },
              ]}
            />
          )}

          {data && !hasInvalidDateRange && (
            <Pagination
              page={data.page}
              pending={isPlaceholderData}
              totalPages={data.totalPages}
              totalItems={data.totalItems}
              pageSize={PAGE_SIZE}
              onPageChange={(nextPage) => updateQuery({ page: nextPage })}
            />
          )}
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Cập nhật phản hồi #${selected?.id ?? ''}`}
        description="Cập nhật trạng thái và ghi chú xử lý nội bộ. Thao tác này sẽ được ghi vào Nhật ký quản trị."
        confirmLabel="Lưu trạng thái phản hồi"
        variant="primary"
        size="md"
        confirmDisabled={!hasDialogChanges || noteTooLong}
        formValues={[nextStatus, normalizedNote]}
        onConfirm={() => updateMutation.mutateAsync()}
      >
        {selected && (
          <div className="space-y-4">
            <div className="space-y-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)] p-3 text-xs leading-relaxed">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="wrap-anywhere font-semibold text-[var(--color-text-primary)]">
                  {selected.userEmail || 'Người dùng đã xóa / Ẩn danh'}
                </span>
                <span className="text-[11px] text-[var(--color-text-muted)]">
                  {CATEGORY_LABELS[selected.category] || selected.category}
                  {selected.rating != null ? ` · ${selected.rating}/5 sao` : ''}
                </span>
              </div>
              <p className="wrap-anywhere whitespace-pre-wrap text-[var(--color-text-primary)]">
                {selected.message}
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--color-text-muted)]">
                <span className="tabular-nums">
                  Gửi lúc: {formatDateTimeInTimeZone(selected.createdAt, displayTimeZone)}
                </span>
                {selected.updatedAt && (
                  <span className="tabular-nums">
                    Cập nhật: {formatDateTimeInTimeZone(selected.updatedAt, displayTimeZone)}
                  </span>
                )}
                <span className="font-mono">Trang: {selected.pagePath || '—'}</span>
              </div>
            </div>

            <FormField label="Trạng thái xử lý" htmlFor="admin-feedback-status" required>
              <Select
                id="admin-feedback-status"
                aria-label="Trạng thái xử lý"
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value as PilotFeedbackDto['status'])}
                options={[
                  { value: 'NEW', label: 'Mới tiếp nhận (NEW)' },
                  { value: 'IN_REVIEW', label: 'Đang xem xét (IN_REVIEW)' },
                  { value: 'RESOLVED', label: 'Đã xử lý (RESOLVED)' },
                  { value: 'DISMISSED', label: 'Đã đóng (DISMISSED)' },
                ]}
              />
            </FormField>

            <FormField
              label="Ghi chú quản trị"
              htmlFor="admin-feedback-note"
              error={
                noteTooLong ? `Ghi chú xử lý tối đa ${MAX_ADMIN_NOTE_LENGTH} ký tự.` : undefined
              }
              hint={
                willClearExistingNote
                  ? 'Ghi chú cũ sẽ bị xóa khi lưu.'
                  : `${trimmedNoteLength}/${MAX_ADMIN_NOTE_LENGTH} ký tự · Để nguyên nếu không muốn thay đổi ghi chú cũ.`
              }
            >
              <Textarea
                id="admin-feedback-note"
                aria-label="Ghi chú quản trị"
                rows={3}
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="Ghi chú hướng xử lý nội bộ (tối đa 500 ký tự)..."
              />
            </FormField>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
