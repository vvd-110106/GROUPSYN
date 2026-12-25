import { useQuery } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Badge,
  Button,
  Card,
  DatePicker,
  Input,
  Modal,
  Pagination,
  Select,
  Table,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { adminApi } from '@/services/endpoints/admin.api';
import { useAuthStore } from '@/stores/authStore';
import type { AuditLogDto } from '@/types/admin';
import type { NormalizedApiError, PageResponse } from '@/types/api';
import {
  formatDatePartInTimeZone,
  formatDateTimeInTimeZone,
  localDateToUtcRange,
  resolveDisplayTimeZone,
  validateHistoricalDateRange,
} from '@/utils/format';

const PAGE_SIZE = 10;
const MAX_ACTOR_LENGTH = 255;
const ACTOR_DEBOUNCE_MS = 300;
const DEFAULT_SORT_KEY = 'createdAt';
const DEFAULT_SORT_DIR = 'desc';
const DEFAULT_SORT = `${DEFAULT_SORT_KEY},${DEFAULT_SORT_DIR}`;

type AuditSortKey = 'createdAt' | 'action' | 'targetType';
type SortDirection = 'asc' | 'desc';

const ALLOWED_SORT_KEYS: readonly AuditSortKey[] = ['createdAt', 'action', 'targetType'];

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

const TARGET_TYPE_LABELS: Record<string, string> = {
  USER: 'Người dùng (USER)',
  GROUP: 'Nhóm (GROUP)',
  PILOT_FEEDBACK: 'Phản hồi (PILOT_FEEDBACK)',
  AI_QUOTA: 'Hạn mức AI (AI_QUOTA)',
  SYSTEM: 'Hệ thống (SYSTEM)',
};

function parsePageParam(raw: string | null): number {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function parseSortParam(raw: string | null): { sortKey: AuditSortKey; sortDir: SortDirection } {
  if (!raw) return { sortKey: DEFAULT_SORT_KEY, sortDir: DEFAULT_SORT_DIR };
  const [field = '', dir = 'desc'] = raw.split(',');
  const validKey = ALLOWED_SORT_KEYS.includes(field as AuditSortKey)
    ? (field as AuditSortKey)
    : DEFAULT_SORT_KEY;
  const validDir: SortDirection = dir === 'asc' ? 'asc' : 'desc';
  return { sortKey: validKey, sortDir: validDir };
}

export function AdminAuditLogsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [selected, setSelected] = useState<AuditLogDto | null>(null);
  const userTimeZone = useAuthStore((s) => s.user?.timezone);
  const displayTimeZone = resolveDisplayTimeZone(userTimeZone);

  const action = searchParams.get('action') ?? '';
  const actor = searchParams.get('actor') ?? '';
  const targetType = searchParams.get('targetType') ?? '';
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const { sortKey, sortDir } = parseSortParam(searchParams.get('sort'));
  const page = parsePageParam(searchParams.get('page'));

  const [actorInput, setActorInput] = useState(actor);
  const actorInputRef = useRef(actorInput);
  const prevUrlActorRef = useRef(actor);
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
    if (prevUrlActorRef.current !== actor) {
      prevUrlActorRef.current = actor;
      actorInputRef.current = actor;
      setActorInput(actor);
    }
  }, [actor]);

  useEffect(() => {
    if (actorInput === actor) return;
    const timer = window.setTimeout(() => {
      prevUrlActorRef.current = actorInput;
      const next = new URLSearchParams(latestParamsRef.current);
      if (actorInput) next.set('actor', actorInput);
      else next.delete('actor');
      next.delete('page');
      latestParamsRef.current = new URLSearchParams(next);
      pendingKeysRef.current.add(next.toString());
      setSearchParams(next, { replace: true });
    }, ACTOR_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [actorInput, actor, setSearchParams]);

  const trimmedActor = actor.trim();
  const actorTooLong = actorInput.trim().length > MAX_ACTOR_LENGTH || trimmedActor.length > MAX_ACTOR_LENGTH;
  const sortParam = `${sortKey},${sortDir}`;
  const todayInDisplayTz = formatDatePartInTimeZone(new Date().toISOString(), displayTimeZone);
  const dateRangeError = validateHistoricalDateRange(from, to, displayTimeZone);
  const filterValidationError = actorTooLong
    ? `Email người thực hiện tối đa ${MAX_ACTOR_LENGTH} ký tự. Vui lòng rút gọn từ khóa.`
    : dateRangeError;
  const hasInvalidDateRange = Boolean(filterValidationError);
  const apiFrom = !dateRangeError && from ? localDateToUtcRange(from, 'start', displayTimeZone) : undefined;
  const apiTo = !dateRangeError && to ? localDateToUtcRange(to, 'end', displayTimeZone) : undefined;
  const hasActiveFilters = Boolean(
    action || actorInput.trim() || trimmedActor || targetType || from || to || sortParam !== DEFAULT_SORT,
  );

  function updateQuery(next: {
    action?: string;
    actor?: string;
    targetType?: string;
    from?: string;
    to?: string;
    sort?: string;
    page?: number;
  }) {
    const nextActor = next.actor !== undefined ? next.actor : actorInputRef.current;
    prevUrlActorRef.current = nextActor;
    if (nextActor !== actorInputRef.current) {
      actorInputRef.current = nextActor;
      setActorInput(nextActor);
    }

    const params = new URLSearchParams(latestParamsRef.current);
    if (next.action !== undefined) {
      if (next.action) params.set('action', next.action);
      else params.delete('action');
    }
    if (nextActor) params.set('actor', nextActor);
    else params.delete('actor');
    if (next.targetType !== undefined) {
      if (next.targetType) params.set('targetType', next.targetType);
      else params.delete('targetType');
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
    prevUrlActorRef.current = '';
    actorInputRef.current = '';
    setActorInput('');
    commitParams(new URLSearchParams());
  }

  const { data, isPending, isPlaceholderData, error, refetch } = useQuery<
    PageResponse<AuditLogDto>,
    NormalizedApiError
  >({
    queryKey: [
      'admin',
      'audit-logs',
      {
        page,
        size: PAGE_SIZE,
        action,
        actor: trimmedActor,
        targetType,
        from: apiFrom ?? '',
        to: apiTo ?? '',
        sort: sortParam,
      },
    ],
    queryFn: ({ signal }) =>
      adminApi.listAuditLogs(
        {
          page,
          size: PAGE_SIZE,
          action: action || undefined,
          actor: trimmedActor || undefined,
          targetType: targetType || undefined,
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
            action?: string;
            actor?: string;
            targetType?: string;
            from?: string;
            to?: string;
            sort?: string;
          }
        | undefined;
      return prevParams?.action === action &&
        prevParams?.actor === trimmedActor &&
        prevParams?.targetType === targetType &&
        prevParams?.from === (apiFrom ?? '') &&
        prevParams?.to === (apiTo ?? '') &&
        prevParams?.sort === sortParam
        ? previous
        : undefined;
    },
  });

  const isForbidden = error?.status === 403;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="gs-page-title">Nhật ký quản trị (Audit Logs)</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Tra cứu nhật ký quản trị ở chế độ chỉ đọc (ứng dụng ghi theo quy ước chỉ thêm mới) — không
          cung cấp thao tác chỉnh sửa hoặc xóa.
        </p>
      </div>

      {isForbidden ? (
        <Alert variant="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error?.message || 'Bạn không có quyền xem nhật ký quản trị (403).'}</span>
            <Link to={ROUTES.FORBIDDEN} className="text-xs font-semibold underline">
              Xem chi tiết quyền truy cập
            </Link>
          </div>
        </Alert>
      ) : (
        <Card className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Select
              aria-label="Lọc nhật ký theo hành động"
              value={action}
              onChange={(e) => updateQuery({ action: e.target.value, page: 0 })}
              options={[
                { value: '', label: 'Tất cả hành động' },
                { value: 'USER_LOCKED', label: 'Khóa tài khoản' },
                { value: 'USER_UNLOCKED', label: 'Mở khóa tài khoản' },
                { value: 'SESSION_REVOKED', label: 'Thu hồi phiên' },
                { value: 'FEEDBACK_UPDATED', label: 'Cập nhật phản hồi' },
                { value: 'AI_QUOTA_CHECKED', label: 'Kiểm tra hạn mức AI' },
              ]}
            />

            <Input
              type="search"
              aria-label="Lọc theo email người thực hiện"
              value={actorInput}
              onChange={(e) => {
                actorInputRef.current = e.target.value;
                setActorInput(e.target.value);
              }}
              placeholder="Email người thực hiện..."
            />

            <Select
              aria-label="Lọc theo loại đối tượng"
              value={targetType}
              onChange={(e) => updateQuery({ targetType: e.target.value, page: 0 })}
              options={[
                { value: '', label: 'Tất cả đối tượng' },
                { value: 'USER', label: 'Người dùng (USER)' },
                { value: 'GROUP', label: 'Nhóm (GROUP)' },
                { value: 'PILOT_FEEDBACK', label: 'Phản hồi (PILOT_FEEDBACK)' },
                { value: 'AI_QUOTA', label: 'Hạn mức AI (AI_QUOTA)' },
                { value: 'SYSTEM', label: 'Hệ thống (SYSTEM)' },
              ]}
            />

            <DatePicker
              aria-label="Từ ngày"
              title={`Từ ngày theo múi giờ ${displayTimeZone}`}
              value={from}
              max={todayInDisplayTz}
              aria-invalid={Boolean(dateRangeError) || undefined}
              onChange={(e) => updateQuery({ from: e.target.value, page: 0 })}
            />

            <DatePicker
              aria-label="Đến ngày"
              title={`Đến ngày theo múi giờ ${displayTimeZone}`}
              value={to}
              min={from || undefined}
              max={todayInDisplayTz}
              aria-invalid={Boolean(dateRangeError) || undefined}
              onChange={(e) => updateQuery({ to: e.target.value, page: 0 })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-secondary)]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {data && !error && !hasInvalidDateRange && (
                <span className="tabular-nums">
                  Tổng cộng:{' '}
                  <strong className="text-[var(--color-text-primary)]">{data.totalItems}</strong>{' '}
                  bản ghi
                </span>
              )}
              <span>
                Khoảng ngày lọc và hiển thị theo múi giờ {displayTimeZone} (tự động quy đổi sang
                UTC khi truy vấn máy chủ).
              </span>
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
              rowKey={(l) => l.id}
              sortKey={sortKey}
              sortDirection={sortDir}
              emptyTitle={
                hasActiveFilters
                  ? 'Không tìm thấy nhật ký phù hợp'
                  : 'Chưa có nhật ký quản trị nào'
              }
              emptyDescription={
                hasActiveFilters
                  ? 'Hãy thử điều chỉnh hành động, email người thực hiện hoặc khoảng ngày lọc.'
                  : 'Hệ thống chưa ghi nhận thao tác quản trị nào.'
              }
              onSort={(key) => {
                const nextKey = key as AuditSortKey;
                const nextDir: SortDirection =
                  sortKey === nextKey ? (sortDir === 'asc' ? 'desc' : 'asc') : 'asc';
                updateQuery({ sort: `${nextKey},${nextDir}`, page: 0 });
              }}
              columns={[
                {
                  key: 'action',
                  header: 'Hành động',
                  sortable: true,
                  render: (l) => (
                    <div className="space-y-0.5">
                      <Badge tone={auditActionTone(l.action)}>
                        {AUDIT_ACTION_LABELS[l.action] || l.action}
                      </Badge>
                      <div className="font-mono text-[11px] text-[var(--color-text-muted)]">
                        {l.action}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'actorEmail',
                  header: 'Người thực hiện',
                  render: (l) => <span className="wrap-anywhere text-xs sm:text-sm">{l.actorEmail}</span>,
                },
                {
                  key: 'targetType',
                  header: 'Đối tượng',
                  sortable: true,
                  render: (l) => (
                    <span className="wrap-anywhere text-xs font-medium">
                      {l.targetType} #{l.targetId}
                    </span>
                  ),
                },
                {
                  key: 'reason',
                  header: 'Lý do',
                  render: (l) => (
                    <div className="wrap-anywhere text-xs sm:min-w-[180px]">{l.reason || '—'}</div>
                  ),
                },
                {
                  key: 'createdAt',
                  header: 'Thời gian',
                  sortable: true,
                  render: (l) => (
                    <span className="text-xs tabular-nums">
                      {formatDateTimeInTimeZone(l.createdAt, displayTimeZone)}
                    </span>
                  ),
                },
                {
                  key: 'detail',
                  header: 'Thao tác',
                  render: (l) => (
                    <Button size="sm" variant="ghost" onClick={() => setSelected(l)}>
                      Chi tiết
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

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Chi tiết nhật ký #${selected?.id}`}
        size="sm"
      >
        {selected && (
          <dl className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-divider)] pb-2.5">
              <dt className="text-xs text-[var(--color-text-secondary)]">Hành động</dt>
              <dd className="flex items-center gap-2">
                <Badge tone={auditActionTone(selected.action)}>
                  {AUDIT_ACTION_LABELS[selected.action] || selected.action}
                </Badge>
                <span className="font-mono text-xs text-[var(--color-text-muted)]">
                  {selected.action}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--color-text-secondary)]">Người thực hiện</dt>
              <dd className="mt-0.5 wrap-anywhere font-medium">{selected.actorEmail}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--color-text-secondary)]">Đối tượng tác động</dt>
              <dd className="mt-0.5 font-medium">
                {TARGET_TYPE_LABELS[selected.targetType] || selected.targetType} ·{' '}
                {selected.targetType} #{selected.targetId}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--color-text-secondary)]">
                Thời gian ({displayTimeZone})
              </dt>
              <dd className="mt-0.5 tabular-nums font-medium">
                {formatDateTimeInTimeZone(selected.createdAt, displayTimeZone)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--color-text-secondary)]">Mốc thời gian UTC</dt>
              <dd className="mt-0.5 font-mono text-xs text-[var(--color-text-secondary)]">
                {selected.createdAt}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--color-text-secondary)]">Lý do ghi nhận</dt>
              <dd className="mt-0.5 wrap-anywhere rounded-lg bg-[var(--color-bg-elevated)] p-2.5 text-xs">
                {selected.reason || 'Không có lý do kèm theo.'}
              </dd>
            </div>
          </dl>
        )}
      </Modal>
    </div>
  );
}
