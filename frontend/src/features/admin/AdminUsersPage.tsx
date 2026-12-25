import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Unlock } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  ConfirmDialog,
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
import type { AdminUserDto } from '@/types/admin';
import type { NormalizedApiError, PageResponse } from '@/types/api';
import { formatDateTimeInTimeZone, resolveDisplayTimeZone } from '@/utils/format';

const PAGE_SIZE = 5;
const MAX_SEARCH_LENGTH = 255;
const MAX_REASON_LENGTH = 500;

export function AdminUsersPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const userTimeZone = useAuthStore((s) => s.user?.timezone);
  const displayTimeZone = resolveDisplayTimeZone(userTimeZone);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [sortKey, setSortKey] = useState<'fullName' | 'status' | 'createdAt'>('createdAt');
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(0);
  const [targetUser, setTargetUser] = useState<AdminUserDto | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');

  const trimmedSearch = search.trim();
  const searchTooLong = trimmedSearch.length > MAX_SEARCH_LENGTH;
  const sortParam = `${sortKey},${sortAsc ? 'asc' : 'desc'}`;

  const { data, isPending, isPlaceholderData, error, refetch } = useQuery<
    PageResponse<AdminUserDto>,
    NormalizedApiError
  >({
    queryKey: ['admin', 'users', page, trimmedSearch, status, role, sortParam],
    queryFn: ({ signal }) =>
      adminApi.listUsers(
        {
          page,
          size: PAGE_SIZE,
          search: trimmedSearch || undefined,
          status: status || undefined,
          role: role || undefined,
          sort: sortParam,
        },
        signal,
      ),
    enabled: !searchTooLong,
    retry: (failureCount, err) => err.status !== 403 && err.status !== 404 && failureCount < 1,
    placeholderData: (previous, query) =>
      query?.queryKey[3] === trimmedSearch &&
      query?.queryKey[4] === status &&
      query?.queryKey[5] === role &&
      query?.queryKey[6] === sortParam
        ? previous
        : undefined,
  });

  const isForbidden = error?.status === 403;

  const statusMutation = useMutation({
    mutationFn: ({ userId, nextStatus, reasonText }: { userId: number; nextStatus: 'ACTIVE' | 'LOCKED'; reasonText: string }) =>
      adminApi.updateUserStatus(userId, { status: nextStatus, reason: reasonText }),
    onSuccess: (_updated, variables) => {
      if (status) setPage(0);
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'user', variables.userId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      toast.show('Đã cập nhật trạng thái tài khoản người dùng!', 'success');
      setTargetUser(null);
      setReason('');
      setReasonError('');
    },
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="gs-page-title">Quản lý người dùng</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Tìm kiếm, lọc trạng thái và khóa/mở khóa tài khoản có ghi nhận Audit Log bắt buộc.
        </p>
      </div>

      {isForbidden ? (
        <Alert variant="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error?.message || 'Bạn không có quyền truy cập danh sách người dùng (403).'}</span>
            <Link to={ROUTES.FORBIDDEN} className="text-xs font-semibold underline">
              Xem chi tiết quyền truy cập
            </Link>
          </div>
        </Alert>
      ) : (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <SearchInput
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(0);
              }}
              placeholder="Tìm theo tên hoặc email..."
              className="w-full sm:w-64"
            />
            <Select
              aria-label="Lọc người dùng theo trạng thái"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(0);
              }}
              className="w-full sm:w-48"
              options={[
                { value: '', label: 'Tất cả trạng thái' },
                { value: 'ACTIVE', label: 'Đang hoạt động' },
                { value: 'LOCKED', label: 'Đã bị khóa' },
              ]}
            />
            <Select
              aria-label="Lọc người dùng theo vai trò"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setPage(0);
              }}
              className="w-full sm:w-44"
              options={[
                { value: '', label: 'Tất cả vai trò' },
                { value: 'USER', label: 'Người dùng' },
                { value: 'ADMIN', label: 'Quản trị viên' },
              ]}
            />
          </div>

          {searchTooLong ? (
            <Alert variant="warning">
              Từ khóa tìm kiếm tối đa {MAX_SEARCH_LENGTH} ký tự. Vui lòng rút gọn từ khóa.
            </Alert>
          ) : (
            <Table
              loading={isPending}
              error={error?.message}
              onRetry={() => void refetch()}
              data={data?.items || []}
              rowKey={(u) => u.id}
              sortKey={sortKey}
              sortDirection={sortAsc ? 'asc' : 'desc'}
              onSort={(key) => {
                const k = key as 'fullName' | 'status' | 'createdAt';
                if (sortKey === k) setSortAsc((v) => !v);
                else {
                  setSortKey(k);
                  setSortAsc(true);
                }
                setPage(0);
              }}
              columns={[
                {
                  key: 'fullName',
                  header: 'Người dùng',
                  sortable: true,
                  render: (u) => (
                    <Link
                      to={`/admin/users/${u.id}`}
                      className="flex min-w-0 items-center gap-2.5 font-medium text-[var(--color-primary)] hover:underline"
                    >
                      <Avatar name={u.fullName} size="sm" />
                      <div className="min-w-0">
                        <div className="wrap-anywhere">{u.fullName}</div>
                        <div className="wrap-anywhere text-xs font-normal text-[var(--color-text-secondary)]">
                          {u.email}
                        </div>
                      </div>
                    </Link>
                  ),
                },
                {
                  key: 'role',
                  header: 'Vai trò',
                  render: (u) => (
                    <Badge tone={u.role === 'ADMIN' ? 'ai' : 'neutral'}>{u.role}</Badge>
                  ),
                },
                {
                  key: 'status',
                  header: 'Trạng thái',
                  sortable: true,
                  render: (u) => (
                    <Badge tone={u.status === 'ACTIVE' ? 'success' : 'danger'} dot>
                      {u.status === 'ACTIVE' ? 'Hoạt động' : 'Đã khóa'}
                    </Badge>
                  ),
                },
                {
                  key: 'createdAt',
                  header: 'Ngày tạo',
                  sortable: true,
                  render: (u) => (
                    <span className="text-xs tabular-nums">
                      {formatDateTimeInTimeZone(u.createdAt, displayTimeZone)}
                    </span>
                  ),
                },
                {
                  key: 'actions',
                  header: 'Thao tác',
                  render: (u) => (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setTargetUser(u);
                        setReason('');
                        setReasonError('');
                      }}
                    >
                      {u.status === 'ACTIVE' ? (
                        <>
                          <Lock className="h-3.5 w-3.5" />
                          Khóa
                        </>
                      ) : (
                        <>
                          <Unlock className="h-3.5 w-3.5" />
                          Mở khóa
                        </>
                      )}
                    </Button>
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
              onPageChange={setPage}
            />
          )}
      </Card>
      )}

      <ConfirmDialog
        open={Boolean(targetUser)}
        onClose={() => {
          setTargetUser(null);
          setReason('');
          setReasonError('');
        }}
        title={
          targetUser?.status === 'ACTIVE'
            ? `Khóa tài khoản: ${targetUser.fullName}`
            : `Mở khóa tài khoản: ${targetUser?.fullName}`
        }
        description={targetUser?.status === 'ACTIVE'
          ? 'Tài khoản này sẽ bị khóa và các phiên đăng nhập hiện tại sẽ bị thu hồi. Lý do sẽ được ghi vào Nhật ký quản trị.'
          : 'Người dùng có thể đăng nhập lại sau khi mở khóa. Lý do sẽ được ghi vào Nhật ký quản trị.'}
        confirmLabel={targetUser?.status === 'ACTIVE' ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
        variant={targetUser?.status === 'ACTIVE' ? 'danger' : 'primary'}
        formValues={[reason]}
        onConfirm={async () => {
          if (!targetUser) return false;
          const trimmed = reason.trim();
          if (!trimmed) {
            setReasonError('Bắt buộc nhập lý do thay đổi trạng thái.');
            document.getElementById('admin-user-status-reason')?.focus();
            return false;
          }
          if (trimmed.length > MAX_REASON_LENGTH) {
            setReasonError(`Lý do thay đổi trạng thái tối đa ${MAX_REASON_LENGTH} ký tự.`);
            document.getElementById('admin-user-status-reason')?.focus();
            return false;
          }
          setReasonError('');
          await statusMutation.mutateAsync({
            userId: targetUser.id,
            nextStatus: targetUser.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE',
            reasonText: trimmed,
          });
        }}
      >
        <FormField
          label="Lý do thực hiện"
          htmlFor="admin-user-status-reason"
          required
          error={reasonError}
          hint={`${reason.trim().length}/${MAX_REASON_LENGTH} ký tự`}
        >
          <Textarea
            id="admin-user-status-reason"
            aria-label="Lý do thực hiện"
            rows={3}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (reasonError) setReasonError('');
            }}
            placeholder="Nhập lý do rõ ràng để lưu vào Audit Log..."
          />
        </FormField>
      </ConfirmDialog>
    </div>
  );
}
