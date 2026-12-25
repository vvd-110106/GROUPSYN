import { useQuery } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Badge, Button, Card, Pagination, SearchInput, Select, Table } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { adminApi } from '@/services/endpoints/admin.api';
import { useAuthStore } from '@/stores/authStore';
import type { AdminGroupMetadataDto } from '@/types/admin';
import type { NormalizedApiError, PageResponse } from '@/types/api';
import { formatDateTimeInTimeZone, resolveDisplayTimeZone } from '@/utils/format';

const PAGE_SIZE = 10;
const MAX_SEARCH_LENGTH = 255;
const SEARCH_DEBOUNCE_MS = 300;
const DEFAULT_SORT_KEY = 'createdAt';
const DEFAULT_SORT_DIR = 'desc';
const DEFAULT_SORT = `${DEFAULT_SORT_KEY},${DEFAULT_SORT_DIR}`;

type GroupSortKey = 'name' | 'memberCount' | 'status' | 'createdAt';
type SortDirection = 'asc' | 'desc';

const ALLOWED_SORT_KEYS: readonly GroupSortKey[] = ['name', 'memberCount', 'status', 'createdAt'];
const ALLOWED_STATUSES = new Set(['ACTIVE', 'ARCHIVED']);

function parsePageParam(raw: string | null): number {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function parseStatusParam(raw: string | null): string {
  const normalized = (raw ?? '').trim().toUpperCase();
  return ALLOWED_STATUSES.has(normalized) ? normalized : '';
}

function parseSortParam(raw: string | null): { sortKey: GroupSortKey; sortDir: SortDirection } {
  if (!raw) return { sortKey: DEFAULT_SORT_KEY, sortDir: DEFAULT_SORT_DIR };
  const [field = '', dir = 'desc'] = raw.split(',');
  const validKey = ALLOWED_SORT_KEYS.includes(field as GroupSortKey)
    ? (field as GroupSortKey)
    : DEFAULT_SORT_KEY;
  const validDir: SortDirection = dir === 'asc' ? 'asc' : 'desc';
  return { sortKey: validKey, sortDir: validDir };
}

export function AdminGroupsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const userTimeZone = useAuthStore((s) => s.user?.timezone);
  const displayTimeZone = resolveDisplayTimeZone(userTimeZone);

  const search = searchParams.get('search') ?? '';
  const status = parseStatusParam(searchParams.get('status'));
  const { sortKey, sortDir } = parseSortParam(searchParams.get('sort'));
  const page = parsePageParam(searchParams.get('page'));

  const [searchInput, setSearchInput] = useState(search);
  const searchInputRef = useRef(searchInput);
  const prevUrlSearchRef = useRef(search);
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
  const hasActiveFilters = Boolean(searchInput.trim() || trimmedSearch || status || sortParam !== DEFAULT_SORT);

  function updateQuery(next: {
    search?: string;
    status?: string;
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
    PageResponse<AdminGroupMetadataDto>,
    NormalizedApiError
  >({
    queryKey: ['admin', 'groups', { page, size: PAGE_SIZE, search: trimmedSearch, status, sort: sortParam }],
    queryFn: ({ signal }) =>
      adminApi.listGroups(
        {
          page,
          size: PAGE_SIZE,
          search: trimmedSearch || undefined,
          status: status || undefined,
          sort: sortParam,
        },
        signal,
      ),
    enabled: !searchTooLong,
    retry: (failureCount, err) =>
      err.status !== 400 &&
      err.status !== 401 &&
      err.status !== 403 &&
      err.status !== 404 &&
      failureCount < 1,
    placeholderData: (previous, query) => {
      const prevParams = query?.queryKey[2] as
        | { search?: string; status?: string; sort?: string }
        | undefined;
      return prevParams?.search === trimmedSearch &&
        prevParams?.status === status &&
        prevParams?.sort === sortParam
        ? previous
        : undefined;
    },
  });

  const isForbidden = error?.status === 403;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="gs-page-title">Quản lý nhóm (Metadata)</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Chế độ chỉ đọc metadata nhóm — không hiển thị nội dung lịch riêng, bình chọn hay lời mời.
        </p>
      </div>

      {isForbidden ? (
        <Alert variant="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error?.message || 'Bạn không có quyền truy cập danh sách nhóm (403).'}</span>
            <Link to={ROUTES.FORBIDDEN} className="text-xs font-semibold underline">
              Xem chi tiết quyền truy cập
            </Link>
          </div>
        </Alert>
      ) : (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <SearchInput
              value={searchInput}
              onChange={(value) => {
                searchInputRef.current = value;
                setSearchInput(value);
              }}
              placeholder="Tìm theo tên nhóm hoặc email trưởng nhóm..."
              className="w-full sm:w-72"
            />
            <Select
              aria-label="Lọc nhóm theo trạng thái"
              value={status}
              onChange={(e) => updateQuery({ status: e.target.value, page: 0 })}
              className="w-full sm:w-48"
              options={[
                { value: '', label: 'Tất cả trạng thái' },
                { value: 'ACTIVE', label: 'Đang hoạt động' },
                { value: 'ARCHIVED', label: 'Đã lưu trữ' },
              ]}
            />
            {hasActiveFilters && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleResetFilters}
                className="h-10"
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              >
                Xóa bộ lọc
              </Button>
            )}
          </div>

          {data && !error && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-secondary)]">
              <span className="tabular-nums">
                Tổng cộng: <strong className="text-[var(--color-text-primary)]">{data.totalItems}</strong> nhóm
              </span>
              <span className="tabular-nums">
                Sắp xếp máy chủ:{' '}
                <strong className="text-[var(--color-text-primary)]">
                  {sortKey === 'name'
                    ? 'Tên nhóm'
                    : sortKey === 'memberCount'
                      ? 'Số thành viên'
                      : sortKey === 'status'
                        ? 'Trạng thái'
                        : 'Ngày tạo'}{' '}
                  ({sortDir === 'asc' ? 'tăng dần' : 'giảm dần'})
                </strong>
              </span>
            </div>
          )}

          {searchTooLong ? (
            <Alert variant="warning">
              Từ khóa tìm kiếm tối đa {MAX_SEARCH_LENGTH} ký tự. Vui lòng rút gọn từ khóa.
            </Alert>
          ) : (
            <Table
              loading={isPending}
              error={error?.message}
              onRetry={() => void refetch()}
              data={data?.items ?? []}
              rowKey={(g) => g.id}
              sortKey={sortKey}
              sortDirection={sortDir}
              emptyTitle={hasActiveFilters ? 'Không tìm thấy nhóm phù hợp' : 'Chưa có nhóm nào'}
              emptyDescription={
                hasActiveFilters
                  ? 'Hãy thử điều chỉnh từ khóa tìm kiếm hoặc trạng thái lọc.'
                  : 'Hệ thống hiện chưa ghi nhận nhóm nào.'
              }
              onSort={(key) => {
                const nextKey = key as GroupSortKey;
                const nextDir: SortDirection =
                  sortKey === nextKey ? (sortDir === 'asc' ? 'desc' : 'asc') : 'asc';
                updateQuery({ sort: `${nextKey},${nextDir}`, page: 0 });
              }}
              columns={[
                {
                  key: 'name',
                  header: 'Tên nhóm',
                  sortable: true,
                  render: (g) => (
                    <Link
                      to={`/admin/groups/${g.id}`}
                      className="wrap-anywhere font-medium text-[var(--color-primary)] hover:underline"
                    >
                      {g.name}
                    </Link>
                  ),
                },
                {
                  key: 'ownerEmail',
                  header: 'Trưởng nhóm',
                  render: (g) => <span className="wrap-anywhere text-xs sm:text-sm">{g.ownerEmail}</span>,
                },
                {
                  key: 'memberCount',
                  header: 'Số thành viên',
                  sortable: true,
                  render: (g) => <span className="font-medium tabular-nums">{g.memberCount}</span>,
                },
                {
                  key: 'status',
                  header: 'Trạng thái',
                  sortable: true,
                  render: (g) => (
                    <Badge tone={g.status === 'ACTIVE' ? 'success' : 'neutral'} dot>
                      {g.status === 'ACTIVE' ? 'Hoạt động' : 'Lưu trữ'}
                    </Badge>
                  ),
                },
                {
                  key: 'createdAt',
                  header: 'Ngày tạo',
                  sortable: true,
                  render: (g) => (
                    <span className="text-xs tabular-nums">
                      {formatDateTimeInTimeZone(g.createdAt, displayTimeZone)}
                    </span>
                  ),
                },
              ]}
            />
          )}

          {data && !searchTooLong && (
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
    </div>
  );
}
